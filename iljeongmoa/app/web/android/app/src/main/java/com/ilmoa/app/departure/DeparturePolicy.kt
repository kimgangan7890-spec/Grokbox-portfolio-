package com.ilmoa.app.departure

import com.ilmoa.app.wallpaper.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Platform-free preflight. The same JSON fixtures exercise JS and this implementation. */
internal object DeparturePolicy {
    /** Display-only device state. Exact alarms need no grant below API 31. */
    fun deviceStatus(notificationsEnabled: Boolean, sdk: Int, canExact: Boolean): Map<String, Boolean> =
        mapOf("notifications" to notificationsEnabled, "exactAlarm" to (sdk < 31 || canExact))
    fun iso(now: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(now))
    fun sound(item: Obj) = item.s("kind") in listOf("go", "over")
    fun stopped(records: List<Obj>, id: String) = records.any { it.s("occurrenceId") == id && listOf("departedAt", "arrivedAt", "cancelledAt").any { key -> it.s(key).isNotEmpty() } }
    fun decision(item: Obj, plan: Obj, history: Obj, records: List<Obj>, now: Long, permission: Boolean, tz: String, generating: Boolean = false): String = try {
        when {
            !sound(item) -> "silent"
            plan.s("schema") != "ilmoa.alarmplan" || plan.n("version") != 1.0 || plan.s("tz") != tz || now < Time.iso(plan.s("generatedAt")) || now >= Time.iso(plan.s("validUntil")) -> "invalid-plan"
            else -> {
                val current = plan.list("items").map { it.obj() }.find { it.s("key") == item.s("key") }
                val row = plan.list("occurrences").map { it.obj() }.find { it.s("occurrenceId") == item.s("occurrenceId") && it.s("eventId") == item.s("eventId") }
                val h = history["occurrences"].obj()[item.s("occurrenceId")].obj()
                when {
                    current == null || row == null || row.n("calcVersion") != item.n("calcVersion") || current.s("fireAt") != item.s("fireAt") -> "obsolete"
                    !row.b("accepted") -> "unconfirmed"
                    now >= Time.iso(item.s("startAt")) || Time.iso(item.s("fireAt")) >= Time.iso(item.s("startAt")) -> "started"
                    !generating && now < Time.iso(item.s("fireAt")) -> "early"
                    stopped(records, item.s("occurrenceId")) -> "stopped"
                    !permission -> "permission"
                    history.s("schema") != "ilmoa.delivery" || history.n("version") != 1.0 || history["occurrences"] !is Map<*, *> -> "history-invalid"
                    h.isNotEmpty() && (h["sentCount"] !is Number || h.n("sentCount") < 0 || h.n("sentCount") % 1 != 0.0 || h["sentKinds"] !is List<*>) -> "history-invalid"
                    h.n("sentCount") >= 2 -> "budget"
                    item.s("kind") in h.list("sentKinds") -> "duplicate"
                    // TODO(DQ-75): hold sounds after recalculation until policy approval, retain all history.
                    h.n("sentCount") > 0 && h.n("calcVersion") != item.n("calcVersion") -> "recalculated"
                    else -> "allow"
                }
            }
        }
    } catch (_: Exception) { "invalid-plan" }
    fun reserve(item: Obj, history: Obj, now: Long): Obj {
        val id = item.s("occurrenceId"); val h = history["occurrences"].obj()[id].obj()
        return history + ("occurrences" to (history["occurrences"].obj() + (id to o("occurrenceId" to id, "calcVersion" to item["calcVersion"],
            "sentCount" to h.n("sentCount") + 1, "sentKinds" to h.list("sentKinds") + item.s("kind"),
            "sentAt" to h.list("sentAt") + iso(now), "deliveryState" to "unknown"))))
    }
    fun reschedule(plan: Obj, history: Obj, records: List<Obj>, now: Long, tz: String): List<Obj> = try {
        if (plan.s("tz") != tz || now < Time.iso(plan.s("generatedAt")) || now >= Time.iso(plan.s("validUntil"))) emptyList()
        else plan.list("items").map { it.obj() }.filter { Time.iso(it.s("fireAt")) >= now && (!sound(it) || decision(it, plan, history, records, now, true, tz, true) == "allow") }
    } catch (_: Exception) { emptyList() }
    private val ACTIVE = listOf("ahead", "ready", "go", "over", "soon", "moving")
    /** Items of the alarm minute that are already due (DEP-2 rule 9: same minute → one notification). */
    fun due(plan: Obj, at: String, now: Long): List<Obj> {
        val minute = Math.floorDiv(Time.iso(at), 60000L)
        return plan.list("items").map { it.obj() }.filter { val t = Time.iso(it.s("fireAt")); Math.floorDiv(t, 60000L) == minute && t <= now }
    }
    /** Notification text; title is already redacted by privacy (TODO(DQ-45): common proposal). No title = "색만". */
    fun noticeLines(items: List<Obj>): List<String> = items.map {
        (if (it.s("kind") == "go") "지금 나가요" else "출발 시각에서 5분 지났어요") + if (it.s("title").isNotEmpty()) " · ${it.s("title")}" else ""
    }
    fun noticeTitle(lines: List<String>) = if (lines.size == 1) lines[0] else "출발 알림 ${lines.size}개"
    /** RemoteViews values: the launcher counts seconds only while countdownAt is in the future. */
    fun widgetView(model: Obj, now: Long): Obj {
        val countdown = (model["countdownAt"] as? Number)?.toLong()
        val running = countdown != null && countdown > now
        return o("header" to model.s("header"), "message" to model.s("message"), "footer" to model.s("footer"),
            "countdownVisible" to running, "countdownBaseOffset" to if (running) countdown!! - now else 0L, "date" to model["date"])
    }
    private fun empty(status: String, message: String) = o("status" to status, "stage" to "none", "header" to "", "message" to message,
        "footer" to "", "countdownAt" to null, "date" to null, "occurrenceId" to null, "startLabel" to "", "actions" to emptyList<Any?>())
    fun widget(compiled: Obj, snapshot: Any?, records: List<Obj>, now: Long, tz: String): Obj {
        val checked = SnapshotReader.read(snapshot, now, tz)
        val status = checked.s("status")
        if (status != "normal") return empty(status, if (status == "missing") "설정 필요 — 눌러서 일정모아 열기" else "앱을 열어 주세요")
        val s = checked["snapshot"].obj()
        if (compiled.s("schema") != "ilmoa.widget" || compiled.n("version") != 1.0 || compiled.s("snapshotVersion") != s.s("generatedAt") || compiled.s("tz") != tz)
            return empty("broken", "앱을 열어 주세요")
        val model = compiled.list("frames").map { it.obj() }.lastOrNull { it.n("at") <= now }?.get("model")?.obj()
            ?: return empty("missing", "설정 필요 — 눌러서 일정모아 열기")
        val r = records.find { it.s("occurrenceId") == model.s("occurrenceId") }
        if (r != null && (r.s("arrivedAt").isNotEmpty() || r.s("cancelledAt").isNotEmpty())) return empty("normal", "출발할 일정 없음")
        if (r != null && r.s("departedAt").isNotEmpty() && Time.iso(r.s("departedAt")) <= now && model.s("stage") in ACTIVE)
            return model + o("stage" to "moving", "message" to "이동 중 · ${model.s("startLabel")} 시작", "countdownAt" to null,
                "actions" to model.list("actions").map { if (it.obj().s("id") == "depart") it.obj() + ("enabled" to false) else it })
        return model
    }
}
