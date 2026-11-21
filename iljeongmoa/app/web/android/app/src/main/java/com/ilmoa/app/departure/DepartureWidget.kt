package com.ilmoa.app.departure

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import com.ilmoa.app.MainActivity
import com.ilmoa.app.R

/**
 * P0-0 L-3 (PRD_v3 12.6·18.1·18.3): 출발 위젯 지원 종료 화면.
 * 홈 화면에 이미 놓인 위젯이 깨지지 않도록 같은 리시버 이름을 한 버전 동안 유지하고, 출발 계산·파일 읽기 없이
 * 안내만 그린다. 누르면 앱이 열린다(12.7). 다음 버전에서 삭제(L-4, 사용자 확인 후 별도 커밋).
 * TODO(P0-8): 일정 위젯(WIDGET-1)이 생기면 "눌러서 일정 위젯 추가" 안내로 바꾼다(12.6). 지금은 앱 열기만.
 * TODO(실기기 확인): 위젯 선택 목록에서 이 위젯을 숨기는 방법(launcher별 동작)은 확인하지 않았다.
 */
class DepartureWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        try { render(context, manager, ids) } catch (_: Exception) { /* drawing error never crashes */ }
    }
    companion object {
        const val RETIRED_HEADER = "일정모아"
        const val RETIRED_MESSAGE = "이 위젯은 더 이상 지원하지 않아요"
        const val RETIRED_FOOTER = "눌러서 앱 열기"
        private fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            val views = RemoteViews(context.packageName, R.layout.departure_widget)
            views.setTextViewText(R.id.departure_header, RETIRED_HEADER)
            views.setTextViewText(R.id.departure_message, RETIRED_MESSAGE)
            views.setTextViewText(R.id.departure_footer, RETIRED_FOOTER)
            views.setViewVisibility(R.id.departure_countdown, View.GONE)
            views.setChronometer(R.id.departure_countdown, 0L, null, false)
            val open = PendingIntent.getActivity(context, 0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            views.setOnClickPendingIntent(R.id.departure_root, open)
            manager.updateAppWidget(ids, views)
        }
        /** 홈 화면에 놓인 출발 위젯을 지원 종료 화면으로 갱신한다(18.1 순서 5). */
        internal fun update(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            render(context, manager, manager.getAppWidgetIds(ComponentName(context, DepartureWidget::class.java)))
        }
    }
}
