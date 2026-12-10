package com.khonsu.pad.core.input

/** Teclas de Windows (virtual-key codes) que se pueden asignar a un botón. */
data class WinKey(val vk: Int, val label: String, val group: String)

object WinKeys {
    val all: List<WinKey> = buildList {
        for (c in 'A'..'Z') add(WinKey(c.code, c.toString(), "Letras"))
        for (d in 0..9) add(WinKey(0x30 + d, d.toString(), "Números"))
        for (f in 1..12) add(WinKey(0x6F + f, "F$f", "Función"))
        addAll(
            listOf(
                WinKey(0x20, "Espacio", "Comunes"),
                WinKey(0x10, "Shift", "Comunes"),
                WinKey(0x11, "Ctrl", "Comunes"),
                WinKey(0x12, "Alt", "Comunes"),
                WinKey(0x09, "Tab", "Comunes"),
                WinKey(0x1B, "Esc", "Comunes"),
                WinKey(0x0D, "Enter", "Comunes"),
                WinKey(0x08, "Retroceso", "Comunes"),
                WinKey(0x14, "Bloq Mayús", "Comunes"),
                WinKey(0xA0, "Shift izq.", "Modificadores"),
                WinKey(0xA1, "Shift der.", "Modificadores"),
                WinKey(0xA2, "Ctrl izq.", "Modificadores"),
                WinKey(0xA3, "Ctrl der.", "Modificadores"),
                WinKey(0xA4, "Alt izq.", "Modificadores"),
                WinKey(0x5B, "Windows", "Modificadores"),
                WinKey(0x26, "↑", "Flechas"),
                WinKey(0x28, "↓", "Flechas"),
                WinKey(0x25, "←", "Flechas"),
                WinKey(0x27, "→", "Flechas"),
                WinKey(0x2D, "Insert", "Navegación"),
                WinKey(0x2E, "Supr", "Navegación"),
                WinKey(0x24, "Inicio", "Navegación"),
                WinKey(0x23, "Fin", "Navegación"),
                WinKey(0x21, "RePág", "Navegación"),
                WinKey(0x22, "AvPág", "Navegación"),
                WinKey(0xC0, "`/Ñ", "Símbolos"),
                WinKey(0xBD, "-", "Símbolos"),
                WinKey(0xBB, "=", "Símbolos"),
                WinKey(0xDB, "[", "Símbolos"),
                WinKey(0xDD, "]", "Símbolos"),
                WinKey(0xBA, ";", "Símbolos"),
                WinKey(0xDE, "'", "Símbolos"),
                WinKey(0xBC, ",", "Símbolos"),
                WinKey(0xBE, ".", "Símbolos"),
                WinKey(0xBF, "/", "Símbolos"),
                WinKey(0xDC, "\\", "Símbolos"),
            ),
        )
        for (n in 0..9) add(WinKey(0x60 + n, "Num $n", "Teclado numérico"))
        addAll(
            listOf(
                WinKey(0xB3, "Play/Pausa", "Multimedia"),
                WinKey(0xAF, "Vol +", "Multimedia"),
                WinKey(0xAE, "Vol −", "Multimedia"),
                WinKey(0xAD, "Silencio", "Multimedia"),
            ),
        )
    }

    private val byVk = all.associateBy { it.vk }

    fun label(vk: Int): String = byVk[vk]?.label ?: "VK $vk"

    val groups: List<String> get() = all.map { it.group }.distinct()
}
