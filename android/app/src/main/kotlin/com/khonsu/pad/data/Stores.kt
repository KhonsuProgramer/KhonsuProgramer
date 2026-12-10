package com.khonsu.pad.data

import android.content.Context
import com.khonsu.pad.core.net.PairingInfo
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.core.security.Base32
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.io.File

/** Perfiles guardados como JSON en el almacenamiento privado de la app. */
class ProfileStore(context: Context) {
    private val dir = File(context.filesDir, "profiles").apply { mkdirs() }
    private val prefs = context.getSharedPreferences("profiles", Context.MODE_PRIVATE)
    private val _all = MutableStateFlow<List<Profile>>(emptyList())
    val all: StateFlow<List<Profile>> = _all

    init {
        load()
        val firstRun = _all.value.isEmpty()
        if (firstRun) setActive(ProfileTarget.PC, Defaults.fpsKeyboardMouse().id)
        seedNewDefaults(firstRun)
    }

    /**
     * Añade los perfiles de ejemplo que aún no se han ofrecido (también al actualizar la app),
     * sin volver a crear los que el usuario borró. Un perfil de nube nuevo pasa a ser el activo.
     */
    private fun seedNewDefaults(firstRun: Boolean) {
        val seeded = prefs.getStringSet("seeded", null)?.toMutableSet()
            ?: if (firstRun) mutableSetOf() else LEGACY_DEFAULTS.toMutableSet()
        for (p in Defaults.all()) {
            if (!seeded.add(p.id)) continue
            if (get(p.id) == null) save(p)
            if (p.id == Defaults.cloudShooter().id) setActive(ProfileTarget.CLOUD, p.id)
        }
        prefs.edit().putStringSet("seeded", seeded).apply()
    }

    private companion object {
        /** Perfiles de ejemplo de la primera versión, antes de llevar la cuenta en "seeded". */
        val LEGACY_DEFAULTS = setOf("fps-kbm", "xbox-pc", "cloud-pad")
    }

    private fun load() {
        _all.value = dir.listFiles { f -> f.extension == "json" }.orEmpty()
            .mapNotNull { f -> runCatching { ProfileCodec.fromJson(f.readText()) }.getOrNull() }
            .sortedBy { it.name.lowercase() }
    }

    fun get(id: String): Profile? = _all.value.firstOrNull { it.id == id }

    fun save(p: Profile) {
        File(dir, "${p.id}.json").writeText(ProfileCodec.toJson(p))
        _all.value = (_all.value.filterNot { it.id == p.id } + p).sortedBy { it.name.lowercase() }
    }

    fun delete(id: String) {
        File(dir, "$id.json").delete()
        _all.value = _all.value.filterNot { it.id == id }
    }

    fun duplicate(id: String): Profile? {
        val p = get(id) ?: return null
        val copy = p.copy(id = ProfileCodec.newId(), name = "${p.name} (copia)", games = emptyList())
        save(copy)
        return copy
    }

    fun forTarget(t: ProfileTarget) = _all.value.filter { it.target == t }

    fun active(t: ProfileTarget): Profile {
        val id = prefs.getString("active_${t.name}", null)
        return id?.let(::get)?.takeIf { it.target == t }
            ?: forTarget(t).firstOrNull()
            ?: (if (t == ProfileTarget.CLOUD) Defaults.cloudShooter() else Defaults.fpsKeyboardMouse()).also { save(it) }
    }

    fun setActive(t: ProfileTarget, id: String) = prefs.edit().putString("active_${t.name}", id).apply()

    fun findForGame(exe: String): Profile? = forTarget(ProfileTarget.PC).firstOrNull { it.matchesGame(exe) }

    fun restoreDefaults() = Defaults.all().forEach { save(it) }
}

@Serializable
data class SavedPc(
    val pcIdHex: String,
    val name: String,
    val key: String,
    val hosts: List<String>,
    val udpPort: Int = 47800,
    val tcpPort: Int = 47801,
    val lastUsed: Long = 0,
) {
    val keyBytes: ByteArray get() = Base32.decode(key)

    companion object {
        fun from(p: PairingInfo) = SavedPc(p.pcIdHex, p.name, p.keyText, p.hosts, p.udpPort, p.tcpPort, System.currentTimeMillis())
    }
}

/** PCs emparejados. La clave solo se guarda en el almacenamiento privado de la app. */
class PairingStore(context: Context) {
    private val prefs = context.getSharedPreferences("pairings", Context.MODE_PRIVATE)
    private val serializer = ListSerializer(SavedPc.serializer())
    private val _all = MutableStateFlow(load())
    val all: StateFlow<List<SavedPc>> = _all

    private fun load(): List<SavedPc> =
        runCatching { ProfileCodec.json.decodeFromString(serializer, prefs.getString("list", "[]")!!) }.getOrDefault(emptyList())

    private fun persist(list: List<SavedPc>) {
        val sorted = list.sortedByDescending { it.lastUsed }
        prefs.edit().putString("list", ProfileCodec.json.encodeToString(serializer, sorted)).apply()
        _all.value = sorted
    }

    fun save(pc: SavedPc) = persist(_all.value.filterNot { it.pcIdHex == pc.pcIdHex } + pc)

    fun touch(pcIdHex: String, extraHost: String? = null) {
        val pc = _all.value.firstOrNull { it.pcIdHex == pcIdHex } ?: return
        val hosts = if (extraHost != null) (listOf(extraHost) + pc.hosts).distinct().take(6) else pc.hosts
        save(pc.copy(lastUsed = System.currentTimeMillis(), hosts = hosts))
    }

    fun forget(pcIdHex: String) = persist(_all.value.filterNot { it.pcIdHex == pcIdHex })

    fun mostRecent(): SavedPc? = _all.value.maxByOrNull { it.lastUsed }
}
