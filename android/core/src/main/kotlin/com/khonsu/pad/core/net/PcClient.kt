package com.khonsu.pad.core.net

import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.Hello
import com.khonsu.pad.core.protocol.Messages
import com.khonsu.pad.core.protocol.PacketCodec
import com.khonsu.pad.core.protocol.PacketType
import com.khonsu.pad.core.protocol.RawPacket
import com.khonsu.pad.core.protocol.Welcome
import com.khonsu.pad.core.security.KeyMaterial
import java.io.DataInputStream
import java.io.IOException
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.LockSupport

/** Cómo llegar al PC. */
sealed interface Transport {
    /** WiFi o anclaje USB: se prueba cada IP candidata y gana la primera que responde. */
    data class Udp(val hosts: List<String>, val port: Int = 47800) : Transport

    /** ADB (`adb reverse`): normalmente 127.0.0.1. */
    data class Tcp(val host: String = "127.0.0.1", val port: Int = 47801) : Transport
}

enum class ConnState { CONNECTING, CONNECTED, RECONNECTING, STOPPED }

interface PcClientListener {
    fun onStateChanged(state: ConnState, detail: String) {}
    fun onWelcome(xboxAvailable: Boolean, foreground: String, via: String) {}
    fun onRumble(large: Int, small: Int) {}
    fun onForeground(exe: String) {}
    fun onLatency(rttMs: Int) {}
}

/**
 * Cliente del protocolo KhonsuPad. Un hilo envía (estado al cambiar, latido, ping) y otro recibe.
 * Reconecta solo si se pierde la señal.
 */
class PcClient(
    private val transport: Transport,
    private val pairingKey: ByteArray,
    private val deviceName: String,
    private val listener: PcClientListener,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    companion object {
        const val MIN_SEND_INTERVAL_NS = 4_000_000L // 250 Hz máx.
        const val HEARTBEAT_INTERVAL_NS = 30_000_000L
        const val PING_INTERVAL_MS = 500L
        const val DEAD_AFTER_MS = 3000L
        const val HANDSHAKE_ATTEMPTS = 5
        const val HANDSHAKE_WAIT_MS = 600
    }

    private val pending = AtomicReference(ControllerState())
    @Volatile private var running = false
    @Volatile private var worker: Thread? = null
    @Volatile private var link: Link? = null
    @Volatile var lastRttMs = 0
        private set
    @Volatile var state = ConnState.STOPPED
        private set

    fun start() {
        if (running) return
        running = true
        worker = Thread(::runLoop, "KhonsuPad-net").apply { isDaemon = true; priority = Thread.MAX_PRIORITY; start() }
    }

    fun stop() {
        // Primero el BYE (el PC suelta todo al instante), después parar el hilo y cerrar.
        val l = link
        if (l != null) runCatching { l.sendBye() }
        running = false
        worker?.let { LockSupport.unpark(it) }
        l?.close()
        setState(ConnState.STOPPED, "")
    }

    /** Publica el estado más reciente; el hilo de red lo envía de inmediato. */
    fun submit(s: ControllerState) {
        pending.set(s)
        worker?.let { LockSupport.unpark(it) }
    }

    private fun setState(s: ConnState, detail: String) {
        state = s
        listener.onStateChanged(s, detail)
    }

    private fun runLoop() {
        var first = true
        while (running) {
            setState(if (first) ConnState.CONNECTING else ConnState.RECONNECTING, "Buscando el PC…")
            first = false
            val l = try {
                handshake()
            } catch (e: IOException) {
                null
            }
            if (l == null) {
                if (!running) break
                setState(ConnState.RECONNECTING, "El PC no responde. ¿Receptor abierto y clave correcta?")
                sleepMs(1000)
                continue
            }
            link = l
            setState(ConnState.CONNECTED, l.description)
            val reason = runSession(l)
            l.close()
            link = null
            if (running) setState(ConnState.RECONNECTING, reason)
        }
    }

    private fun handshake(): Link? {
        val nonce = KeyMaterial.newNonce()
        val hello = Hello(nonce, 0, deviceName).write()
        val helloPkt = PacketCodec.encode(PacketType.HELLO, 1, hello, pairingKey)
        val l: Link = when (transport) {
            is Transport.Udp -> UdpLink.open(transport)
            is Transport.Tcp -> TcpLink.open(transport) ?: return null
        }
        try {
            repeat(HANDSHAKE_ATTEMPTS) {
                if (!running) { l.close(); return null }
                l.sendHandshake(helloPkt)
                val deadline = clock() + HANDSHAKE_WAIT_MS
                while (clock() < deadline) {
                    val (data, from) = l.receive(50) ?: continue
                    val pkt = PacketCodec.parse(data) ?: continue
                    if (pkt.type != PacketType.WELCOME || !pkt.verify(pairingKey)) continue
                    val w = Welcome.read(pkt.payload)
                    if (!w.clientNonce.contentEquals(nonce)) continue
                    l.lockTo(from)
                    l.sessionKey = KeyMaterial.sessionKey(pairingKey, nonce, w.serverNonce)
                    l.seqOut = 1
                    l.lastSeqIn = pkt.seq
                    listener.onWelcome(w.xboxAvailable, w.foreground, l.description)
                    return l
                }
            }
        } catch (e: IOException) {
            l.close()
            return null
        }
        l.close()
        return null
    }

    private fun runSession(l: Link): String {
        val lastRx = AtomicLong(clock())
        val endReason = AtomicReference<String?>(null)
        val me = Thread.currentThread()

        val reader = Thread({
            while (running && endReason.get() == null) {
                val (data, _) = try {
                    l.receive(250) ?: continue
                } catch (e: IOException) {
                    endReason.compareAndSet(null, "Conexión perdida")
                    LockSupport.unpark(me)
                    break
                }
                val pkt = PacketCodec.parse(data) ?: continue
                if (!pkt.verify(l.sessionKey) || pkt.seq <= l.lastSeqIn) continue
                l.lastSeqIn = pkt.seq
                lastRx.set(clock())
                handleIncoming(pkt)?.let { endReason.compareAndSet(null, it); LockSupport.unpark(me) }
            }
        }, "KhonsuPad-rx").apply { isDaemon = true; start() }

        var lastSent: ControllerState? = null
        var lastSendNs = 0L
        var lastPingMs = 0L
        try {
            while (running && endReason.get() == null) {
                val nowNs = System.nanoTime()
                val nowMs = clock()
                val s = pending.get()
                val changed = lastSent == null || !s.sameInputAs(lastSent)
                val sinceSend = nowNs - lastSendNs
                if ((changed && sinceSend >= MIN_SEND_INTERVAL_NS) || sinceSend >= HEARTBEAT_INTERVAL_NS) {
                    val out = s.copy(timeMs = nowMs and 0xFFFFFFFFL)
                    l.send(PacketType.STATE, out.write())
                    lastSent = s
                    lastSendNs = nowNs
                }
                if (nowMs - lastPingMs >= PING_INTERVAL_MS) {
                    l.send(PacketType.PING, Messages.ping(nowMs and 0xFFFFFFFFL, lastRttMs))
                    lastPingMs = nowMs
                }
                if (nowMs - lastRx.get() > DEAD_AFTER_MS) return "Sin respuesta del PC: reconectando…"
                // Espera hasta 2 ms o hasta que llegue un estado nuevo.
                LockSupport.parkNanos(this, if (changed) MIN_SEND_INTERVAL_NS - sinceSend.coerceAtMost(MIN_SEND_INTERVAL_NS) + 100_000 else 2_000_000L)
            }
        } catch (e: IOException) {
            return "Conexión perdida: ${e.message ?: "error de red"}"
        } finally {
            endReason.compareAndSet(null, "fin")
            reader.interrupt()
        }
        return endReason.get() ?: "Desconectado"
    }

    /** Devuelve un motivo de fin de sesión, o null para continuar. */
    private fun handleIncoming(pkt: RawPacket): String? {
        when (pkt.type) {
            PacketType.PONG -> {
                val echo = Messages.readPong(pkt.payload)
                val rtt = ((clock() and 0xFFFFFFFFL) - echo) and 0xFFFFFFFFL
                if (rtt < 10_000) {
                    lastRttMs = rtt.toInt()
                    listener.onLatency(lastRttMs)
                }
            }
            PacketType.RUMBLE -> Messages.readRumble(pkt.payload).let { (l, s) -> listener.onRumble(l, s) }
            PacketType.FOREGROUND -> listener.onForeground(Messages.readForeground(pkt.payload))
            PacketType.BYE -> return "El PC cerró la conexión"
            else -> {}
        }
        return null
    }

    private fun sleepMs(ms: Long) {
        val end = System.nanoTime() + ms * 1_000_000
        while (running && System.nanoTime() < end) LockSupport.parkNanos(this, 50_000_000)
    }
}

// ---------- Enlaces ----------

private abstract class Link {
    var sessionKey: ByteArray = ByteArray(0)
    @Volatile var seqOut = 0L
    @Volatile var lastSeqIn = 0L
    abstract val description: String

    abstract fun sendHandshake(packet: ByteArray)
    abstract fun sendRaw(packet: ByteArray)
    /** Devuelve (datos, origen) o null si vence el tiempo. */
    abstract fun receive(timeoutMs: Int): Pair<ByteArray, Any?>?
    open fun lockTo(from: Any?) {}
    abstract fun close()

    @Synchronized
    fun send(type: PacketType, payload: ByteArray) = sendRaw(PacketCodec.encode(type, ++seqOut, payload, sessionKey))

    fun sendBye() { if (sessionKey.isNotEmpty()) send(PacketType.BYE, ByteArray(0)) }
}

private class UdpLink(private val socket: DatagramSocket, private val targets: List<InetSocketAddress>) : Link() {
    private val buf = ByteArray(PacketCodec.MAX_PACKET_SIZE)
    private var locked: InetSocketAddress? = null
    override val description get() = "WiFi/USB · ${locked?.address?.hostAddress ?: "?"}"

    companion object {
        fun open(t: Transport.Udp): UdpLink {
            val targets = t.hosts.mapNotNull { h ->
                runCatching { InetSocketAddress(InetAddress.getByName(h), t.port) }.getOrNull()
            }
            if (targets.isEmpty()) throw IOException("Sin direcciones del PC")
            val s = DatagramSocket()
            s.trafficClass = 0xB8 // DSCP EF: prioridad de baja latencia en routers que lo respetan
            return UdpLink(s, targets)
        }
    }

    override fun sendHandshake(packet: ByteArray) {
        for (t in targets) runCatching { socket.send(DatagramPacket(packet, packet.size, t)) }
    }

    override fun sendRaw(packet: ByteArray) {
        val to = locked ?: throw IOException("Sin destino")
        socket.send(DatagramPacket(packet, packet.size, to))
    }

    override fun receive(timeoutMs: Int): Pair<ByteArray, Any?>? {
        socket.soTimeout = timeoutMs.coerceAtLeast(1)
        val p = DatagramPacket(buf, buf.size)
        return try {
            socket.receive(p)
            val from = InetSocketAddress(p.address, p.port)
            if (locked != null && from != locked) return null
            buf.copyOf(p.length) to from
        } catch (e: SocketTimeoutException) {
            null
        }
    }

    override fun lockTo(from: Any?) { locked = from as InetSocketAddress }
    override fun close() = socket.close()
}

private class TcpLink(private val socket: Socket) : Link() {
    private val input = DataInputStream(socket.getInputStream().buffered())
    private val output: OutputStream = socket.getOutputStream()
    override val description get() = "USB (ADB)"

    companion object {
        fun open(t: Transport.Tcp): TcpLink? = try {
            val s = Socket()
            s.tcpNoDelay = true
            s.connect(InetSocketAddress(t.host, t.port), 1500)
            TcpLink(s)
        } catch (e: IOException) {
            null
        }
    }

    override fun sendHandshake(packet: ByteArray) = sendRaw(packet)

    override fun sendRaw(packet: ByteArray) {
        val frame = ByteArray(packet.size + 2)
        frame[0] = (packet.size and 0xFF).toByte()
        frame[1] = (packet.size ushr 8).toByte()
        packet.copyInto(frame, 2)
        synchronized(output) { output.write(frame); output.flush() }
    }

    override fun receive(timeoutMs: Int): Pair<ByteArray, Any?>? {
        socket.soTimeout = timeoutMs.coerceAtLeast(1)
        return try {
            val lo = input.read()
            if (lo < 0) throw IOException("cerrado")
            socket.soTimeout = 2000 // el resto del marco llega enseguida
            val len = lo or (input.readUnsignedByte() shl 8)
            if (len == 0 || len > PacketCodec.MAX_PACKET_SIZE) throw IOException("marco inválido")
            val data = ByteArray(len)
            input.readFully(data)
            data to null
        } catch (e: SocketTimeoutException) {
            null
        }
    }

    override fun close() {
        runCatching { socket.close() }
    }
}
