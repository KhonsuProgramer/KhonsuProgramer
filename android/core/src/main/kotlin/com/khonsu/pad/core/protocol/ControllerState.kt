package com.khonsu.pad.core.protocol

/** Bits de botones en convención XInput (idénticos al protocolo). */
enum class PadButton(val bit: Int, val label: String, val webIndex: Int) {
    A(0x1000, "A", 0),
    B(0x2000, "B", 1),
    X(0x4000, "X", 2),
    Y(0x8000, "Y", 3),
    LB(0x0100, "LB", 4),
    RB(0x0200, "RB", 5),
    BACK(0x0020, "View", 8),
    START(0x0010, "Menu", 9),
    L3(0x0040, "L3", 10),
    R3(0x0080, "R3", 11),
    DPAD_UP(0x0001, "↑", 12),
    DPAD_DOWN(0x0002, "↓", 13),
    DPAD_LEFT(0x0004, "←", 14),
    DPAD_RIGHT(0x0008, "→", 15),
    GUIDE(0x0400, "Xbox", 16),
}

object MouseBits {
    const val LEFT = 0x01
    const val RIGHT = 0x02
    const val MIDDLE = 0x04
    const val X1 = 0x08
    const val X2 = 0x10
}

/**
 * Estado completo del control. Inmutable: se crea uno nuevo en cada fotograma.
 * Sticks en convención XInput (arriba = positivo), rango -32768..32767.
 */
data class ControllerState(
    val timeMs: Long = 0,
    val buttons: Int = 0,
    val lx: Int = 0,
    val ly: Int = 0,
    val rx: Int = 0,
    val ry: Int = 0,
    val lt: Int = 0,
    val rt: Int = 0,
    val mouseButtons: Int = 0,
    val mouseX: Int = 0,
    val mouseY: Int = 0,
    val wheel: Int = 0,
    val flags: Int = 0,
    val keys: IntArray = IntArray(0),
) {
    val wantsGamepad get() = (flags and FLAG_GAMEPAD) != 0

    fun write(): ByteArray {
        val w = ByteWriter(48)
            .u32(timeMs).u16(buttons)
            .i16(lx).i16(ly).i16(rx).i16(ry)
            .u8(lt).u8(rt).u8(mouseButtons)
            .i32(mouseX).i32(mouseY).i32(wheel)
            .u8(flags)
        val n = minOf(keys.size, 255)
        w.u8(n)
        for (i in 0 until n) w.u8(keys[i])
        return w.toByteArray()
    }

    /** Igualdad ignorando el reloj: para decidir si hay que enviar un paquete nuevo. */
    fun sameInputAs(o: ControllerState): Boolean =
        buttons == o.buttons && lx == o.lx && ly == o.ly && rx == o.rx && ry == o.ry && lt == o.lt && rt == o.rt &&
            mouseButtons == o.mouseButtons && mouseX == o.mouseX && mouseY == o.mouseY && wheel == o.wheel &&
            flags == o.flags && keys.contentEquals(o.keys)

    override fun equals(other: Any?) = other is ControllerState && other.timeMs == timeMs && sameInputAs(other)
    override fun hashCode() = (buttons * 31 + lx) * 31 + mouseX

    companion object {
        const val FLAG_GAMEPAD = 0x01

        fun read(p: ByteArray): ControllerState = ByteReader(p).run {
            val s = ControllerState(
                timeMs = u32(), buttons = u16(),
                lx = i16(), ly = i16(), rx = i16(), ry = i16(),
                lt = u8(), rt = u8(), mouseButtons = u8(),
                mouseX = i32(), mouseY = i32(), wheel = i32(),
                flags = u8(),
            )
            val n = u8()
            s.copy(keys = IntArray(n) { u8() })
        }
    }
}
