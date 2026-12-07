package com.ilmoa.app.departure

import com.ilmoa.app.wallpaper.*
import org.junit.Assert.*
import org.junit.Test

/** Reads the same JSON files as Vitest (src/lib/departureFixtures). departure-hand.json = hand-checked values. */
class DeparturePolicyTest {
    private fun load(name: String): Obj {
        val stream = requireNotNull(javaClass.classLoader?.getResourceAsStream(name)) { "missing $name" }
        return stream.bufferedReader(Charsets.UTF_8).use { Json.parse(it.readText()).obj() }
    }
    @Test fun deviceStatusShowsNotificationsAndExactAlarm() {
        assertEquals(mapOf("notifications" to true, "exactAlarm" to true), DeparturePolicy.deviceStatus(true, 30, false))
        assertEquals(mapOf("notifications" to false, "exactAlarm" to false), DeparturePolicy.deviceStatus(false, 31, false))
        assertEquals(true, DeparturePolicy.deviceStatus(true, 34, true)["exactAlarm"])
    }
    private val hand = load("departure-hand.json")
    private val tz = "Asia/Seoul"
    private fun item(plan: Obj, ref: Any?): Obj = if (ref is Number) plan.list("items")[ref.toInt()].obj() else ref.obj()
    private fun records(c: Obj) = c.list("records").map { it.obj() }
    private fun compare(expected: Any?, actual: Any?, path: String) {
        when (expected) {
            is Number -> { assertTrue("$path must be numeric ($actual)", actual is Number); assertEquals(path, expected.toDouble(), (actual as Number).toDouble(), 0.000001) }
            is Map<*, *> -> { assertTrue("$path must be object", actual is Map<*, *>); val a = actual.obj(); val e = expected.obj(); assertEquals("$path keys", e.keys, a.keys); e.forEach { (k, v) -> compare(v, a[k], "$path.$k") } }
            is List<*> -> { assertTrue("$path must be array", actual is List<*>); val a = actual as List<*>; assertEquals("$path length", expected.size, a.size); expected.forEachIndexed { i, v -> compare(v, a[i], "$path[$i]") } }
            else -> assertEquals(path, expected, actual)
        }
    }

    @Test fun handDecisions() {
        val plans = hand["plans"].obj(); val histories = hand["histories"].obj()
        val decisions = hand.list("decisions").map { it.obj() }
        assertEquals(18, decisions.size)
        for (c in decisions) {
            val plan = plans[c.s("plan")].obj()
            val got = DeparturePolicy.decision(item(plan, c["item"]), plan, histories[c.s("history")].obj(), records(c), Time.iso(c.s("now")), c.b("permission"), c.s("tz"))
            assertEquals(c.s("name"), c.s("expected"), got)
        }
    }

    @Test fun handReschedules() {
        val plans = hand["plans"].obj(); val histories = hand["histories"].obj()
        for (c in hand.list("reschedules").map { it.obj() }) {
            val got = DeparturePolicy.reschedule(plans[c.s("plan")].obj(), histories[c.s("history")].obj(), records(c), Time.iso(c.s("now")), c.s("tz"))
            assertEquals(c.s("name"), c.list("expected"), got.map { it.s("kind") })
        }
    }

    @Test fun handWidgetReads() {
        val models = hand["models"].obj(); val snapshot = hand["snapshot"].obj()
        fun compiled(version: String) = o("schema" to "ilmoa.widget", "version" to 1.0, "snapshotVersion" to version, "tz" to tz,
            "frames" to hand.list("compiledFrames").map { val f = it.obj(); o("at" to f["at"], "model" to models[f.s("model")]) })
        for (c in hand.list("widgetReads").map { it.obj() }) {
            val comp = if (c.containsKey("compiled") && c["compiled"] == null) emptyMap() else compiled(c.s("compiledVersion", snapshot.s("generatedAt")))
            val snap = if (c.containsKey("snapshot") && c["snapshot"] == null) null else snapshot
            val got = DeparturePolicy.widget(comp, snap, records(c), c.n("now").toLong(), c.s("tz", tz))
            compare(models[c.s("expected")], got, c.s("name"))
        }
    }

    @Test fun handWidgetTextLiterals() {
        // Literal strings typed here (not read from any fixture) for the PRD 5.4 state table.
        val models = hand["models"].obj()
        assertEquals("출발 시각에서 1분 지났어요 · 지금 출발하면 14:41 도착", models["over"].obj().s("message"))
        assertEquals("이동 중 · 15:00 시작", models["moving"].obj().s("message"))
        assertEquals("설정 필요 — 눌러서 일정모아 열기", models["missing"].obj().s("message"))
        assertEquals("앱을 열어 주세요", models["expired"].obj().s("message"))
        val moving = DeparturePolicy.widget(o("schema" to "ilmoa.widget", "version" to 1.0, "snapshotVersion" to "2027-03-04T00:00:00.000Z", "tz" to tz,
            "frames" to listOf(o("at" to 1804136760000.0, "model" to models["over"]))), hand["snapshot"], listOf(o("eventId" to "e1", "date" to "2027-03-04",
            "occurrenceId" to "e1@2027-03-04", "departedAt" to "2027-03-04T05:06:10Z")), 1804136820000L, tz)
        assertEquals("moving", moving.s("stage"))
        assertEquals("이동 중 · 15:00 시작", moving.s("message"))
        assertNull(moving["countdownAt"])
        assertFalse(moving.list("actions").map { it.obj() }.first { it.s("id") == "depart" }.b("enabled", true))
    }

    @Test fun widgetViewCountdownOnlyBeforeLeave() {
        val ahead = hand["models"].obj()["ahead"].obj()
        val before = DeparturePolicy.widgetView(ahead, 1804134600000L) // 13:30 KST, L=14:05
        assertEquals("15:00 자료구조", before.s("header"))
        assertEquals("14:05 출발 · 직접 입력", before.s("footer"))
        assertTrue(before.b("countdownVisible"))
        assertEquals(35 * 60000L, before["countdownBaseOffset"])
        val atLeave = DeparturePolicy.widgetView(ahead, 1804136700000L)
        assertFalse(atLeave.b("countdownVisible"))
        assertEquals(0L, atLeave["countdownBaseOffset"])
        val fallback = DeparturePolicy.widgetView(o("message" to "앱을 열어 주세요"), 0L)
        assertEquals("", fallback.s("header")); assertEquals("앱을 열어 주세요", fallback.s("message")); assertFalse(fallback.b("countdownVisible"))
    }

    @Test fun noticeTextFollowsRedactedTitle() {
        for (c in hand.list("notices").map { it.obj() }) {
            val lines = DeparturePolicy.noticeLines(c.list("items").map { it.obj() })
            assertEquals(c.list("lines"), lines)
            assertEquals(c.s("title"), DeparturePolicy.noticeTitle(lines))
        }
        assertEquals(listOf("지금 나가요"), DeparturePolicy.noticeLines(listOf(o("kind" to "go"))))
    }

    @Test fun dueGroupsSameMinuteOnly() {
        val plan = hand["plans"].obj()["p1"].obj()
        // 14:05:00 alarm, receiver runs 14:05:20 → e1 go + m1 go (same minute), not over (14:10)
        assertEquals(listOf("go", "go"), DeparturePolicy.due(plan, "2027-03-04T05:05:00.000Z", Time.iso("2027-03-04T05:05:20Z")).map { it.s("kind") })
        // receiver woke early: nothing is due yet
        assertEquals(emptyList<Obj>(), DeparturePolicy.due(plan, "2027-03-04T05:05:00.000Z", Time.iso("2027-03-04T05:04:59Z")))
    }

    @Test fun reserveCountsAndKeepsHistory() {
        val plan = hand["plans"].obj()["p1"].obj(); val empty = hand["histories"].obj()["empty"].obj()
        val go = item(plan, 1.0); val over = item(plan, 2.0)
        val once = DeparturePolicy.reserve(go, empty, Time.iso("2027-03-04T05:05:00Z"))
        val h1 = once["occurrences"].obj()["e1@2027-03-04"].obj()
        assertEquals(1.0, h1.n("sentCount"), 0.0); assertEquals(listOf("go"), h1.list("sentKinds")); assertEquals("unknown", h1.s("deliveryState"))
        assertEquals(listOf("2027-03-04T05:05:00.000Z"), h1.list("sentAt"))
        val twice = DeparturePolicy.reserve(over, once, Time.iso("2027-03-04T05:10:00Z"))
        assertEquals(2.0, twice["occurrences"].obj()["e1@2027-03-04"].obj().n("sentCount"), 0.0)
        assertEquals("budget", DeparturePolicy.decision(over, plan, twice, emptyList(), Time.iso("2027-03-04T05:10:00Z"), true, tz))
        assertEquals("duplicate", DeparturePolicy.decision(go, plan, once, emptyList(), Time.iso("2027-03-04T05:05:30Z"), true, tz))
    }

    @Test fun brokenInputsFailClosed() {
        val plan = hand["plans"].obj()["p1"].obj(); val empty = hand["histories"].obj()["empty"].obj()
        assertEquals("invalid-plan", DeparturePolicy.decision(item(plan, 1.0), emptyMap(), empty, emptyList(), Time.iso("2027-03-04T05:05:00Z"), true, tz))
        assertEquals("invalid-plan", DeparturePolicy.decision(item(plan, 1.0) + ("startAt" to "bad"), plan, empty, emptyList(), Time.iso("2027-03-04T05:05:00Z"), true, tz))
        assertEquals(emptyList<Obj>(), DeparturePolicy.reschedule(emptyMap(), empty, emptyList(), 0L, tz))
        assertEquals("broken", DeparturePolicy.widget(emptyMap(), "{broken", emptyList(), 0L, tz).s("status"))
    }

    @Test fun generatedFixtureParity() {
        val f = load("departure-parity.json")
        val plans = f["plans"].obj(); val histories = f["histories"].obj(); val widgets = f["widgets"].obj()
        val decisions = f.list("decisions").map { it.obj() }
        assertTrue(decisions.size > 100)
        decisions.forEachIndexed { i, c ->
            val plan = plans[c.s("plan")].obj()
            assertEquals("decision[$i] ${c.s("now")}", c.s("expected"), DeparturePolicy.decision(item(plan, c["item"]), plan, histories[c.s("history")].obj(), records(c), Time.iso(c.s("now")), c.b("permission"), c.s("tz")))
        }
        f.list("reschedules").map { it.obj() }.forEachIndexed { i, c ->
            assertEquals("reschedule[$i]", c.list("expectedKeys"), DeparturePolicy.reschedule(plans[c.s("plan")].obj(), histories[c.s("history")].obj(), records(c), Time.iso(c.s("now")), c.s("tz")).map { it.s("key") })
        }
        f.list("widgetReads").map { it.obj() }.forEachIndexed { i, c ->
            val w = widgets[c.s("widget")].obj()
            compare(c["expected"], DeparturePolicy.widget(w["compiled"].obj(), w["snapshot"], records(c), c.n("now").toLong(), c.s("tz")), "widgetRead[$i]")
        }
    }
}
