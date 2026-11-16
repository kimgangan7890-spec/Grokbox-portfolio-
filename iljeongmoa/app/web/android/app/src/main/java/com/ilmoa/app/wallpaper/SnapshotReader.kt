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

internal object SnapshotReader {
    private fun integer(v: Any?, min: Double, max: Double = Double.MAX_VALUE) = v is Number && v.toDouble().isFinite() && v.toDouble() % 1 == 0.0 && v.toDouble() in min..max
    private fun nullableMinute(v: Any?) = v == null || integer(v, -1440.0, 1440.0)
    private fun textFields(m: Obj) = listOf("title", "source", "place").all { !m.containsKey(it) || m[it] is String }
    private fun valid(s: Obj): Boolean = try {
        require(s.s("schema") == "ilmoa.snapshot" && integer(s["version"], 2.0) && Time.iso(s.s("validUntil")) > Time.iso(s.s("generatedAt")))
        Time.zone(s.s("tz")); require(s.s("privacy") in listOf("title", "short", "color"))
        require(s["days"] is List<*> && s.list("days").size >= 2 && s["upcoming"] is List<*> && s["counts"] is Map<*, *> && integer(s["counts"].obj()["todoOpen"], 0.0) && s.containsKey("meeting") && (s["meeting"] == null || s["meeting"] is Map<*, *>))
        val dates = mutableSetOf<String>()
        for (raw in s.list("days")) { val d = raw.obj(); Time.date(d.s("date")); require(dates.add(d.s("date")) && d["segments"] is List<*>); var end = 0.0
            for (r in d.list("segments")) { val v = r.obj(); require(v.s("kind") in listOf("event", "travel", "prep", "free") && integer(v["from"], end, 1440.0) && integer(v["to"], 0.0, 1440.0) && v.n("to") > v.n("from") && (v.s("kind") == "free" || v["eventId"] is String) && textFields(v) && (!v.containsKey("tight") || v["tight"] is Boolean)); end = v.n("to") }
        }
        for (raw in s.list("upcoming")) { val r = raw.obj(); require(r["eventId"] is String); Time.date(r.s("date"))
            require(r["allDay"] is Boolean && integer(r["start"], 0.0, 1439.0) && integer(r["end"], 0.0, 1440.0) && r.n("end") > r.n("start"))
            require(r.containsKey("leaveAt") && r.containsKey("prepAt") && nullableMinute(r["leaveAt"]) && nullableMinute(r["prepAt"]))
            require(r.containsKey("travelMin") && (r["travelMin"] == null || integer(r["travelMin"], 0.0, 600.0)) && integer(r["bufferMin"], 0.0, 600.0) && integer(r["prepMin"], 0.0, 120.0))
            require(r.s("travelQuality") in listOf("manual", "route", "approx", "none") && textFields(r) && (!r.containsKey("tight") || r["tight"] is Boolean))
            require(if (r.s("travelQuality") == "none") r["travelMin"] == null && r["leaveAt"] == null else r["travelMin"] != null)
            require(!r.b("allDay") || r["leaveAt"] == null)
            require(if (r["leaveAt"] == null) r["prepAt"] == null && r.n("prepMin") == 0.0 else r["travelMin"] != null && r.n("leaveAt") == r.n("start") - r.n("travelMin") - r.n("bufferMin") && (if (r.n("prepMin") == 0.0) r["prepAt"] == null else r["prepAt"] != null && r.n("prepAt") == r.n("leaveAt") - r.n("prepMin")))
            Time.timestamp(r.s("date"), r.n("start"), s.s("tz"))
        }; true
    } catch (_: Exception) { false }
    private fun failure(status: String) = o("status" to status, "snapshot" to null, "next" to null, "departure" to null, "showSchedule" to false,
        "message" to if (status == "missing") "일정모아를 열어 일정을 불러와 주세요" else "앱을 열어 주세요")
    fun read(input: Any?, now: Long, tz: String): Obj {
        if (input == null) return failure("missing")
        val s = try { (if (input is String) Json.parse(input) else input).obj() } catch (_: Exception) { return failure("broken") }
        if (!valid(s)) return failure("broken")
        if (s.s("tz") != tz || now < Time.iso(s.s("generatedAt")) || now >= Time.iso(s.s("validUntil"))) return failure("expired")
        val local = Time.parts(now, tz)
        if (s.list("days").none { it.obj().s("date") == local.s("date") }) return failure("expired")
        val rows = s.list("upcoming").map { it.obj() }
        val future = rows.filter { !it.b("allDay") }.map { it + ("startAt" to Time.timestamp(it.s("date"), it.n("start"), tz)) }.filter { it.n("startAt") > now }
            .sortedWith(compareBy<Obj> { it.n("startAt") }.thenBy { it.s("eventId") })
        val row = future.firstOrNull()
        // TODO(DQ-79): same future/non-all-day/ID/ceil/full-turn proposal as depart.js.
        val next = if (row == null) o("nextEventId" to null, "nextStartAt" to null, "nextRemainingMin" to null, "simultaneousCount" to 0, "arcMinutes" to 0, "wholeDays" to 0, "message" to "표시할 다음 약속 없음") else {
            val rem = ceil((row.n("startAt") - now) / 60000)
            o("nextEventId" to row["eventId"], "nextStartAt" to row["startAt"], "nextRemainingMin" to rem, "simultaneousCount" to future.count { it.n("startAt") == row.n("startAt") }, "arcMinutes" to minOf(1440.0, rem), "wholeDays" to floor(rem / 1440), "message" to null)
        }
        val dep = future.filter { it["leaveAt"] != null }.sortedWith(compareBy<Obj> { Time.timestamp(it.s("date"), it.n("leaveAt"), tz) }.thenBy { it.s("eventId") }).firstOrNull()
        return o("status" to "normal", "snapshot" to s, "next" to next, "departure" to dep?.let { o("message" to departure(it, now, tz)) }, "showSchedule" to true)
    }
    private fun departure(r: Obj, now: Long, tz: String): String? {
        val start = Time.timestamp(r.s("date"), r.n("start"), tz); val leave = Time.timestamp(r.s("date"), r.n("leaveAt"), tz)
        val ready = Time.timestamp(r.s("date"), minOf(if (r["prepAt"] == null) r.n("leaveAt") else r.n("prepAt"), r.n("leaveAt") - 10), tz)
        val startLabel = Time.hhmm(r.n("start")); val leaveLabel = Time.hhmm(r.n("leaveAt"))
        // Existing departureStages.js candidates; no departures/notifications are generated here.
        return when {
            now >= start -> null
            now >= leave && now < leave + 60000 -> "지금 나가요 · $startLabel" + if (r.s("title").isNotEmpty()) " ${r.s("title")}" else ""
            now >= leave && now >= start - 600000 -> "${ceil((start - now) / 60000.0).toInt()}분 뒤 시작"
            now >= leave -> { val a = Time.parts(now + (r.n("travelMin") * 60000).toLong(), tz); val label = (if (a.s("date") == Time.parts(now, tz).s("date")) "" else "${a.s("date")} ") + Time.hhmm(a.n("minute"))
                "출발 시각에서 ${floor((now - leave) / 60000.0).toInt()}분 지났어요 · 지금 출발하면 $label 도착" }
            now >= ready -> "곧 나갈 준비 · $leaveLabel 출발"
            now >= leave - 3600000 -> "$leaveLabel 출발 · ${ceil((leave - now) / 60000.0).toInt()}분 남음"
            else -> null
        }
    }
}
