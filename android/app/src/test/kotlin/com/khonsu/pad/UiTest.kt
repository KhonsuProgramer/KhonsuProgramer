package com.khonsu.pad

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.core.security.Base32
import com.khonsu.pad.data.SavedPc
import com.khonsu.pad.game.PcConnection
import com.khonsu.pad.ui.CloudPickerScreen
import com.khonsu.pad.ui.EditorScreen
import com.khonsu.pad.ui.HudLayer
import com.khonsu.pad.ui.StatusPill
import com.khonsu.pad.ui.rememberGameSession
import com.khonsu.pad.ui.sessionProfile
import com.khonsu.pad.ui.theme.KColors
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.PadButton
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.khonsu.pad.ui.HomeScreen
import com.khonsu.pad.ui.Navigator
import com.khonsu.pad.ui.PlayScreen
import com.khonsu.pad.ui.ProfilesScreen
import com.khonsu.pad.ui.SettingsScreen
import com.khonsu.pad.ui.theme.KhonsuTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Dibuja la jerarquía de vistas por software: captureToImage() espera un redibujado de hardware que Robolectric no produce. */
private fun AndroidComposeTestRule<*, ComponentActivity>.screenshot(name: String) {
    val dir = System.getProperty("screenshotDir")?.takeIf { it.isNotBlank() } ?: return
    waitForIdle()
    File(dir).mkdirs()
    val view = activity.window.decorView
    val bmp = Bitmap.createBitmap(view.width.coerceAtLeast(1), view.height.coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    runOnUiThread { view.draw(Canvas(bmp)) }
    File(dir, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w400dp-h860dp-xxhdpi")
class PortraitUiTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun homeScreen() {
        rule.setContent { KhonsuTheme { HomeScreen(remember { Navigator() }) } }
        rule.onNodeWithText("Jugar en el PC").assertExists()
        rule.onNodeWithText("Jugar en la nube").assertExists()
        rule.screenshot("01-inicio")
    }

    @Test
    fun profilesScreen() {
        rule.setContent { KhonsuTheme { ProfilesScreen(remember { Navigator() }, ProfileTarget.PC) } }
        rule.onNodeWithText("● FPS · Teclado y ratón", substring = true).assertExists()
        rule.onNodeWithText("Mando Xbox (PC)", substring = true).assertExists()
        rule.screenshot("05-perfiles")
    }

    @Test
    fun cloudPickerImportsPcProfile() {
        val store = KhonsuApp.instance.profiles
        rule.setContent { KhonsuTheme { CloudPickerScreen(remember { Navigator() }) } }
        // Perfil de nube por defecto: el de shooter de móvil
        assertTrue(store.active(ProfileTarget.CLOUD).id == "cloud-shooter")
        rule.onNodeWithText("Shooter móvil (nube)").assertExists()
        rule.screenshot("08-nube-elegir-perfil")
        rule.onNodeWithText("Usar perfil de PC").performScrollTo().performClick()
        rule.onNodeWithText("FPS · Teclado y ratón").performClick()
        rule.onNodeWithText("«FPS · Teclado y ratón (nube)» listo").assertExists()
        val active = store.active(ProfileTarget.CLOUD)
        assertTrue(active.name == "FPS · Teclado y ratón (nube)" && active.target == ProfileTarget.CLOUD && active.usesGamepad)
        rule.onNodeWithText("Aceptar").performClick()
        rule.onNodeWithText("FPS · Teclado y ratón (nube)").assertExists()
    }

    @Test
    fun settingsScreen() {
        rule.setContent { KhonsuTheme { SettingsScreen(remember { Navigator() }, "fps-kbm") } }
        rule.onNodeWithText("Sensibilidad lenta").assertExists()
        rule.screenshot("06-ajustes-giroscopio")
    }

    @Test
    fun apexSettingsComputeExactSensitivity() {
        rule.setContent { KhonsuTheme { SettingsScreen(remember { Navigator() }, "apex-pc") } }
        rule.onNodeWithText("Juego y sensibilidad").performScrollTo()
        rule.screenshot("11-ajustes-apex")
        // Apex: 0,022°/cuenta; con sensibilidad 2 → 360 / (0,022 × 2) ≈ 8182 cuentas por vuelta.
        rule.onNodeWithText("Sensibilidad del ratón en Apex Legends").performScrollTo().performTextReplacement("2")
        rule.waitForIdle()
        val aim = KhonsuApp.instance.profiles.get("apex-pc")!!.aim
        assertEquals(8182f, aim.countsPer360, 1f)
        assertEquals(2f, aim.gameSens)
        rule.onNodeWithText("Call of Duty: Warzone").performScrollTo().performClick()
        rule.waitForIdle()
        val wz = KhonsuApp.instance.profiles.get("apex-pc")!!
        assertEquals("warzone", wz.aim.game)
        assertTrue(wz.games.contains("cod.exe"))
        KhonsuApp.instance.profiles.save(com.khonsu.pad.core.profile.Defaults.apexPc())
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w860dp-h400dp-land-xxhdpi")
class LandscapeUiTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val w = 860f * 3
    private val h = 400f * 3

    @Test
    fun playScreenFpsHud() {
        KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "fps-kbm")
        rule.setContent { KhonsuTheme { PlayScreen(remember { Navigator() }) } }
        rule.onNodeWithText("Sin conexión", substring = true).assertExists()
        // Dedo en el joystick y otro en disparar, para ver los marcadores.
        rule.onRoot().performTouchInput {
            down(0, Offset(0.14f * w, 0.68f * h))
            moveTo(0, Offset(0.14f * w + 90f, 0.68f * h - 120f))
            down(1, Offset(0.83f * w, 0.56f * h))
        }
        rule.waitForIdle()
        Thread.sleep(150)
        rule.waitForIdle()
        rule.screenshot("02-hud-fps")
        rule.onRoot().performTouchInput { up(0); up(1) }
    }

    @Test
    fun playScreenXboxHud() {
        KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "xbox-pc")
        rule.setContent { KhonsuTheme { PlayScreen(remember { Navigator() }) } }
        rule.waitForIdle()
        rule.screenshot("03-hud-xbox")
        KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "fps-kbm")
    }

    @Test
    fun editorSelectsAndEditsControl() {
        rule.setContent { KhonsuTheme { EditorScreen(remember { Navigator() }, "fps-kbm") } }
        rule.onNodeWithText("Toca un control", substring = true).assertExists()
        rule.onRoot().performTouchInput { click(Offset(0.83f * w, 0.56f * h)) } // botón Disparar
        rule.onNodeWithText("Acción: Clic izq.").assertExists()
        rule.screenshot("04-editor")
        rule.onNodeWithText("Acción: Clic izq.").performClick()
        rule.onNodeWithText("Elegir acción").assertExists()
    }

    @Test
    fun cloudShooterHudDrivesVirtualGamepad() {
        val sent = Collections.synchronizedList(mutableListOf<ControllerState>())
        KhonsuApp.instance.profiles.setActive(ProfileTarget.CLOUD, "cloud-shooter")
        rule.setContent {
            KhonsuTheme {
                val session = rememberGameSession(ProfileTarget.CLOUD)
                val profile = sessionProfile(session)
                DisposableEffect(Unit) { session.loop.sink = { sent += it }; onDispose { session.loop.sink = null } }
                Box(Modifier.fillMaxSize()) {
                    HudLayer(session, profile)
                    StatusPill(profile.name, KColors.Good, Modifier.align(Alignment.TopCenter)) {}
                }
            }
        }
        rule.waitForIdle()
        // Dedo izquierdo en cualquier punto de la zona, empujado a tope hacia delante; dedo derecho mirando.
        rule.onRoot().performTouchInput {
            down(0, Offset(0.10f * w, 0.85f * h))
            moveTo(0, Offset(0.10f * w, 0.85f * h - 0.25f * h))
            down(1, Offset(0.80f * w, 0.62f * h)) // Disparar (arrastrar también apunta)
        }
        Thread.sleep(150)
        rule.waitForIdle()
        rule.screenshot("09-nube-shooter")
        val s = sent.last()
        assertTrue("stick izq. a tope: ${s.ly}", s.ly > 30000)
        assertTrue("correr (L3)", s.buttons and PadButton.L3.bit != 0)
        assertTrue("disparo (RT)", s.rt == 255)
        rule.onRoot().performTouchInput { up(0); up(1) }
    }

    @Test
    fun apexHudWheelRunsAndShoots() {
        val sent = Collections.synchronizedList(mutableListOf<ControllerState>())
        KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "apex-pc")
        rule.setContent {
            KhonsuTheme {
                val session = rememberGameSession(ProfileTarget.PC)
                val profile = sessionProfile(session)
                DisposableEffect(Unit) { session.loop.sink = { sent += it }; onDispose { session.loop.sink = null } }
                Box(Modifier.fillMaxSize()) { HudLayer(session, profile) }
            }
        }
        rule.waitForIdle()
        // Rueda: el dedo cae en cualquier punto de la zona y se lleva al borde hacia delante → W + Mayús (correr).
        rule.onRoot().performTouchInput {
            down(0, Offset(0.14f * w, 0.78f * h))
            moveTo(0, Offset(0.14f * w, 0.78f * h - 0.30f * h))
            down(1, Offset(0.80f * w, 0.60f * h))
        }
        Thread.sleep(150)
        rule.waitForIdle()
        rule.screenshot("10-hud-apex")
        val s = sent.last()
        assertTrue("W: ${s.keys.toList()}", 0x57 in s.keys)
        assertTrue("correr con Mayús", 0x10 in s.keys)
        assertTrue("disparo", s.mouseButtons and 0x01 != 0)
        rule.onRoot().performTouchInput { up(0); up(1) }
        KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "fps-kbm")
    }

    /**
     * Extremo a extremo: HUD táctil → InputLoop → PcClient → receptor C# real.
     * ./gradlew :app:testDebugUnitTest -DcliReceiver=/ruta/khonsupad-cli.dll
     */
    @Test
    fun touchingJumpSendsSpaceToRealReceiver() {
        val dll = System.getProperty("cliReceiver").orEmpty()
        assumeTrue(dll.isNotEmpty() && File(dll).exists())
        val key = ByteArray(16) { (it * 11 + 5).toByte() }
        val proc = ProcessBuilder(System.getenv("DOTNET") ?: "dotnet", dll, "--key", Base32.encode(key), "--udp", "47940", "--tcp", "47941")
            .redirectErrorStream(true).start()
        val lines = Collections.synchronizedList(mutableListOf<String>())
        val ready = CountDownLatch(1)
        Thread { proc.inputStream.bufferedReader().forEachLine { lines += it; if ("Escuchando" in it) ready.countDown() } }
            .apply { isDaemon = true; start() }
        try {
            assertTrue(ready.await(20, TimeUnit.SECONDS))
            KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, "fps-kbm")
            val pc = SavedPc("test", "PC de prueba", Base32.encode(key), listOf("127.0.0.1"), 47940, 47941)
            PcConnection.connect(KhonsuApp.instance, pc, overUsbAdb = false)
            rule.setContent { KhonsuTheme { PlayScreen(remember { Navigator() }) } }
            val deadline = System.currentTimeMillis() + 10_000
            while (lines.none { "Conectado" in it } && System.currentTimeMillis() < deadline) Thread.sleep(50)
            rule.onRoot().performTouchInput { down(0, Offset(0.93f * w, 0.78f * h)) } // Saltar (Espacio)
            Thread.sleep(300)
            rule.onRoot().performTouchInput { up(0) }
            Thread.sleep(300)
            rule.waitForIdle()
            rule.screenshot("07-conectado")
            PcConnection.disconnect()
            Thread.sleep(300)
            val log = lines.joinToString("\n")
            assertTrue(log, "[key] down 32" in log)
            assertTrue(log, "[key] up 32" in log)
            assertTrue(log, "Sesión cerrada" in log)
        } finally {
            PcConnection.disconnect()
            proc.destroy()
        }
    }
}
