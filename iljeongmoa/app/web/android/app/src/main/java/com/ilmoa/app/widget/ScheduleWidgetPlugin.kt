package com.ilmoa.app.widget

import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.Plugin
import com.getcapacitor.annotation.CapacitorPlugin
import com.ilmoa.app.MainActivity

/** 스냅샷 쓰기 직후 일정 위젯을 다시 그리도록 요청하고, 위젯 행을 눌러 들어온 날짜를 웹에 전한다(12.6, S-29). */
@CapacitorPlugin(name = "ScheduleWidget")
class ScheduleWidgetPlugin : Plugin() {
    @PluginMethod
    fun refresh(call: PluginCall) {
        try {
            ScheduleWidget.update(context)
            call.resolve()
        } catch (e: Exception) {
            call.reject("일정 위젯을 갱신하지 못했어요", e)
        }
    }

    /** 시작 인텐트의 `ilmoa://day/<yyyy-MM-dd>` 날짜를 한 번만 돌려준다. 복원된 처음 인텐트는 무시한다. */
    @PluginMethod
    fun openDate(call: PluginCall) {
        try {
            val intent = activity.intent
            val restored = (activity as? MainActivity)?.isRestoredInitialIntent(intent) == true
            val date = if (restored) null else dateOf(intent)
            intent?.data = null
            call.resolve(JSObject().put("date", date ?: org.json.JSONObject.NULL))
        } catch (e: Exception) {
            call.reject("위젯 날짜를 읽지 못했어요", e)
        }
    }

    /** 이미 떠 있는 앱(singleTask)으로 들어온 새 인텐트의 날짜를 웹에 알린다. */
    override fun handleOnNewIntent(intent: Intent?) {
        super.handleOnNewIntent(intent)
        val date = dateOf(intent) ?: return
        intent?.data = null
        notifyListeners("dateOpened", JSObject().put("date", date))
    }

    private fun dateOf(intent: Intent?): String? {
        val uri = intent?.data ?: return null
        return ScheduleWidgetModel.dayFromUri(uri.scheme, uri.host, uri.path)
    }
}
