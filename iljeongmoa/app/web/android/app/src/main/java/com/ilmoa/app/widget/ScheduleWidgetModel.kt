package com.ilmoa.app.widget

import com.ilmoa.app.wallpaper.Obj
import com.ilmoa.app.wallpaper.SnapshotReader
import com.ilmoa.app.wallpaper.Time
import com.ilmoa.app.wallpaper.o
import com.ilmoa.app.wallpaper.obj
import com.ilmoa.app.wallpaper.s

/**
 * PRD_v3 6.10 WIDGET-1·12.6·S-29: 일정 위젯이 그릴 값을 snapshot.json 글 하나에서만 만든다.
 * Android API를 쓰지 않는 순수 함수라 단위 테스트로 확인한다. 위젯 전용 중간 파일·캐시는 없다.
 * - 시각은 시작 시각 절대값("14:00")이다. "n분 후" 같은 상대 시간은 없다.
 * - 가리기 "색만"·숨김이면 웹이 스냅샷에 제목을 쓰지 않으므로 빈 제목은 "일정"으로 보인다(WP-10과 같은 단계).
 *   TODO(DQ-45): 위젯·알림에 같은 단계를 쓸지는 미정 — 지금은 배경화면과 같은 단계.
 * - 장소(place)는 위젯에 쓰지 않는다. 출발 필드는 모델 출력에 없다.
 */
internal object ScheduleWidgetModel {
    const val MAX_ROWS = 3
    const val OPEN_APP_MESSAGE = "앱을 열어 주세요"
    const val EMPTY_MESSAGE = "다가오는 일정 없음"
    const val HIDDEN_TITLE = "일정"

    private fun failure(status: String): Obj = o("status" to status, "rows" to emptyList<Obj>(), "message" to OPEN_APP_MESSAGE, "openDate" to null)

    /** "오늘"·"내일"·그 밖은 M/d. today·date는 yyyy-MM-dd. */
    internal fun dayLabel(date: String, today: String): String {
        val diff = Math.round((Time.date(date) - Time.date(today)) / 86400000.0)
        if (diff == 0L) return "오늘"
        if (diff == 1L) return "내일"
        val p = date.split("-")
        return "${p[1].toInt()}/${p[2].toInt()}"
    }

    /** 위젯 행을 누를 때 오는 `ilmoa://day/<yyyy-MM-dd>`에서 날짜만 꺼낸다. 다른 스킴·호스트·잘못된 날짜·추가 경로는 null. */
    fun dayFromUri(scheme: String?, host: String?, path: String?): String? {
        if (scheme != "ilmoa" || host != "day" || path == null) return null
        val date = path.removePrefix("/")
        return try { Time.date(date); date } catch (_: Exception) { null }
    }

    fun build(input: Any?, now: Long, tz: String, limit: Int = MAX_ROWS): Obj = try {
        val r = SnapshotReader.read(input, now, tz)
        val status = r.s("status")
        if (status != "normal") failure(status) else {
            val snapshot = r["snapshot"].obj()
            val today = Time.parts(now, tz).s("date")
            val rows = SnapshotReader.futureRows(snapshot, now, tz).take(limit.coerceIn(1, MAX_ROWS)).map { row ->
                val title = row.s("title")
                o("key" to row.s("key"), "date" to row.s("date"), "time" to Time.hhmm((row["start"] as Number).toDouble()),
                    "day" to dayLabel(row.s("date"), today), "title" to title.ifEmpty { HIDDEN_TITLE },
                    "meetup" to (row.s("kind") == "meetup" || row["meetupId"] is String))
            }
            o("status" to "normal", "rows" to rows, "message" to if (rows.isEmpty()) EMPTY_MESSAGE else null,
                "openDate" to (rows.firstOrNull()?.s("date") ?: today))
        }
    } catch (_: Exception) { failure("broken") }
}
