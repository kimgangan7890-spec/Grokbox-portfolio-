package com.ilmoa.app.wallpaper

import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.ceil
import kotlin.math.floor

internal object Time {
    private fun formatter(pattern: String, tz: String) = SimpleDateFormat(pattern, Locale.US).apply { timeZone = TimeZone.getTimeZone(tz); isLenient = false }
    fun zone(tz: String) { require(tz == "UTC" || tz in TimeZone.getAvailableIDs()) }
    fun iso(s: String): Long {
        require(Regex(".*T.*(Z|[+-][0-9]{2}:[0-9]{2})$").matches(s))
        for (p in listOf("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX")) {
            val pos = ParsePosition(0); val date = formatter(p, "UTC").parse(s, pos)
            if (date != null && pos.index == s.length) return date.time
        }; error("DATE")
    }
    fun date(s: String): Long { require(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(s)); val p = ParsePosition(0); val d = formatter("yyyy-MM-dd", "UTC").parse(s, p); require(d != null && p.index == s.length); return d.time }
    fun parts(now: Long, tz: String): Obj { zone(tz); val c = Calendar.getInstance(TimeZone.getTimeZone(tz), Locale.US); c.timeInMillis = now
        return o("date" to formatter("yyyy-MM-dd", tz).format(Date(now)), "minute" to c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)) }
    // Same wall-time matching as depart.minuteTimestamp: earliest fold, reject nonexistent DST time.
    fun timestamp(date: String, minute: Double, tz: String): Long {
        val target = Time.date(date) + (minute * 60000).toLong(); zone(tz)
        val offsets = listOf(-86400000L, 0L, 86400000L).map { delta -> val t = target + delta; val p = parts(t, tz); Time.date(p.s("date")) + (p.n("minute") * 60000).toLong() - t }.toSet()
        return offsets.map { target - it }.filter { t -> val p = parts(t, tz); Time.date(p.s("date")) + (p.n("minute") * 60000).toLong() == target }.minOrNull() ?: error("WALL_TIME")
    }
    fun hhmm(min: Double): String { val m = ((min.toInt() % 1440) + 1440) % 1440; return "%02d:%02d".format(Locale.US, m / 60, m % 60) }
}

/**
 * SNAP-3 (PRD_v3 12.5): src/lib/snapshot.js isSnapshot/readSnapshot과 같은 규칙.
 * - v2·v3 둘 다 읽는다(전환 기간). 미래 버전은 알려진 필수 필드가 유효하면 읽는다.
 * - 출발 필드(travelMin·leaveAt 등)·travel/prep 구간은 오류가 아니라 무시한다(규칙 2·3).
 * - 출발 메시지(departure) 계산 경로는 없다(규칙 4).
 * - 내 일정에 추가하지 않은 방 약속은 eventId가 null이고 meetupId로 구별한다(12.3).
 */
internal object SnapshotReader {
    const val MIN_READ_VERSION = 2.0
    private fun integer(v: Any?, min: Double, max: Double = Double.MAX_VALUE) = v is Number && v.toDouble().isFinite() && v.toDouble() % 1 == 0.0 && v.toDouble() in min..max
    private fun textFields(m: Obj) = listOf("title", "source", "place").all { !m.containsKey(it) || m[it] is String }
    private fun optionalBool(m: Obj, k: String) = !m.containsKey(k) || m[k] is Boolean
    private fun optionalString(m: Obj, k: String) = !m.containsKey(k) || m[k] is String
    /** snapshot.js rowKey: upcoming 행의 비교 키. */
    fun rowKey(r: Obj): String = r["eventId"] as? String ?: "meetup:${r["meetupId"]}"
    private fun valid(s: Obj): Boolean = try {
        require(s.s("schema") == "ilmoa.snapshot" && integer(s["version"], MIN_READ_VERSION) && Time.iso(s.s("validUntil")) > Time.iso(s.s("generatedAt")))
        Time.zone(s.s("tz")); require(s.s("privacy") in listOf("title", "short", "color"))
        require(s["days"] is List<*> && s.list("days").size >= 2 && s["upcoming"] is List<*> && s["counts"] is Map<*, *> && integer(s["counts"].obj()["todoOpen"], 0.0) && (s["meeting"] == null || s["meeting"] is Map<*, *>))
        val dates = mutableSetOf<String>()
        for (raw in s.list("days")) { require(raw is Map<*, *>); val d = raw.obj(); Time.date(d.s("date")); require(dates.add(d.s("date")) && d["segments"] is List<*>); var end = 0.0
            for (r in d.list("segments")) { require(r is Map<*, *>); val v = r.obj()
                require(v.s("kind") in listOf("event", "travel", "prep", "free") && integer(v["from"], end, 1440.0) && integer(v["to"], 0.0, 1440.0) && v.n("to") > v.n("from")
                    && (v.s("kind") != "event" || v["eventId"] is String || v["meetup"] == true) && textFields(v) && optionalBool(v, "meetup")); end = v.n("to") }
        }
        for (raw in s.list("upcoming")) { require(raw is Map<*, *>); val r = raw.obj()
            require(r["eventId"] is String || (r.containsKey("eventId") && r["eventId"] == null && r["meetupId"] is String))
            require(!r.containsKey("kind") || (r["kind"] is String && r.s("kind") in listOf("event", "meetup"))); require(optionalString(r, "meetupId"))
            Time.date(r.s("date"))
            require(r["allDay"] is Boolean && integer(r["start"], 0.0, 1439.0) && integer(r["end"], 0.0, 1440.0) && r.n("end") > r.n("start") && textFields(r))
            Time.timestamp(r.s("date"), r.n("start"), s.s("tz"))
        }; true
    } catch (_: Exception) { false }
    /** snapshot.js v3Segments: v2 travel/prep 구간은 그리지 않고 빈 시간(free)으로 합친다. */
    fun v3Segments(segments: List<Obj>): List<Obj> {
        val out = mutableListOf<Obj>()
        for (s in segments) {
            val prev = out.lastOrNull()
            if (s.s("kind") != "event") {
                if (prev != null && prev.s("kind") == "free" && prev.n("to") == s.n("from")) out[out.lastIndex] = prev + ("to" to s["to"])
                else out.add(o("kind" to "free", "from" to s["from"], "to" to s["to"]))
            } else out.add(s - "tight")
        }
        return out
    }
    private fun failure(status: String) = o("status" to status, "snapshot" to null, "next" to null, "showSchedule" to false,
        "message" to if (status == "missing") "일정모아를 열어 일정을 불러와 주세요" else "앱을 열어 주세요")
    /** 지금 이후·종일 아님 행을 startAt→rowKey 순으로(행에 key·startAt 추가). 배경화면과 일정 위젯이 같은 "다음 일정" 규칙을 쓴다. */
    fun futureRows(snapshot: Obj, now: Long, tz: String): List<Obj> =
        snapshot.list("upcoming").map { it.obj() }.filter { !it.b("allDay") }
            .map { it + o("key" to rowKey(it), "startAt" to Time.timestamp(it.s("date"), it.n("start"), tz)) }.filter { it.n("startAt") > now }
            .sortedWith(compareBy<Obj> { it.n("startAt") }.thenBy { it.s("key") })
    fun read(input: Any?, now: Long, tz: String): Obj {
        if (input == null) return failure("missing")
        val raw = try { (if (input is String) Json.parse(input) else input).obj() } catch (_: Exception) { return failure("broken") }
        if (!valid(raw)) return failure("broken")
        if (raw.s("tz") != tz || now < Time.iso(raw.s("generatedAt")) || now >= Time.iso(raw.s("validUntil"))) return failure("expired")
        val s = raw + ("days" to raw.list("days").map { d -> d.obj() + ("segments" to v3Segments(d.obj().list("segments").map { it.obj() })) })
        val local = Time.parts(now, tz)
        if (s.list("days").none { it.obj().s("date") == local.s("date") }) return failure("expired")
        val future = futureRows(s, now, tz)
        val row = future.firstOrNull()
        // TODO(DQ-79): same future/non-all-day/ID/ceil/full-turn proposal as dayTime.js selectNextAppointment.
        val next = if (row == null) o("nextEventId" to null, "nextStartAt" to null, "nextRemainingMin" to null, "simultaneousCount" to 0, "arcMinutes" to 0, "wholeDays" to 0, "message" to "표시할 다음 약속 없음") else {
            val rem = ceil((row.n("startAt") - now) / 60000)
            o("nextEventId" to row["key"], "nextStartAt" to row["startAt"], "nextRemainingMin" to rem, "simultaneousCount" to future.count { it.n("startAt") == row.n("startAt") }, "arcMinutes" to minOf(1440.0, rem), "wholeDays" to floor(rem / 1440), "message" to null)
        }
        return o("status" to "normal", "snapshot" to s, "next" to next, "showSchedule" to true)
    }
}
