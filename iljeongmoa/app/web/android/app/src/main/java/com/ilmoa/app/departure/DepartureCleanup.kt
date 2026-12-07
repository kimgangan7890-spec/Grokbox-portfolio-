package com.ilmoa.app.departure

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import java.io.File

/**
 * P0-0 L-2 (PRD_v3 7.13 규칙 8·18.1·18.3): 알람 취소 실행 버전.
 * 업데이트 첫 실행 때 기존 출발 런타임이 예약한 알람·알림·채널·파일을 정리한다. 출발 코드를 먼저 지우면 이미
 * 예약된 알람이 남을 수 있으므로 "취소 실행 버전 → 코드 삭제 버전(L-4)" 두 단계로 나눈다. 이 파일도 L-4에서 함께 지운다.
 * 새 알람을 예약하는 경로는 이 버전에 없다(DeparturePlugin 등록·재예약 리시버·SCHEDULE_EXACT_ALARM 제거).
 */
internal object DepartureCleanup {
    private const val PREFS = "legacy-cleanup"
    private const val DONE = "departureCleanupV1"
    // DepartureRuntime.pending()과 같은 요청 코드·대상·action이어야 같은 PendingIntent로 찾아진다.
    private const val ALARM_REQUEST = 3100
    private const val ALARM_ACTION = "com.ilmoa.app.DEPARTURE_TICK"
    private const val NOTICE = 3101
    private const val CHANNEL = "departure-sound"
    /** departurePlan.js·departureWidget.js가 쓰던 경로(7.13 규칙 8). 디자인·스냅샷 파일은 건드리지 않는다. */
    val FILES = listOf("departure/alarmplan.json", "departure/history.json", "departure/records.json", "departure/widget.json")

    /** 매 실행 호출해도 된다. 정리가 끝나면 다시 하지 않고, 실패하면 다음 실행 때 다시 시도한다. */
    fun run(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // 홈 화면에 남은 출발 위젯은 항상 지원 종료 화면으로 갱신한다(18.1 순서 5).
        try { DepartureWidget.update(context) } catch (_: Exception) { }
        if (prefs.getBoolean(DONE, false)) return
        try {
            synchronized(DepartureFiles.lock) {
                cancelAlarm(context)
                NotificationManagerCompat.from(context).cancel(NOTICE)
                // TODO(PRD확인·18.1 순서 3): 출발 알림 채널 이름은 구현 기준 "departure-sound" 하나만 확인했다.
                if (Build.VERSION.SDK_INT >= 26) context.getSystemService(NotificationManager::class.java)?.deleteNotificationChannel(CHANNEL)
                for (path in FILES) { val f = File(context.filesDir, path); if (f.exists()) check(f.delete()) }
                File(context.filesDir, "departure").let { dir -> if (dir.isDirectory && dir.list().isNullOrEmpty()) dir.delete() }
                check(context.getSharedPreferences("departure-runtime", Context.MODE_PRIVATE).edit().clear().commit())
            }
            check(prefs.edit().putBoolean(DONE, true).commit())
        } catch (_: Exception) { /* 다음 실행 때 다시 시도 */ }
    }

    private fun cancelAlarm(context: Context) {
        val intent = Intent(context, DepartureAlarmReceiver::class.java).setAction(ALARM_ACTION)
        val pending = PendingIntent.getBroadcast(context, ALARM_REQUEST, intent, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        // FLAG_NO_CREATE: 예약된 것이 없으면 null(취소할 것 없음). 있으면 알람과 PendingIntent를 모두 취소한다.
        if (pending == null) return
        context.getSystemService(AlarmManager::class.java)?.cancel(pending)
        pending.cancel()
    }
}
