package com.ilmoa.app.wallpaper

/** Explicit gate shared with JVM tests; all paths, including asynchronous completion, consult it. */
internal class RenderLifecycle {
    var visible = false
    var screenOn = true
    var surfaceReady = false
    var destroyed = false
    val canDraw get() = visible && screenOn && surfaceReady && !destroyed
    fun nextDelay(now: Long): Long? = if (canDraw) 60000 - Math.floorMod(now, 60000L) else null
}
internal class RenderFailures {
    private var revision: String? = null
    private var consecutive = 0
    fun blocked(key: String): Boolean { if (revision != key) { revision = key; consecutive = 0 }; return consecutive >= 3 }
    fun failed(key: String) { blocked(key); consecutive++ }
    fun succeeded(key: String) { if (!blocked(key)) consecutive = 0 }
}
