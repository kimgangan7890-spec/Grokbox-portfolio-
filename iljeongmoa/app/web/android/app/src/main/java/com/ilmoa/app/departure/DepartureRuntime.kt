package com.ilmoa.app.departure

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.ilmoa.app.MainActivity
import com.ilmoa.app.R
import com.ilmoa.app.wallpaper.*
import java.util.TimeZone

internal object DepartureRuntime {
    const val CHANNEL = "departure-sound"
    const val NOTICE = 3101
    private fun pending(context: Context, at: String = "") = PendingIntent.getBroadcast(context, 3100,
        Intent(context, DepartureAlarmReceiver::class.java).setAction("com.ilmoa.app.DEPARTURE_TICK").putExtra("at", at),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun suspend(context: Context) {
        val files = DepartureFiles(context)
        check(files.prefs.edit().putBoolean("suspended", true).commit())
        context.getSystemService(AlarmManager::class.java).cancel(pending(context))
        NotificationManagerCompat.from(context).cancel(NOTICE)
    }
    fun refresh(context: Context, resume: Boolean = false, after: Long = System.currentTimeMillis()) {
        val files = DepartureFiles(context)
        if (resume) check(files.prefs.edit().putBoolean("suspended", false).commit())
        DepartureWidget.update(context)
        val manager = context.getSystemService(AlarmManager::class.java)
        manager.cancel(pending(context))
        if (files.prefs.getBoolean("suspended", false)) return
        try {
            val plan = files.obj("departure/alarmplan.json")
            val snapshot = files.obj("snapshot/snapshot.json")
            if (plan.s("snapshotVersion") != snapshot.s("generatedAt")) return
            val items = DeparturePolicy.reschedule(plan, files.history(), files.records(), after, TimeZone.getDefault().id)
            val at = items.minByOrNull { Time.iso(it.s("fireAt")) }?.s("fireAt") ?: return
            val intent = pending(context, at); val millis = Time.iso(at)
            // TODO(DQ-49, DQ-77): local proposal, no FCM/permission UI and no device timing guarantee.
            try {
                if (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, intent)
                else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, intent)
            } catch (_: SecurityException) { manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, intent) }
        } catch (_: Exception) { /* broken ledger/plan: no sounds; foreground retries */ }
    }
    private fun permitted(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
        val manager = context.getSystemService(NotificationManager::class.java)
        return NotificationManagerCompat.from(context).areNotificationsEnabled() && (Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)
    }
    private fun channel(context: Context) {
        if (Build.VERSION.SDK_INT >= 26) context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "출발 알림", NotificationManager.IMPORTANCE_HIGH))
    }
    fun open(context: Context, date: String?): PendingIntent = PendingIntent.getActivity(context, 0,
        Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse("ilmoa://day/${date ?: ""}"))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun deliver(context: Context, at: String) {
        val files = DepartureFiles(context); val now = System.currentTimeMillis(); channel(context)
        try {
            if (files.prefs.getBoolean("suspended", false)) return
            val plan = files.obj("departure/alarmplan.json")
            if (plan.s("snapshotVersion") != files.obj("snapshot/snapshot.json").s("generatedAt")) return
            val records = files.records(); var history = files.history()
            val allowed = mutableListOf<Obj>()
            // Same-minute events share one notification/sound. Always re-read latest calculation at delivery.
            for (item in DeparturePolicy.due(plan, at, now)) {
                // T reached: a "지금 나가요/5분 지났어요" card is stale. DEP-4 ongoing UI itself is not built.
                if (item.s("kind") == "ongoingEnd") NotificationManagerCompat.from(context).cancel(NOTICE)
                if (DeparturePolicy.decision(item, plan, history, records, now, permitted(context), TimeZone.getDefault().id) != "allow") continue
                history = DeparturePolicy.reserve(item, history, now); allowed.add(item)
            }
            if (allowed.isNotEmpty()) {
                files.write("departure/history.json", history) // uncertain OS result consumes budget before any side effect
                // Recheck T immediately before notify; a late receiver cannot produce a post-T sound.
                val final = allowed.filter { System.currentTimeMillis() < Time.iso(it.s("startAt")) && permitted(context) }
                if (final.isNotEmpty()) {
                    val lines = DeparturePolicy.noticeLines(final)
                    val notification = NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_departure)
                        .setContentTitle(DeparturePolicy.noticeTitle(lines))
                        .setContentText(lines.joinToString("\n")).setStyle(NotificationCompat.BigTextStyle().bigText(lines.joinToString("\n")))
                        .setContentIntent(open(context, final[0].s("date"))).setAutoCancel(true)
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_VIBRATE)
                    for (item in final.take(3)) {
                        val action = PendingIntent.getBroadcast(context, 0, Intent(context, DepartureActionReceiver::class.java)
                            .setData(Uri.parse("ilmoa://depart/${Uri.encode(item.s("occurrenceId"))}"))
                            .putExtra("occurrenceId", item.s("occurrenceId")), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                        notification.addAction(0, "출발했어요", action)
                    }
                    // Same ID replaces the existing notification, including go; no second notification card.
                    NotificationManagerCompat.from(context).notify(NOTICE, notification.build())
                    for (item in final) {
                        val id = item.s("occurrenceId")
                        history = history + ("occurrences" to (history["occurrences"].obj() + (id to (history["occurrences"].obj()[id].obj() + ("deliveryState" to "submitted")))))
                    }
                    files.write("departure/history.json", history) // submitted != proof of audible playback
                }
            }
        } catch (_: Exception) { /* keep unknown budget occupied; never retry a notification after uncertainty */ }
        finally { refresh(context, after = System.currentTimeMillis() + 1) }
    }
}

class DepartureAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { synchronized(DepartureFiles.lock) { DepartureRuntime.deliver(context, intent.getStringExtra("at") ?: return) } }
}
class DepartureRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { synchronized(DepartureFiles.lock) {
        // Timezone changes invalidate snapshot and sounds; foreground JS recalculates the seven-day plan.
        NotificationManagerCompat.from(context).cancel(DepartureRuntime.NOTICE)
        DepartureRuntime.refresh(context)
    } }
}
class DepartureActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { synchronized(DepartureFiles.lock) {
        try {
            val files = DepartureFiles(context); val id = intent.getStringExtra("occurrenceId") ?: return
            val row = files.obj("departure/alarmplan.json").list("occurrences").map { it.obj() }.find { it.s("occurrenceId") == id } ?: return
            files.mergeRecords(listOf(o("eventId" to row.s("eventId"), "date" to row.s("date"), "occurrenceId" to id, "departedAt" to DeparturePolicy.iso(System.currentTimeMillis()))))
            NotificationManagerCompat.from(context).cancel(DepartureRuntime.NOTICE)
            DepartureRuntime.refresh(context)
        } catch (_: Exception) { DepartureRuntime.suspend(context) }
    } }
}
