package com.khonsu.pad.core.security

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object KeyMaterial {
    const val PAIRING_KEY_SIZE = 16
    private val random = SecureRandom()

    fun newNonce(): ByteArray = ByteArray(8).also { random.nextBytes(it) }

    fun hmacSha256(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }

    /** SHA256("KPID" ‖ K)[0..8] */
    fun pcId(pairingKey: ByteArray): ByteArray =
        MessageDigest.getInstance("SHA-256").digest("KPID".toByteArray(Charsets.US_ASCII) + pairingKey).copyOf(8)

    /** HMAC-SHA256(K, "KPSESSION" ‖ nonceCliente ‖ nonceServidor) */
    fun sessionKey(pairingKey: ByteArray, clientNonce: ByteArray, serverNonce: ByteArray): ByteArray =
        hmacSha256(pairingKey, "KPSESSION".toByteArray(Charsets.US_ASCII) + clientNonce + serverNonce)

    /** Comparación en tiempo constante. */
    fun constantTimeEquals(a: ByteArray, b: ByteArray): Boolean = MessageDigest.isEqual(a, b)
}

/** Base32 RFC 4648 sin relleno; tolera guiones, espacios, minúsculas y confusiones 0/O 1/I 8/B. */
object Base32 {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

    fun encode(data: ByteArray): String {
        val sb = StringBuilder((data.size * 8 + 4) / 5)
        var buffer = 0
        var bits = 0
        for (b in data) {
            buffer = (buffer shl 8) or (b.toInt() and 0xFF)
            bits += 8
            while (bits >= 5) {
                sb.append(ALPHABET[(buffer shr (bits - 5)) and 31])
                bits -= 5
            }
        }
        if (bits > 0) sb.append(ALPHABET[(buffer shl (5 - bits)) and 31])
        return sb.toString()
    }

    fun decode(text: String): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        var buffer = 0
        var bits = 0
        for (raw in text) {
            if (raw == '-' || raw == ' ' || raw == '=') continue
            val c = when (val u = raw.uppercaseChar()) { '0' -> 'O'; '1' -> 'I'; '8' -> 'B'; else -> u }
            val v = ALPHABET.indexOf(c)
            require(v >= 0) { "Carácter no válido en la clave: '$raw'" }
            buffer = (buffer shl 5) or v
            bits += 5
            if (bits >= 8) {
                out.write((buffer shr (bits - 8)) and 0xFF)
                bits -= 8
            }
        }
        return out.toByteArray()
    }

    fun grouped(encoded: String): String = encoded.chunked(4).joinToString("-")

    /** Devuelve la clave de 16 bytes o null si el texto no es válido. */
    fun parsePairingKey(text: String): ByteArray? =
        runCatching { decode(text.trim()) }.getOrNull()?.takeIf { it.size == KeyMaterial.PAIRING_KEY_SIZE }
}

fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it.toInt() and 0xFF) }

fun String.hexToBytes(): ByteArray = chunked(2).map { it.toInt(16).toByte() }.toByteArray()
