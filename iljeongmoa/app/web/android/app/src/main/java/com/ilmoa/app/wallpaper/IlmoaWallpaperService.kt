package com.ilmoa.app.wallpaper

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.FileObserver
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.service.wallpaper.WallpaperService
import android.view.SurfaceHolder
import android.view.WindowInsets
import java.io.File
import java.util.TimeZone
import java.util.concurrent.Executors

class IlmoaWallpaperService : WallpaperService() {
    override fun onCreateEngine(): Engine = DrawingEngine()

    inner class DrawingEngine : Engine() {
        private val handler = Handler(Looper.getMainLooper())
        private val worker = Executors.newSingleThreadExecutor()
        private val gate = RenderLifecycle()
        private val failures = RenderFailures()
        private val painter = PlanCanvas()
        private val files = WallpaperFiles(filesDir)
        private var bundle: WallpaperBundle? = null
        private var generation = 0
        private var width = 1
        private var height = 1
        private var safeInset = 0
        private var observerKey: String? = null
        private val observers = mutableListOf<FileObserver>()
        // Debugger inspection only: no title/plan logging and no persisted diagnostic file.
        var drawCount: Long = 0
            private set
        private val minuteTick = Runnable { refresh() }
        // TODO(결정필요): R5 effect triggers are not defined; no blink frames in the provisional P0-A style.
        private val fileChanged = Runnable { refresh() }
        private val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                when (intent?.action) {
                    Intent.ACTION_SCREEN_OFF -> { gate.screenOn = false; stop() }
                    Intent.ACTION_SCREEN_ON -> { gate.screenOn = true; refresh() }
                    else -> refresh()
                }
            }
        }
        override fun onCreate(surfaceHolder: SurfaceHolder) {
            super.onCreate(surfaceHolder); setOffsetNotificationsEnabled(false)
            gate.screenOn = (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_TIME_CHANGED); addAction(Intent.ACTION_TIMEZONE_CHANGED); addAction(Intent.ACTION_DATE_CHANGED)
            }
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED) else registerReceiver(receiver, filter)
            watch(null)
        }
        private fun stop() { generation++; handler.removeCallbacks(minuteTick); handler.removeCallbacks(fileChanged) }
        override fun onVisibilityChanged(visible: Boolean) { gate.visible = visible; gate.screenOn = (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive; if (gate.canDraw) refresh() else stop() }
        override fun onSurfaceCreated(holder: SurfaceHolder) { super.onSurfaceCreated(holder); gate.surfaceReady = true }
        override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, w: Int, h: Int) {
            super.onSurfaceChanged(holder, format, w, h); width = w.coerceAtLeast(1); height = h.coerceAtLeast(1); gate.surfaceReady = true; painter.clear(); refresh()
        }
        override fun onSurfaceDestroyed(holder: SurfaceHolder) { gate.surfaceReady = false; stop(); painter.clear(); super.onSurfaceDestroyed(holder) }
        @Suppress("DEPRECATION")
        override fun onApplyWindowInsets(insets: WindowInsets) {
            super.onApplyWindowInsets(insets)
            val cutout = if (Build.VERSION.SDK_INT >= 28) insets.displayCutout else null
            safeInset = maxOf(insets.systemWindowInsetTop, insets.systemWindowInsetBottom, insets.systemWindowInsetLeft, insets.systemWindowInsetRight,
                cutout?.safeInsetTop ?: 0, cutout?.safeInsetBottom ?: 0, cutout?.safeInsetLeft ?: 0, cutout?.safeInsetRight ?: 0)
            painter.clear(); refresh()
        }
        // R8: offsets intentionally have no effect on coordinates or frame count.
        override fun onOffsetsChanged(xOffset: Float, yOffset: Float, xOffsetStep: Float, yOffsetStep: Float, xPixelOffset: Int, yPixelOffset: Int) = Unit
        private fun watch(id: String?) {
            val paths = listOf(filesDir, File(filesDir, "wallpaper"), File(filesDir, "snapshot"), File(filesDir, "designs")) +
                if (id != null) listOf(File(filesDir, "designs/$id"), File(filesDir, "designs/$id/assets")) else emptyList()
            val present = paths.filter { it.isDirectory }; val key = present.joinToString { it.absolutePath }
            if (key == observerKey) return
            observers.forEach { it.stopWatching() }; observers.clear(); observerKey = key
            for (path in present) {
                @Suppress("DEPRECATION")
                val observer = object : FileObserver(path.absolutePath, FileObserver.CLOSE_WRITE or FileObserver.MOVED_TO or FileObserver.CREATE or FileObserver.DELETE or FileObserver.MOVED_FROM) {
                    override fun onEvent(event: Int, path: String?) {
                        // Ignore incomplete atomic-write temp files. Observe final rename and directory creation.
                        if (path?.contains(".tmp") == true) return
                        handler.post {
                            if (gate.canDraw) { handler.removeCallbacks(fileChanged); handler.postDelayed(fileChanged, 40) }
                        }
                    }
                }; observers.add(observer); observer.startWatching()
            }
        }
        private fun refresh() {
            handler.removeCallbacks(minuteTick)
            if (!gate.canDraw) return
            val token = ++generation; val old = bundle; val w = width; val h = height
            val quarantined = old?.let { failures.blocked(it.designRevision) } ?: false
            if (old == null) drawFallback("일정모아에서 디자인을 골라 주세요")
            worker.execute {
                val loaded = try { files.load(w, h, old, quarantined) } catch (_: Exception) { null } catch (_: OutOfMemoryError) { null }
                handler.post {
                    if (token != generation || !gate.canDraw) { if (loaded !== old) loaded?.recycle(); return@post }
                    if (loaded != null) {
                        if (loaded !== old) { painter.clear(); bundle = loaded; old?.recycle() }
                        watch(loaded.designId)
                        drawBundle(loaded)
                    } else drawFallback("디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요")
                    // TODO(DQ-77): observed delay/support/battery limits require device approval.
                    gate.nextDelay(System.currentTimeMillis())?.let { handler.postDelayed(minuteTick, it) }
                }
            }
        }
        private fun input(design: Any?, snapshot: Any?, message: String? = null): Obj {
            val inset = maxOf(safeInset.toDouble(), 40 * minOf(width / 1000.0, height / 2000.0))
            val base = o("design" to design, "snapshot" to snapshot, "now" to System.currentTimeMillis(), "tz" to TimeZone.getDefault().id, "width" to width, "height" to height, "safeInset" to inset)
            return if (message == null) base else base + ("failureMessage" to message)
        }
        private fun drawBundle(loaded: WallpaperBundle) {
            if (!gate.canDraw) return
            if (failures.blocked(loaded.designRevision)) { drawFallback("디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요"); return }
            try {
                val plan = RenderPlan.create(input(loaded.design, loaded.snapshot, loaded.message), loaded.assetStates)
                if (draw(plan, loaded.assets, loaded.designRevision)) failures.succeeded(loaded.designRevision)
            } catch (_: Exception) { failures.failed(loaded.designRevision); drawFallback("디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요") }
            catch (_: OutOfMemoryError) { painter.clear(); failures.failed(loaded.designRevision); drawFallback("디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요") }
        }
        private fun drawFallback(message: String) {
            if (!gate.canDraw) return
            try { draw(RenderPlan.create(input(null, null, message)), emptyMap(), "fallback") }
            catch (_: Exception) { /* Surface may disappear during lock; retry only at next visible frame. */ }
            catch (_: OutOfMemoryError) { painter.clear() }
        }
        private fun draw(plan: Obj, assets: Map<String, android.graphics.Bitmap>, revision: String): Boolean {
            if (!gate.canDraw || !surfaceHolder.surface.isValid) return false
            val canvas = surfaceHolder.lockCanvas() ?: return false
            try {
                if (!gate.canDraw) return false
                painter.draw(canvas, plan, assets, revision); drawCount++
            } finally { surfaceHolder.unlockCanvasAndPost(canvas) }
            return true
        }
        override fun onDestroy() {
            gate.destroyed = true; stop(); observers.forEach { it.stopWatching() }; observers.clear()
            unregisterReceiver(receiver); worker.shutdownNow(); painter.clear(); bundle?.recycle(); bundle = null
            super.onDestroy()
        }
    }
}
