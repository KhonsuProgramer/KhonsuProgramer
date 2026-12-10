package com.khonsu.pad.core.protocol

/** Escritor little-endian para payloads del protocolo (espejo de ByteWriter en C#). */
class ByteWriter(capacity: Int = 64) {
    private var buf = ByteArray(capacity)
    var length = 0
        private set

    private fun ensure(n: Int) {
        if (length + n > buf.size) buf = buf.copyOf(maxOf(buf.size * 2, length + n))
    }

    fun u8(v: Int) = apply { ensure(1); buf[length++] = v.toByte() }

    fun u16(v: Int) = apply {
        ensure(2)
        buf[length++] = (v and 0xFF).toByte()
        buf[length++] = ((v ushr 8) and 0xFF).toByte()
    }

    fun i16(v: Int) = u16(v)

    fun i32(v: Int) = apply {
        ensure(4)
        for (i in 0 until 4) buf[length++] = ((v ushr (8 * i)) and 0xFF).toByte()
    }

    fun u32(v: Long) = i32(v.toInt())

    fun bytes(b: ByteArray) = apply { ensure(b.size); b.copyInto(buf, length); length += b.size }

    fun str(s: String) = apply {
        val bytes = s.toByteArray(Charsets.UTF_8)
        var n = bytes.size
        if (n > 255) {
            n = 255
            while (n > 0 && (bytes[n].toInt() and 0xC0) == 0x80) n--
        }
        u8(n)
        bytes(bytes.copyOf(n))
    }

    fun toByteArray(): ByteArray = buf.copyOf(length)
}

class TruncatedPayloadException : RuntimeException("Payload truncado")

/** Lector little-endian. Lanza [TruncatedPayloadException] si faltan bytes. */
class ByteReader(private val data: ByteArray, private var pos: Int = 0, private val end: Int = data.size) {
    val remaining get() = end - pos

    private fun need(n: Int) {
        if (pos + n > end) throw TruncatedPayloadException()
    }

    fun u8(): Int { need(1); return data[pos++].toInt() and 0xFF }
    fun u16(): Int { need(2); val v = (data[pos].toInt() and 0xFF) or ((data[pos + 1].toInt() and 0xFF) shl 8); pos += 2; return v }
    fun i16(): Int = u16().toShort().toInt()
    fun i32(): Int {
        need(4)
        var v = 0
        for (i in 0 until 4) v = v or ((data[pos + i].toInt() and 0xFF) shl (8 * i))
        pos += 4
        return v
    }
    fun u32(): Long = i32().toLong() and 0xFFFFFFFFL
    fun bytes(n: Int): ByteArray { need(n); val r = data.copyOfRange(pos, pos + n); pos += n; return r }
    fun str(): String { val n = u8(); need(n); val s = String(data, pos, n, Charsets.UTF_8); pos += n; return s }
}
