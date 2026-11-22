package com.ilmoa.app.widget

import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.Plugin
import com.getcapacitor.annotation.CapacitorPlugin

/** 스냅샷 쓰기 직후 일정 위젯을 다시 그리도록 요청한다(12.6). 위젯은 snapshot/snapshot.json만 읽는다. */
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
}
