package com.ilmoa.app.widget

import com.ilmoa.app.wallpaper.Obj
import com.ilmoa.app.wallpaper.SnapshotReader
import com.ilmoa.app.wallpaper.Time
import com.ilmoa.app.wallpaper.list
import com.ilmoa.app.wallpaper.o
import com.ilmoa.app.wallpaper.obj
import com.ilmoa.app.wallpaper.s
import org.junit.Assert.*
import org.junit.Test

class ScheduleWidgetModelTest {
    private val tz = "Asia/Seoul"
    private val now = Time.iso("2027-03-04T12:00:00+09:00")
    private fun snapshot(version: Int = 3, upcoming: List<Obj>, privacy: String = "title", extra: Obj = emptyMap(), generatedAt: String = "2027-03-04T00:00:00+09:00",
        validUntil: String = "2027-03-05T00:00:00+09:00", zone: String = tz, firstDate: String = "2027-03-04", secondDate: String = "2027-03-05"): Obj =
        o("schema" to "ilmoa.snapshot", "version" to version, "generatedAt" to generatedAt, "validUntil" to validUntil, "tz" to zone, "privacy" to privacy,
            "days" to listOf(o("date" to firstDate, "segments" to emptyList<Any?>()), o("date" to secondDate, "segments" to emptyList<Any?>())),
            "upcoming" to upcoming, "counts" to o("todoOpen" to 0)) + extra
    private fun row(id: String?, start: Int, title: String? = "일정 $id", date: String = "2027-03-04", allDay: Boolean = false, extra: Obj = emptyMap()): Obj =
        o("eventId" to id, "date" to date, "start" to start, "end" to start + 30, "allDay" to allDay) + (if (title == null) emptyMap() else o("title" to title)) + extra
    private fun rows(r: Obj) = r.list("rows").map { it.obj() }
    private fun keys(r: Obj) = rows(r).map { it.s("key") }

    @Test fun picksUpToThreeRowsInStartOrderAndLimitOne() {
        val s = snapshot(upcoming = listOf(row("d", 1000), row("a", 780), row("c", 900), row("b", 840)))
        assertEquals(listOf("a", "b", "c"), keys(ScheduleWidgetModel.build(s, now, tz)))
        assertEquals(listOf("a"), keys(ScheduleWidgetModel.build(s, now, tz, limit = 1)))
        val first = rows(ScheduleWidgetModel.build(s, now, tz))[0]
        assertEquals("13:00", first.s("time")); assertEquals("오늘", first.s("day"))
    }
    @Test fun pastAndAllDayAreDroppedAndTiesFollowRowKey() {
        val s = snapshot(upcoming = listOf(row("past", 600), row("allday", 0, allDay = true), row("z", 840), row("m", 840), row("a", 840)))
        assertEquals(listOf("a", "m", "z"), keys(ScheduleWidgetModel.build(s, now, tz)))
    }
    @Test fun firstRowMatchesWallpaperNext() {
        val s = snapshot(upcoming = listOf(row("x", 900), row(null, 840, extra = o("kind" to "meetup", "meetupId" to "m_1")), row("y", 840)))
        val r = ScheduleWidgetModel.build(s, now, tz)
        assertEquals(SnapshotReader.read(s, now, tz)["next"].obj()["nextEventId"], rows(r)[0].s("key"))
        assertEquals(rows(r)[0].s("date"), r["openDate"])
    }
    @Test fun roomMeetupNotAddedToMyCalendarIsARow() {
        val s = snapshot(upcoming = listOf(row(null, 840, title = "모임", extra = o("source" to "room", "kind" to "meetup", "meetupId" to "m_1"))))
        val r = rows(ScheduleWidgetModel.build(s, now, tz))
        assertEquals(1, r.size); assertEquals("meetup:m_1", r[0].s("key")); assertEquals(true, r[0]["meetup"]); assertEquals("모임", r[0].s("title"))
    }
    @Test fun sameMeetupLinkedToEventAppearsOnce() {
        val s = snapshot(upcoming = listOf(row("e1", 840, extra = o("kind" to "meetup", "meetupId" to "m_1")), row("e2", 900)))
        val k = keys(ScheduleWidgetModel.build(s, now, tz))
        assertEquals(listOf("e1", "e2"), k); assertEquals(k.size, k.toSet().size)
        assertEquals(true, rows(ScheduleWidgetModel.build(s, now, tz))[0]["meetup"]); assertEquals(false, rows(ScheduleWidgetModel.build(s, now, tz))[1]["meetup"])
    }
    @Test fun colorPrivacyShowsOnlyGenericTitleAndLeaksNothing() {
        // 웹은 "색만"·숨김일 때 title·place를 스냅샷에 쓰지 않는다. 그래도 위젯은 원본 문구를 만들어 내지 않는다.
        val s = snapshot(privacy = "color", upcoming = listOf(row("a", 780, title = null), row(null, 840, title = null, extra = o("kind" to "meetup", "meetupId" to "m_1")), row("c", 900, title = null)))
        val r = ScheduleWidgetModel.build(s, now, tz)
        assertEquals(listOf("일정", "일정", "일정"), rows(r).map { it.s("title") })
        val text = r.toString(); assertFalse(text.contains("비밀 약속")); assertFalse(text.contains("비밀 장소"))
    }
    @Test fun placeIsNeverUsed() {
        val s = snapshot(upcoming = listOf(row("a", 780, title = "점심", extra = o("place" to "비밀 장소"))))
        val r = ScheduleWidgetModel.build(s, now, tz)
        assertFalse(r.toString().contains("비밀 장소")); assertEquals("점심", rows(r)[0].s("title"))
    }
    @Test fun shortPrivacyKeepsOneLetterTitle() {
        val s = snapshot(privacy = "short", upcoming = listOf(row("a", 780, title = "점"), row("b", 840, title = "회")))
        assertEquals(listOf("점", "회"), rows(ScheduleWidgetModel.build(s, now, tz)).map { it.s("title") })
    }
    @Test fun v2SnapshotIsReadAndHasNoDepartureKeys() {
        val dep = o("travelMin" to 30, "bufferMin" to 0, "prepMin" to 0, "leaveAt" to 750, "prepAt" to null, "travelQuality" to "manual")
        val s = snapshot(version = 2, upcoming = listOf(row("e1", 780, title = "약속", extra = dep)), extra = o("meeting" to null))
        val r = ScheduleWidgetModel.build(s, now, tz)
        assertEquals("normal", r.s("status")); assertEquals(listOf("e1"), keys(r))
        val text = r.toString()
        for (k in listOf("travelMin", "leaveAt", "prepAt", "meeting", "bufferMin")) assertFalse(k, text.contains(k))
        for (row in rows(r)) assertEquals(setOf("key", "date", "time", "day", "title", "meetup"), row.keys)
    }
    @Test fun failuresAskToOpenTheApp() {
        val ok = snapshot(upcoming = listOf(row("a", 780)))
        val nows = listOf(now, now, Time.iso("2027-03-05T00:00:01+09:00"), now, now)
        val tzs = listOf(tz, tz, tz, "America/New_York", tz)
        val inputs = listOf<Any?>(null, "{not json", ok, ok, ok + ("version" to 1))
        for (i in inputs.indices) {
            val r = ScheduleWidgetModel.build(inputs[i], nows[i], tzs[i])
            assertTrue("case $i", rows(r).isEmpty()); assertEquals("case $i", "앱을 열어 주세요", r.s("message")); assertNull(r["openDate"]); assertNotEquals("normal", r.s("status"))
        }
    }
    @Test fun newSnapshotTextGivesNewNextEvent() {
        val a = snapshot(upcoming = listOf(row("a", 780))); val b = snapshot(upcoming = listOf(row("b", 720 + 90)))
        assertEquals(listOf("a"), keys(ScheduleWidgetModel.build(a, now, tz))); assertEquals(listOf("b"), keys(ScheduleWidgetModel.build(b, now, tz)))
        val c = snapshot(upcoming = listOf(row("c", 750), row("a", 780)))
        assertEquals(listOf("c", "a"), keys(ScheduleWidgetModel.build(c, now, tz)))
    }
    @Test fun noUpcomingIsNormalWithEmptyMessage() {
        val r = ScheduleWidgetModel.build(snapshot(upcoming = emptyList()), now, tz)
        assertEquals("normal", r.s("status")); assertTrue(rows(r).isEmpty()); assertEquals("다가오는 일정 없음", r.s("message")); assertEquals("2027-03-04", r["openDate"])
    }
    @Test fun dayLabelsTodayTomorrowAndMonthDay() {
        val s = snapshot(upcoming = listOf(row("a", 780), row("b", 600, date = "2027-03-05"), row("c", 600, date = "2027-03-06")))
        assertEquals(listOf("오늘", "내일", "3/6"), rows(ScheduleWidgetModel.build(s, now, tz)).map { it.s("day") })
        assertEquals("12/10", ScheduleWidgetModel.dayLabel("2027-12-10", "2027-03-04"))
    }
    @Test fun dstZoneShowsWallClockTime() {
        val ny = "America/New_York"; val at = Time.iso("2027-03-14T09:00:00-04:00")
        val s = snapshot(zone = ny, generatedAt = "2027-03-14T00:00:00-05:00", validUntil = "2027-03-15T00:00:00-04:00", firstDate = "2027-03-14", secondDate = "2027-03-15",
            upcoming = listOf(row("a", 600, date = "2027-03-14"), row("b", 1170, date = "2027-03-14")))
        val r = rows(ScheduleWidgetModel.build(s, at, ny))
        assertEquals(listOf("10:00", "19:30"), r.map { it.s("time") }); assertEquals("오늘", r[0].s("day"))
    }

    @Test fun dayFromUriAcceptsOnlyWidgetDayLinks() {
        assertEquals("2026-12-06", ScheduleWidgetModel.dayFromUri("ilmoa", "day", "/2026-12-06"))
        assertNull(ScheduleWidgetModel.dayFromUri("https", "day", "/2026-12-06"))
        assertNull(ScheduleWidgetModel.dayFromUri("ilmoa", "join", "/2026-12-06"))
        assertNull(ScheduleWidgetModel.dayFromUri("ilmoa", "day", "/2026-13-40"))
        assertNull(ScheduleWidgetModel.dayFromUri("ilmoa", "day", "/../2026-12-06"))
        assertNull(ScheduleWidgetModel.dayFromUri("ilmoa", "day", "/x/2026-12-06"))
        assertNull(ScheduleWidgetModel.dayFromUri("ilmoa", "day", null))
        assertNull(ScheduleWidgetModel.dayFromUri(null, null, null))
    }
}
