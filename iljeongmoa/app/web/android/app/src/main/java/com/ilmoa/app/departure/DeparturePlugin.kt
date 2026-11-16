package com.ilmoa.app.departure

import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import com.ilmoa.app.wallpaper.*
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray

@CapacitorPlugin(name = "Departure")
class DeparturePlugin : Plugin() {
    private fun run(call: PluginCall, work: () -> JSObject) {
        synchronized(DepartureFiles.lock) {
            try { call.resolve(work()) } catch (e: Exception) { call.reject("출발 알림을 걸지 못했어요", e) }
        }
    }
    @PluginMethod fun suspend(call: PluginCall) = run(call) {
        DepartureRuntime.suspend(context); JSObject()
    }
    @PluginMethod fun refresh(call: PluginCall) = run(call) {
        DepartureRuntime.refresh(context, resume = true); JSObject()
    }
    @PluginMethod fun records(call: PluginCall) = run(call) {
        JSObject().put("records", JSONArray(DepartureFiles(context).records()))
    }
    @PluginMethod fun record(call: PluginCall) = run(call) {
        val files = DepartureFiles(context)
        val planRows = files.obj("departure/alarmplan.json").list("occurrences").map { it.obj() }
        val records = (Json.parse(call.getArray("records")?.toString() ?: "[]") as? List<*>)?.map { raw ->
            val r = raw.obj()
            val row = planRows.find { it.s("eventId") == r.s("eventId") && it.s("date") == r.s("date") }
            if (row == null) r else r + ("occurrenceId" to row.s("occurrenceId"))
        } ?: emptyList()
        files.mergeRecords(records)
        NotificationManagerCompat.from(context).cancel(DepartureRuntime.NOTICE)
        DepartureRuntime.refresh(context)
        JSObject()
    }
    /** Display only: no permission request and no settings navigation (TODO(DQ-49)). */
    @PluginMethod fun status(call: PluginCall) = run(call) {
        val manager = context.getSystemService(android.app.AlarmManager::class.java)
        val s = DeparturePolicy.deviceStatus(NotificationManagerCompat.from(context).areNotificationsEnabled(), android.os.Build.VERSION.SDK_INT,
            android.os.Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms())
        JSObject().put("notifications", s["notifications"]).put("exactAlarm", s["exactAlarm"])
    }
    @PluginMethod fun openDate(call: PluginCall) = run(call) {
        val uri = activity.intent?.data
        val date = if (uri?.scheme == "ilmoa" && uri.host == "day") uri.lastPathSegment else null
        if (date != null) Time.date(date)
        activity.intent?.data = null
        JSObject().put("date", date ?: org.json.JSONObject.NULL)
    }
}
