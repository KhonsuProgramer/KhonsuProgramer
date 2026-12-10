package com.khonsu.pad.core.protocol

import com.khonsu.pad.core.security.KeyMaterial

enum class PacketType(val code: Int) {
    DISCOVER(0x01),
    DISCOVER_REPLY(0x02),
    HELLO(0x10),
    WELCOME(0x11),
    STATE(0x20),
    PING(0x30),
    PONG(0x31),
    RUMBLE(0x40),
    FOREGROUND(0x41),
    BYE(0x50);

    val authenticated get() = this != DISCOVER && this != DISCOVER_REPLY

    companion object {
        private val byCode = entries.associateBy { it.code }
        fun of(code: Int): PacketType? = byCode[code]
    }
}

class RawPacket(
    val type: PacketType,
    val seq: Long,
    val payload: ByteArray,
    private val signed: ByteArray?,
    private val tag: ByteArray?,
) {
    fun verify(key: ByteArray): Boolean {
        if (signed == null || tag == null) return false
        return KeyMaterial.constantTimeEquals(PacketCodec.computeTag(key, signed), tag)
    }
}

object PacketCodec {
    const val VERSION = 1
    const val HEADER_SIZE = 8
    const val TAG_SIZE = 8
    const val MAX_PACKET_SIZE = 1200

    fun computeTag(key: ByteArray, data: ByteArray): ByteArray = KeyMaterial.hmacSha256(key, data).copyOf(TAG_SIZE)

    fun encode(type: PacketType, seq: Long, payload: ByteArray, key: ByteArray?): ByteArray {
        val header = ByteWriter(HEADER_SIZE + payload.size + TAG_SIZE)
            .u8(0x4B).u8(0x50).u8(VERSION).u8(type.code).u32(seq)
            .bytes(payload)
            .toByteArray()
        if (!type.authenticated) return header
        requireNotNull(key) { "$type necesita clave" }
        return header + computeTag(key, header)
    }

    fun parse(data: ByteArray, length: Int = data.size): RawPacket? {
        if (length < HEADER_SIZE || length > MAX_PACKET_SIZE) return null
        if (data[0] != 0x4B.toByte() || data[1] != 0x50.toByte() || data[2].toInt() != VERSION) return null
        val type = PacketType.of(data[3].toInt() and 0xFF) ?: return null
        val seq = ByteReader(data, 4, 8).u32()
        if (!type.authenticated) return RawPacket(type, seq, data.copyOfRange(HEADER_SIZE, length), null, null)
        if (length < HEADER_SIZE + TAG_SIZE) return null
        val payloadEnd = length - TAG_SIZE
        return RawPacket(
            type, seq,
            payload = data.copyOfRange(HEADER_SIZE, payloadEnd),
            signed = data.copyOfRange(0, payloadEnd),
            tag = data.copyOfRange(payloadEnd, length),
        )
    }
}

// ---------- Mensajes ----------

data class DiscoverReply(val pcId: ByteArray, val udpPort: Int, val tcpPort: Int, val name: String) {
    fun write() = ByteWriter().bytes(pcId).u16(udpPort).u16(tcpPort).str(name).toByteArray()

    companion object {
        fun read(p: ByteArray) = ByteReader(p).run { DiscoverReply(bytes(8), u16(), u16(), str()) }
    }
}

data class Hello(val clientNonce: ByteArray, val flags: Int, val deviceName: String) {
    fun write() = ByteWriter().bytes(clientNonce).u8(flags).str(deviceName).toByteArray()

    companion object {
        fun read(p: ByteArray) = ByteReader(p).run { Hello(bytes(8), u8(), str()) }
    }
}

data class Welcome(val clientNonce: ByteArray, val serverNonce: ByteArray, val capabilities: Int, val foreground: String) {
    val xboxAvailable get() = (capabilities and CAP_XBOX) != 0

    fun write() = ByteWriter().bytes(clientNonce).bytes(serverNonce).u8(capabilities).str(foreground).toByteArray()

    companion object {
        const val CAP_XBOX = 0x01
        fun read(p: ByteArray) = ByteReader(p).run { Welcome(bytes(8), bytes(8), u8(), str()) }
    }
}

object Messages {
    fun ping(timeMs: Long, lastRttMs: Int) = ByteWriter().u32(timeMs).u16(lastRttMs.coerceIn(0, 65535)).toByteArray()
    fun readPong(p: ByteArray): Long = ByteReader(p).u32()
    fun readRumble(p: ByteArray): Pair<Int, Int> = ByteReader(p).run { u8() to u8() }
    fun readForeground(p: ByteArray): String = ByteReader(p).str()
}
