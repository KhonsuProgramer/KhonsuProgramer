package com.khonsu.pad.core.hud

import com.khonsu.pad.core.profile.ControlSpec
import com.khonsu.pad.core.profile.ControlType
import kotlin.math.hypot

data class Vec2(val x: Float, val y: Float) {
    val length get() = hypot(x, y)
    operator fun plus(o: Vec2) = Vec2(x + o.x, y + o.y)
    companion object { val ZERO = Vec2(0f, 0f) }
}

/** Un dedo en pantalla, para dibujar marcadores y el centro de sticks flotantes. */
data class TouchMarker(val x: Float, val y: Float, val controlId: String?, val stickCenterX: Float, val stickCenterY: Float)

class TouchFrame(
    /** Botones pulsados (incluye toques rápidos y botones con enclavamiento). */
    val pressed: Set<String>,
    /** Sticks y crucetas: vector -1..1, arriba positivo. */
    val sticks: Map<String, Vec2>,
    /** Desplazamiento de apuntado en dp desde el último sondeo. Clave "" = apuntado libre. */
    val aim: Map<String, Vec2>,
    val markers: List<TouchMarker>,
)

/**
 * Motor multitáctil independiente de Android: asigna cada dedo a un control y calcula el estado.
 * Coordenadas en píxeles; la pantalla se configura con [setScreen].
 */
class TouchEngine(private val nanoClock: () -> Long = System::nanoTime) {
    companion object {
        const val FREE_AIM = ""
        const val MIN_PRESS_NS = 45_000_000L // un toque rápido dura al menos 45 ms para que el juego lo vea
        private const val ROUND_SLOP = 1.12f
        private const val SLIDE_OUT_SLOP = 1.25f
        private const val FLOATING_AREA = 1.5f
    }

    private class Touch(
        var controlId: String?,
        var x: Float,
        var y: Float,
        var cx: Float,
        var cy: Float,
        val downNs: Long,
    )

    private val lock = Any()
    private var controls: List<ControlSpec> = emptyList()
    private var width = 1f
    private var height = 1f
    private var density = 1f
    private var freeAim = false

    private val touches = LinkedHashMap<Long, Touch>()
    private val latched = HashSet<String>()
    private val tapped = HashMap<String, Long>() // id → instante hasta el que se mantiene pulsado
    private val aimAcc = HashMap<String, FloatArray>()

    fun setScreen(widthPx: Float, heightPx: Float, densityDpi: Float) = synchronized(lock) {
        width = widthPx.coerceAtLeast(1f); height = heightPx.coerceAtLeast(1f); density = densityDpi.coerceAtLeast(0.5f)
    }

    fun setLayout(list: List<ControlSpec>, freeAimOnEmpty: Boolean) = synchronized(lock) {
        controls = list
        freeAim = freeAimOnEmpty
        touches.clear(); latched.clear(); tapped.clear(); aimAcc.clear()
    }

    private fun radius(c: ControlSpec) = c.size * height / 2f
    private fun cx(c: ControlSpec) = c.x * width
    private fun cy(c: ControlSpec) = c.y * height

    private fun hit(c: ControlSpec, x: Float, y: Float, slop: Float = ROUND_SLOP): Boolean = when {
        c.type == ControlType.AIM_PAD || c.type == ControlType.STICK && c.floating && c.zone -> {
            val hw = c.w * width / 2f
            val hh = c.h * height / 2f
            x in (cx(c) - hw)..(cx(c) + hw) && y in (cy(c) - hh)..(cy(c) + hh)
        }
        else -> {
            val area = if (c.type == ControlType.STICK && c.floating) FLOATING_AREA else slop
            hypot(x - cx(c), y - cy(c)) <= radius(c) * area
        }
    }

    /** El control de arriba del todo es el último de la lista. */
    private fun controlAt(x: Float, y: Float, filter: (ControlSpec) -> Boolean = { true }): ControlSpec? =
        controls.asReversed().firstOrNull { filter(it) && hit(it, x, y) }

    private fun byId(id: String?) = controls.firstOrNull { it.id == id }

    fun down(pointer: Long, x: Float, y: Float) = synchronized(lock) {
        val c = controlAt(x, y)
        val now = nanoClock()
        val t = when {
            c != null -> {
                val floatingStick = c.type == ControlType.STICK && c.floating
                Touch(c.id, x, y, if (floatingStick) x else cx(c), if (floatingStick) y else cy(c), now)
            }
            freeAim && x > width * 0.4f -> Touch(FREE_AIM, x, y, x, y, now)
            else -> Touch(null, x, y, x, y, now)
        }
        touches[pointer] = t
        if (c != null && c.type == ControlType.BUTTON) press(c, now)
    }

    private fun press(c: ControlSpec, now: Long) {
        if (c.toggle) {
            if (!latched.add(c.id)) latched.remove(c.id)
        }
        tapped[c.id] = now + MIN_PRESS_NS
    }

    fun move(pointer: Long, x: Float, y: Float) = synchronized(lock) {
        val t = touches[pointer] ?: return@synchronized
        val dx = x - t.x
        val dy = y - t.y
        t.x = x; t.y = y
        val c = byId(t.controlId)
        when {
            t.controlId == FREE_AIM -> addAim(FREE_AIM, dx, dy)
            c == null -> {}
            c.type == ControlType.AIM_PAD -> addAim(c.id, dx, dy)
            c.type == ControlType.BUTTON && c.dragToAim -> addAim(FREE_AIM, dx, dy)
            c.type == ControlType.BUTTON -> {
                // Deslizar el dedo de un botón a otro (como en un mando real).
                if (!hit(c, x, y, SLIDE_OUT_SLOP)) {
                    val other = controlAt(x, y) { it.type == ControlType.BUTTON && it.id != c.id }
                    if (other != null) {
                        t.controlId = other.id
                        press(other, nanoClock())
                    }
                }
            }
            c.type == ControlType.STICK && c.floating -> {
                // El centro sigue al dedo si se sale del radio: nunca "se pierde" el stick.
                val r = radius(c)
                val dist = hypot(x - t.cx, y - t.cy)
                if (dist > r) {
                    val k = (dist - r) / dist
                    t.cx += (x - t.cx) * k
                    t.cy += (y - t.cy) * k
                }
            }
            else -> {}
        }
    }

    private fun addAim(id: String, dxPx: Float, dyPx: Float) {
        val a = aimAcc.getOrPut(id) { FloatArray(2) }
        a[0] += dxPx / density
        a[1] += dyPx / density
    }

    fun up(pointer: Long) = synchronized(lock) { touches.remove(pointer); Unit }

    fun cancelAll() = synchronized(lock) { touches.clear(); tapped.clear(); latched.clear(); aimAcc.clear() }

    fun poll(): TouchFrame = synchronized(lock) {
        val now = nanoClock()
        val pressed = HashSet<String>(latched)
        val sticks = HashMap<String, Vec2>()
        val markers = ArrayList<TouchMarker>(touches.size)
        for (t in touches.values) {
            markers += TouchMarker(t.x, t.y, t.controlId, t.cx, t.cy)
            val c = byId(t.controlId) ?: continue
            when (c.type) {
                ControlType.BUTTON -> if (!c.toggle) pressed += c.id
                ControlType.STICK, ControlType.DPAD -> {
                    val r = radius(c).coerceAtLeast(1f)
                    var vx = (t.x - t.cx) / r
                    var vy = (t.cy - t.y) / r
                    val len = hypot(vx, vy)
                    if (len > 1f) { vx /= len; vy /= len }
                    sticks[c.id] = Vec2(vx, vy)
                }
                ControlType.AIM_PAD -> {}
            }
        }
        val it = tapped.entries.iterator()
        while (it.hasNext()) {
            val e = it.next()
            if (e.value > now) {
                if (byId(e.key)?.toggle != true) pressed += e.key
            } else {
                it.remove()
            }
        }
        val aim = aimAcc.mapValues { (_, v) -> Vec2(v[0], v[1]) }
        aimAcc.clear()
        TouchFrame(pressed, sticks, aim, markers)
    }

    /** Para el editor: qué control hay bajo el dedo. */
    fun controlIdAt(x: Float, y: Float): String? = synchronized(lock) { controlAt(x, y)?.id }
}
