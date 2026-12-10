package com.khonsu.pad.core

import com.khonsu.pad.core.net.ConnState
import com.khonsu.pad.core.net.PcClient
import com.khonsu.pad.core.net.PcClientListener
import com.khonsu.pad.core.net.Transport
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.PadButton
import com.khonsu.pad.core.security.Base32
import org.junit.jupiter.api.Assumptions.assumeTrue
import java.io.File
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * Prueba de extremo a extremo contra el receptor C# real (khonsupad-cli).
 * Se ejecuta con: ./gradlew :core:test -DcliReceiver=/ruta/khonsupad-cli.dll
 */
class IntegrationTest {
    private fun withReceiver(udp: Int, tcp: Int, block: (key: ByteArray, lines: List<String>) -> Unit) {
        val dll = System.getProperty("cliReceiver").orEmpty()
        assumeTrue(dll.isNotEmpty() && File(dll).exists(), "receptor CLI no indicado")
        val key = ByteArray(16) { (it * 7 + 3).toByte() }
        val dotnet = System.getenv("DOTNET") ?: "dotnet"
        val proc = ProcessBuilder(dotnet, dll, "--key", Base32.encode(key), "--udp", "$udp", "--tcp", "$tcp")
            .redirectErrorStream(true).start()
        val lines = Collections.synchronizedList(mutableListOf<String>())
        val ready = CountDownLatch(1)
        Thread {
            proc.inputStream.bufferedReader().forEachLine {
                lines += it
                if ("Escuchando" in it) ready.countDown()
            }
        }.apply { isDaemon = true; start() }
        try {
            assertTrue(ready.await(20, TimeUnit.SECONDS), "el receptor no arrancó: $lines")
            block(key, lines)
        } finally {
            proc.destroy()
            proc.waitFor(5, TimeUnit.SECONDS)
        }
    }

    private fun runClient(transport: Transport, key: ByteArray, lines: List<String>) {
        val connected = CountDownLatch(1)
        val latency = CountDownLatch(1)
        val client = PcClient(transport, key, "Prueba", object : PcClientListener {
            override fun onStateChanged(state: ConnState, detail: String) { if (state == ConnState.CONNECTED) connected.countDown() }
            override fun onLatency(rttMs: Int) { latency.countDown() }
        })
        client.start()
        try {
            assertTrue(connected.await(10, TimeUnit.SECONDS), "no conectó: $lines")
            client.submit(ControllerState(keys = intArrayOf(0x57)))
            Thread.sleep(100)
            client.submit(ControllerState(keys = intArrayOf(0x57), mouseX = 25, mouseY = -5, buttons = PadButton.A.bit, flags = 1))
            Thread.sleep(100)
            client.submit(ControllerState(mouseX = 25, mouseY = -5))
            assertTrue(latency.await(5, TimeUnit.SECONDS), "sin PONG")
            Thread.sleep(200)
        } finally {
            client.stop()
        }
        Thread.sleep(300)
        val log = lines.toList()
        assertTrue(log.none { "[mouse] move -25" in it }, "movimiento inesperado")
        for (expected in listOf("Conectado: Prueba", "[key] down 87", "[mouse] move 25 -5", "[pad] connect", "buttons=1000", "[key] up 87", "Sesión cerrada")) {
            assertTrue(log.any { expected in it }, "falta «$expected» en:\n${log.joinToString("\n")}")
        }
    }

    @Test
    fun udpEndToEnd() = withReceiver(47910, 47911) { key, lines ->
        runClient(Transport.Udp(listOf("10.255.255.1", "127.0.0.1"), 47910), key, lines) // la primera IP no responde
    }

    @Test
    fun tcpEndToEnd() = withReceiver(47920, 47921) { key, lines ->
        runClient(Transport.Tcp("127.0.0.1", 47921), key, lines)
    }

    @Test
    fun wrongKeyNeverConnects() = withReceiver(47930, 47931) { _, lines ->
        val connected = CountDownLatch(1)
        val client = PcClient(Transport.Udp(listOf("127.0.0.1"), 47930), ByteArray(16), "Intruso", object : PcClientListener {
            override fun onStateChanged(state: ConnState, detail: String) { if (state == ConnState.CONNECTED) connected.countDown() }
        })
        client.start()
        val ok = connected.await(4, TimeUnit.SECONDS)
        client.stop()
        assertTrue(!ok, "conectó con clave incorrecta")
        assertTrue(lines.any { "clave incorrecta" in it }, lines.joinToString("\n"))
    }
}
