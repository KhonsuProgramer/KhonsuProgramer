package com.khonsu.pad.core.profile

import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.UUID
import java.util.zip.Deflater
import java.util.zip.Inflater

/** JSON de perfiles y "códigos para compartir" compactos (caben en un QR). */
object ProfileCodec {
    private const val SHARE_PREFIX = "KP1."

    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
        prettyPrint = false
        classDiscriminator = "t"
    }

    fun toJson(p: Profile): String = json.encodeToString(Profile.serializer(), p)

    fun fromJson(text: String): Profile = json.decodeFromString(Profile.serializer(), text)

    fun toShareCode(p: Profile): String {
        val raw = toJson(p).toByteArray(Charsets.UTF_8)
        val deflater = Deflater(Deflater.BEST_COMPRESSION, true)
        deflater.setInput(raw)
        deflater.finish()
        val out = ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!deflater.finished()) out.write(buf, 0, deflater.deflate(buf))
        deflater.end()
        return SHARE_PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(out.toByteArray())
    }

    /** Importa un código o un JSON. El perfil recibe un id nuevo para no pisar los existentes. */
    fun fromShareCode(text: String): Profile {
        val t = text.trim()
        val jsonText = if (t.startsWith(SHARE_PREFIX)) {
            val data = Base64.getUrlDecoder().decode(t.removePrefix(SHARE_PREFIX))
            val inflater = Inflater(true)
            inflater.setInput(data)
            val out = ByteArrayOutputStream()
            val buf = ByteArray(1024)
            while (!inflater.finished()) {
                val n = inflater.inflate(buf)
                if (n == 0 && (inflater.needsInput() || inflater.needsDictionary())) break
                out.write(buf, 0, n)
                require(out.size() < 1_000_000) { "Código demasiado grande" }
            }
            inflater.end()
            out.toString(Charsets.UTF_8.name())
        } else {
            t
        }
        return fromJson(jsonText).copy(id = newId())
    }

    fun newId(): String = UUID.randomUUID().toString().take(8)
}
