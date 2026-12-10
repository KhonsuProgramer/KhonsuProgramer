package com.khonsu.pad.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.net.PairingInfo
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.data.SavedPc
import com.khonsu.pad.ui.theme.KColors

sealed interface Screen {
    data object Home : Screen
    data object Connect : Screen
    data object Play : Screen
    data object CloudPicker : Screen
    data class Cloud(val url: String, val desktopMode: Boolean) : Screen
    data class Profiles(val target: ProfileTarget) : Screen
    data class Editor(val profileId: String) : Screen
    data class Settings(val profileId: String) : Screen
}

/** Navegación sencilla con pila propia (sin dependencias extra). */
class Navigator {
    val stack = mutableStateListOf<Screen>(Screen.Home)
    val current get() = stack.last()
    fun go(s: Screen) { stack.add(s) }
    fun back(): Boolean { if (stack.size <= 1) return false; stack.removeAt(stack.lastIndex); return true }
    fun replace(s: Screen) { stack[stack.lastIndex] = s }
}

@Composable
fun AppRoot(incomingLink: String?, onLinkHandled: () -> Unit) {
    val nav = remember { Navigator() }
    val context = LocalContext.current

    // Enlaces externos: emparejamiento o perfil compartido.
    LaunchedEffect(incomingLink) {
        val link = incomingLink ?: return@LaunchedEffect
        onLinkHandled()
        val pairing = PairingInfo.parseUri(link)
        if (pairing != null) {
            KhonsuApp.instance.pairings.save(SavedPc.from(pairing))
            Toast.makeText(context, "PC «${pairing.name}» emparejado", Toast.LENGTH_SHORT).show()
            nav.go(Screen.Connect)
        } else if (link.startsWith("khonsupad://profile/")) {
            runCatching { ProfileCodec.fromShareCode(link.removePrefix("khonsupad://profile/")) }
                .onSuccess {
                    KhonsuApp.instance.profiles.save(it)
                    Toast.makeText(context, "Perfil «${it.name}» importado", Toast.LENGTH_SHORT).show()
                    nav.go(Screen.Profiles(it.target))
                }
        }
    }

    BackHandler(enabled = nav.stack.size > 1) { nav.back() }

    Box(Modifier.fillMaxSize().background(KColors.Bg)) {
        when (val s = nav.current) {
            Screen.Home -> HomeScreen(nav)
            Screen.Connect -> ConnectScreen(nav)
            Screen.Play -> PlayScreen(nav)
            Screen.CloudPicker -> CloudPickerScreen(nav)
            is Screen.Cloud -> CloudScreen(nav, s.url, s.desktopMode)
            is Screen.Profiles -> ProfilesScreen(nav, s.target)
            is Screen.Editor -> EditorScreen(nav, s.profileId)
            is Screen.Settings -> SettingsScreen(nav, s.profileId)
        }
    }
}
