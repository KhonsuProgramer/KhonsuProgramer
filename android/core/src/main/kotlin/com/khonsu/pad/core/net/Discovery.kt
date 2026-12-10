package com.khonsu.pad.core.net

import com.khonsu.pad.core.protocol.DiscoverReply
import com.khonsu.pad.core.protocol.PacketCodec
import com.khonsu.pad.core.protocol.PacketType
import com.khonsu.pad.core.security.Base32
import com.khonsu.pad.core.security.KeyMaterial
import com.khonsu.pad.core.security.toHex
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.net.URLDecoder

data class FoundPc(val name: String, val pcIdHex: String, val address: String, val udpPort: Int, val tcpPort: Int)

/** Busca receptores en todas las redes del móvil (WiFi y anclaje USB) por difusión UDP. */
object Discovery {
    fun broadcastTargets(): List<InetAddress> {
        val result = linkedSetOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
        runCatching {
            for (ni in NetworkInterface.getNetworkInterfaces()) {
                if (!ni.isUp || ni.isLoopback) continue
                for (ia in ni.interfaceAddresses) {
                    if (ia.address is Inet4Address) ia.broadcast?.let { result.add(it) }
                }
            }
        }
        return result.toList()
    }

    fun scan(port: Int = 47800, timeoutMs: Int = 1200): List<FoundPc> {
        val found = linkedMapOf<String, FoundPc>()
        val packet = PacketCodec.encode(PacketType.DISCOVER, 0, ByteArray(0), null)
        DatagramSocket().use { socket ->
            socket.broadcast = true
            val targets = broadcastTargets()
            fun sendAll() = targets.forEach { t -> runCatching { socket.send(DatagramPacket(packet, packet.size, t, port)) } }
            sendAll()
            val start = System.currentTimeMillis()
            var resent = false
            val buf = ByteArray(PacketCodec.MAX_PACKET_SIZE)
            while (true) {
                val elapsed = System.currentTimeMillis() - start
                if (elapsed >= timeoutMs) break
                if (!resent && elapsed > timeoutMs / 3) { sendAll(); resent = true }
                socket.soTimeout = (timeoutMs - elapsed).toInt().coerceIn(1, 200)
                val p = DatagramPacket(buf, buf.size)
                try {
                    socket.receive(p)
                } catch (e: SocketTimeoutException) {
                    continue
                }
                val raw = PacketCodec.parse(buf, p.length) ?: continue
                if (raw.type != PacketType.DISCOVER_REPLY) continue
                val r = runCatching { DiscoverReply.read(raw.payload) }.getOrNull() ?: continue
                val addr = p.address.hostAddress ?: continue
                val id = r.pcId.toHex()
                found["$id@$addr"] = FoundPc(r.name, id, addr, r.udpPort, r.tcpPort)
            }
        }
        return found.values.toList()
    }
}

/** Datos de emparejamiento: lo que codifica el QR del receptor. */
data class PairingInfo(
    val key: ByteArray,
    val name: String,
    val hosts: List<String>,
    val udpPort: Int = 47800,
    val tcpPort: Int = 47801,
) {
    val pcIdHex: String get() = KeyMaterial.pcId(key).toHex()
    val keyText: String get() = Base32.encode(key)

    override fun equals(other: Any?) = other is PairingInfo && other.key.contentEquals(key) && other.name == name && other.hosts == hosts
    override fun hashCode() = key.contentHashCode()

    companion object {
        /** `khonsupad://pair?k=CLAVE&n=Nombre&h=ip1,ip2&u=47800&t=47801` */
        fun parseUri(uri: String): PairingInfo? {
            val trimmed = uri.trim()
            if (!trimmed.startsWith("khonsupad://pair")) return null
            val query = trimmed.substringAfter('?', "")
            val params = query.split('&').filter { '=' in it }.associate {
                val (k, v) = it.split('=', limit = 2)
                k to URLDecoder.decode(v, "UTF-8")
            }
            val key = Base32.parsePairingKey(params["k"] ?: return null) ?: return null
            return PairingInfo(
                key = key,
                name = params["n"]?.takeIf { it.isNotBlank() } ?: "PC",
                hosts = params["h"].orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() },
                udpPort = params["u"]?.toIntOrNull() ?: 47800,
                tcpPort = params["t"]?.toIntOrNull() ?: 47801,
            )
        }
    }
}
