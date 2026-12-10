package com.khonsu.pad

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.mutableStateOf
import com.khonsu.pad.ui.AppRoot
import com.khonsu.pad.ui.theme.KhonsuTheme

class MainActivity : ComponentActivity() {
    /** Enlace khonsupad:// recibido (QR escaneado con la cámara del sistema, etc.). */
    private val incomingLink = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        incomingLink.value = intent?.dataString
        setContent {
            KhonsuTheme {
                AppRoot(incomingLink.value) { incomingLink.value = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.dataString?.let { incomingLink.value = it }
    }
}
