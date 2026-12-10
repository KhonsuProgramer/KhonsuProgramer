package com.khonsu.pad.core

import com.khonsu.pad.core.net.PairingInfo
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.Hello
import com.khonsu.pad.core.protocol.PacketCodec
import com.khonsu.pad.core.protocol.PacketType
import com.khonsu.pad.core.protocol.PadButton
import com.khonsu.pad.core.security.Base32
import com.khonsu.pad.core.security.KeyMaterial
import com.khonsu.pad.core.security.hexToBytes
import com.khonsu.pad.core.security.toHex
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProtocolTest {
    /** Mismos vectores que comprueba el receptor C# (generados con una implementación independiente). */
    @Test
    fun matchesSharedTestVectors() {
        val path = System.getProperty("vectors")
        val v = Json.parseToJsonElement(File(path).readText()).jsonObject.mapValues { it.value.jsonPrimitive.content }
        val key = v.getValue("pairingKeyHex").hexToBytes()
        assertEquals(v["pairingKeyBase32"], Base32.encode(key))
        assertEquals(v["pcIdHex"], KeyMaterial.pcId(key).toHex())
        val cn = v.getValue("clientNonceHex").hexToBytes()
        val sn = v.getValue("serverNonceHex").hexToBytes()
        val sk = KeyMaterial.sessionKey(key, cn, sn)
        assertEquals(v["sessionKeyHex"], sk.toHex())
        assertEquals(v["helloPacketHex"], PacketCodec.encode(PacketType.HELLO, 1, Hello(cn, 0, "Pixel").write(), key).toHex())
        val state = ControllerState(
            timeMs = 1000, buttons = PadButton.A.bit or PadButton.RB.bit, lx = 16384, ly = -16384, rx = 0, ry = 32767,
            lt = 0, rt = 255, mouseButtons = 1, mouseX = 120, mouseY = -40, wheel = 120, flags = 1, keys = intArrayOf(0x57, 0x10),
        )
        assertEquals(v["statePacketHex"], PacketCodec.encode(PacketType.STATE, 2, state.write(), sk).toHex())
    }

    @Test
    fun stateRoundTripAndTamper() {
        val key = ByteArray(32) { it.toByte() }
        val s = ControllerState(timeMs = 0xFFFFFFFFL, buttons = 0xFFFF, lx = -32768, ly = 32767, mouseX = Int.MIN_VALUE, keys = intArrayOf(1, 254))
        val pkt = PacketCodec.encode(PacketType.STATE, 0xFFFFFFFFL, s.write(), key)
        val raw = assertNotNull(PacketCodec.parse(pkt))
        assertEquals(0xFFFFFFFFL, raw.seq)
        assertTrue(raw.verify(key))
        assertTrue(ControllerState.read(raw.payload).sameInputAs(s))
        pkt[10] = (pkt[10] + 1).toByte()
        assertFalse(PacketCodec.parse(pkt)!!.verify(key))
        assertNull(PacketCodec.parse(byteArrayOf(1, 2, 3)))
    }

    @Test
    fun base32ToleratesTypos() {
        val key = ByteArray(16) { (it * 13).toByte() }
        val text = Base32.grouped(Base32.encode(key)).lowercase()
        assertContentEquals(key, Base32.parsePairingKey(text))
        assertContentEquals(Base32.decode("OIB"), Base32.decode("018"))
        assertNull(Base32.parsePairingKey("ABC"))
    }

    @Test
    fun parsesPairingUri() {
        val key = ByteArray(16) { it.toByte() }
        val p = assertNotNull(PairingInfo.parseUri("khonsupad://pair?k=${Base32.encode(key)}&n=Mi%20PC&h=192.168.1.5,192.168.42.10&u=47800&t=47801"))
        assertContentEquals(key, p.key)
        assertEquals("Mi PC", p.name)
        assertEquals(listOf("192.168.1.5", "192.168.42.10"), p.hosts)
        assertNull(PairingInfo.parseUri("https://example.com"))
        assertNull(PairingInfo.parseUri("khonsupad://pair?k=MAL"))
    }
}
