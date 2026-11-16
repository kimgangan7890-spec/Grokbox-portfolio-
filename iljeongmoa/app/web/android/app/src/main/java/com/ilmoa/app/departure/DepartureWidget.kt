package com.ilmoa.app.departure

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import com.ilmoa.app.R
import com.ilmoa.app.wallpaper.*
import java.util.TimeZone

class DepartureWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        synchronized(DepartureFiles.lock) { DepartureRuntime.refresh(context) }
    }
    companion object {
        internal fun update(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, DepartureWidget::class.java))
            if (ids.isEmpty()) return
            val now = System.currentTimeMillis()
            val model = try {
                val files = DepartureFiles(context)
                DeparturePolicy.widget(files.obj("departure/widget.json"), files.read("snapshot/snapshot.json"), files.records(), now, TimeZone.getDefault().id)
            } catch (_: Exception) { o("message" to "앱을 열어 주세요") } // drawing error never crashes
            val view = DeparturePolicy.widgetView(model, now)
            val views = RemoteViews(context.packageName, R.layout.departure_widget)
            views.setTextViewText(R.id.departure_header, view.s("header"))
            views.setTextViewText(R.id.departure_message, view.s("message"))
            views.setTextViewText(R.id.departure_footer, view.s("footer"))
            val running = view.b("countdownVisible")
            views.setViewVisibility(R.id.departure_countdown, if (running) View.VISIBLE else View.GONE)
            views.setChronometerCountDown(R.id.departure_countdown, true)
            views.setChronometer(R.id.departure_countdown, SystemClock.elapsedRealtime() + (view["countdownBaseOffset"] as Long), null, running)
            views.setOnClickPendingIntent(R.id.departure_root, DepartureRuntime.open(context, view["date"] as? String))
            manager.updateAppWidget(ids, views)
            // TODO(DQ-77): launcher countdown, ready/expiry delay and force-stop modes need approved device measurements.
        }
    }
}
