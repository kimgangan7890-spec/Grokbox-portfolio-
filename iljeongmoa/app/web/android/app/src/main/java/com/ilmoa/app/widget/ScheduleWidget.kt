package com.ilmoa.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import com.ilmoa.app.MainActivity
import com.ilmoa.app.R
import com.ilmoa.app.wallpaper.list
import com.ilmoa.app.wallpaper.obj
import com.ilmoa.app.wallpaper.s
import java.io.File
import java.util.TimeZone

/**
 * PRD_v3 6.10 WIDGET-1·12.6·S-29: 일정 위젯. snapshot/snapshot.json 만 읽기 전용으로 읽어 다음 일정 1~3개를 그린다.
 * 위젯 전용 파일·정확 알람·WorkManager 없음. 갱신은 OS 주기(30분)·앱 열 때·스냅샷 쓰기 직후 요청.
 * TODO(실기기 확인): 홈 화면 표시, 다크 모드, 큰 글자에서 3행 잘림, 쓰기 직후 1분 안 반영.
 */
class ScheduleWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        try { render(context, manager, ids) } catch (_: Exception) {
            try { manager.updateAppWidget(ids, fallback(context)) } catch (_: Exception) { /* drawing error never crashes */ }
        }
    }

    companion object {
        private const val MAX_BYTES = 2 * 1024 * 1024
        private val ROW_IDS = intArrayOf(R.id.schedule_row_1, R.id.schedule_row_2, R.id.schedule_row_3)
        private val TIME_IDS = intArrayOf(R.id.schedule_time_1, R.id.schedule_time_2, R.id.schedule_time_3)
        private val TITLE_IDS = intArrayOf(R.id.schedule_title_1, R.id.schedule_title_2, R.id.schedule_title_3)

        /** 없으면 null, 읽을 수 없거나 너무 크면 깨진 글(모델이 "앱을 열어 주세요"로 처리). 읽기 전용. */
        private fun readSnapshot(context: Context): String? {
            val root = context.filesDir.canonicalFile
            val file = File(root, "snapshot/snapshot.json")
            val canonical = file.canonicalFile
            if (!canonical.path.startsWith(root.path + File.separator) || file.absolutePath != canonical.path) return "{"
            if (!file.exists()) return null
            if (!file.isFile || file.length() > MAX_BYTES) return "{"
            return try { file.readText(Charsets.UTF_8) } catch (_: Exception) { "{" }
        }

        private fun open(context: Context, code: Int, date: String?): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            if (date != null) intent.data = Uri.parse("ilmoa://day/$date")
            return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        private fun fallback(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.schedule_widget)
            for (id in ROW_IDS) views.setViewVisibility(id, View.GONE)
            views.setViewVisibility(R.id.schedule_message, View.VISIBLE)
            views.setTextViewText(R.id.schedule_message, ScheduleWidgetModel.OPEN_APP_MESSAGE)
            views.setOnClickPendingIntent(R.id.schedule_root, open(context, 0, null))
            return views
        }

        private fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            val model = ScheduleWidgetModel.build(readSnapshot(context), System.currentTimeMillis(), TimeZone.getDefault().id)
            val rows = model.list("rows").map { it.obj() }
            val views = RemoteViews(context.packageName, R.layout.schedule_widget)
            for (i in ROW_IDS.indices) {
                val row = rows.getOrNull(i)
                if (row == null) { views.setViewVisibility(ROW_IDS[i], View.GONE); continue }
                views.setViewVisibility(ROW_IDS[i], View.VISIBLE)
                views.setTextViewText(TIME_IDS[i], row.s("day") + " " + row.s("time"))
                views.setTextViewText(TITLE_IDS[i], row.s("title"))
                views.setOnClickPendingIntent(ROW_IDS[i], open(context, i + 1, row.s("date")))
            }
            val message = model["message"] as? String
            views.setViewVisibility(R.id.schedule_message, if (rows.isEmpty() && message != null) View.VISIBLE else View.GONE)
            if (message != null) views.setTextViewText(R.id.schedule_message, message)
            views.setOnClickPendingIntent(R.id.schedule_root, open(context, 0, model["openDate"] as? String))
            manager.updateAppWidget(ids, views)
        }

        /** 홈 화면에 놓인 일정 위젯이 없으면 아무것도 하지 않는다. */
        fun update(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, ScheduleWidget::class.java))
            if (ids.isEmpty()) return
            try { render(context, manager, ids) } catch (_: Exception) { manager.updateAppWidget(ids, fallback(context)) }
        }
    }
}
