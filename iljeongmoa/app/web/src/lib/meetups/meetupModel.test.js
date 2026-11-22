import { describe, it, expect } from "vitest";
import {
  MEETUP_KEYS, NOTE_KEYS, MEETUP_RETENTION_DAYS, MEETUP_CONFLICT_MESSAGE, checkMeetupInput, buildMeetupCreate, buildMeetupEdit, buildMeetupCancel,
  buildNote, parseMeetup, parseMeetups, visibleTargetUids, visibleNotes, authorLabel, canEditMeetup, busyCountAt, sameTimeMeetup,
  meetupToLocalEvent, addLinkedEvent, meetupIdFor, reconcileLinkedEvents, acceptRemoteMeetup,
} from "./meetupModel.js";
import { projectShare } from "../share/projection.js";

// 테스트용 Timestamp 모양: ms를 그대로 들고 있는 값(실제는 backend.timestamp)
const ts = (ms) => ({ toMillis: () => ms, __ts: ms });
const SERVER = Object.freeze({ __server: true });
const MIN = 60000, DAY = 86400000;
const START = 29_000_000; // epoch 분
const input = (o = {}) => ({ title: "12월 모임", placeName: "합정 북카페", description: "책: 2장까지", startMin: START, endMin: START + 90, ...o });
const make = (o = {}) => buildMeetupCreate({ input: input(o.input), basis: { sharedCount: 2, memberCount: 3 }, targetUids: ["a", "b"], uid: "a", ts, serverTime: SERVER, ...o.args });

describe("약속 만들기 입력 검사(4.10·규칙과 같은 기준)", () => {
  it("제목 40자는 통과, 41자는 거절", () => {
    expect(checkMeetupInput(input({ title: "가".repeat(40) })).ok).toBe(true);
    const r = checkMeetupInput(input({ title: "가".repeat(41) }));
    expect(r).toMatchObject({ ok: false, field: "title" });
    expect(checkMeetupInput(input({ title: "  " })).ok).toBe(false);
  });
  it("길이 24시간은 통과, 24시간 1분은 거절, 시작 == 끝은 거절", () => {
    expect(checkMeetupInput(input({ endMin: START + 1440 })).ok).toBe(true);
    expect(checkMeetupInput(input({ endMin: START + 1441 }))).toMatchObject({ ok: false, field: "time" });
    expect(checkMeetupInput(input({ endMin: START }))).toMatchObject({ ok: false, field: "time" });
    expect(checkMeetupInput(input({ endMin: START - 1 })).ok).toBe(false);
  });
  it("장소 40자·설명 100자 경계", () => {
    expect(checkMeetupInput(input({ placeName: "a".repeat(40), description: "b".repeat(100) })).ok).toBe(true);
    expect(checkMeetupInput(input({ placeName: "a".repeat(41) })).field).toBe("placeName");
    expect(checkMeetupInput(input({ description: "b".repeat(101) })).field).toBe("description");
  });
});

describe("약속 문서 만들기(MEETUP-1 클라이언트 쪽)", () => {
  it("허용 키 안에서만 만들고 lat·lng·address·createdByName은 없다", () => {
    const { ok, doc } = make();
    expect(ok).toBe(true);
    expect(Object.keys(doc).every((k) => MEETUP_KEYS.includes(k))).toBe(true);
    for (const k of ["lat", "lng", "address", "createdByName"]) expect(k in doc).toBe(false);
    expect(doc).toMatchObject({ status: "confirmed", version: 1, createdBy: "a", updatedBy: "a", cancelledAt: null, createdAt: SERVER, updatedAt: SERVER });
    expect(doc.basis).toEqual({ sharedCount: 2, memberCount: 3 });
    expect(doc.targetUids).toEqual(["a", "b"]);
  });
  it("expiresAt은 endAt + 90일과 밀리초까지 같다", () => {
    const { doc } = make();
    expect(MEETUP_RETENTION_DAYS).toBe(90);
    expect(doc.expiresAt.toMillis()).toBe(doc.endAt.toMillis() + 90 * DAY);
    expect(doc.startAt.toMillis()).toBe(START * MIN);
  });
  it("빈 장소·설명은 키를 넣지 않고, 검사에 실패하면 문서가 없다", () => {
    const { doc } = make({ input: { placeName: "", description: "" } });
    expect("placeName" in doc).toBe(false);
    expect("description" in doc).toBe(false);
    expect(make({ input: { title: "" } }).ok).toBe(false);
  });
  it("같은 uid·requestId는 같은 약속 ID가 된다(재시도 멱등)", () => {
    expect(meetupIdFor("u1", "abc")).toBe(meetupIdFor("u1", "abc"));
    expect(meetupIdFor("u1", "abc")).not.toBe(meetupIdFor("u1", "abd"));
    expect(meetupIdFor("u/1", "a b")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("약속 변경·취소(MEETUP-3)", () => {
  const prev = parseMeetup({ ...make().doc, createdAt: ts(1), updatedAt: ts(1) }, "m1");
  it("변경은 version + 1, updatedBy·updatedAt. 시간이 안 바뀌면 expiresAt을 다시 쓰지 않는다", () => {
    const r = buildMeetupEdit(prev, { title: "새 이름" }, "b", { ts, serverTime: SERVER });
    expect(r.doc).toMatchObject({ title: "새 이름", version: 2, updatedBy: "b", updatedAt: SERVER });
    for (const k of ["startAt", "endAt", "expiresAt", "createdBy", "status"]) expect(k in r.doc).toBe(false);
  });
  it("시간이 바뀌면 expiresAt = 새 endAt + 90일", () => {
    const r = buildMeetupEdit(prev, { startMin: START + 30, endMin: START + 150 }, "a", { ts, serverTime: SERVER });
    expect(r.doc.endAt.toMillis()).toBe((START + 150) * MIN);
    expect(r.doc.expiresAt.toMillis()).toBe((START + 150) * MIN + 90 * DAY);
  });
  it("검사에 실패하면 문서가 없다(41자 제목)", () => {
    expect(buildMeetupEdit(prev, { title: "가".repeat(41) }, "a", { ts, serverTime: SERVER }).ok).toBe(false);
  });
  it("취소는 cancelled, cancelledAt 서버 시각, version + 1", () => {
    expect(buildMeetupCancel(prev, "a", { serverTime: SERVER })).toEqual({ status: "cancelled", cancelledAt: SERVER, version: 2, updatedAt: SERVER, updatedBy: "a" });
  });
  it("충돌 문구 상수", () => { expect(MEETUP_CONFLICT_MESSAGE).toBe("다른 사람이 먼저 바꿨어요"); });
});

describe("도착 메모(NOTE-1)", () => {
  const meetup = parseMeetup({ ...make().doc, createdAt: ts(1), updatedAt: ts(1) }, "m1");
  const note = (o = {}) => buildNote({ text: "18:10쯤 도착", etaText: "18:10", uid: "b", meetup, ts, serverTime: SERVER, ...o });
  it("키 5개 안에서만 만들고 위치·이동수단·이름 필드가 없다. expiresAt = endAt + 12시간", () => {
    const { doc } = note();
    expect(Object.keys(doc).every((k) => NOTE_KEYS.includes(k))).toBe(true);
    for (const k of ["lat", "lng", "location", "displayName", "travelMode"]) expect(k in doc).toBe(false);
    expect(doc.expiresAt.toMillis()).toBe(meetup.endAt + 12 * 3600000);
  });
  it("60자는 통과, 61자는 거절. etaText 25:00은 거절, 비어 있으면 키 없음", () => {
    expect(note({ text: "가".repeat(60) }).ok).toBe(true);
    expect(note({ text: "가".repeat(61) }).field).toBe("text");
    expect(note({ etaText: "25:00" }).field).toBe("etaText");
    expect("etaText" in note({ etaText: "" }).doc).toBe(false);
    expect(note({ text: " " }).ok).toBe(false);
  });
  it("취소된 약속에는 메모를 만들지 않는다", () => {
    expect(note({ meetup: { ...meetup, status: "cancelled" } }).ok).toBe(false);
  });
  it("만료된 메모는 숨기고 멤버 줄은 최신순(NOTE-2)", () => {
    const list = visibleNotes([
      { uid: "a", text: "일찍", updatedAt: ts(1000), expiresAt: ts(5000) },
      { uid: "b", text: "늦음", updatedAt: ts(2000), expiresAt: ts(9000) },
      { uid: "c", text: "만료", updatedAt: ts(3000), expiresAt: ts(4000) },
      { uid: "d", text: "", updatedAt: ts(3000), expiresAt: ts(9000) },
    ], 5000);
    expect(list.map((n) => n.uid)).toEqual(["b"]);
  });
});

describe("받는 쪽 해석", () => {
  it("모양이 다른 문서는 버린다", () => {
    const good = { ...make().doc, createdAt: ts(1), updatedAt: ts(1) };
    expect(parseMeetup(good, "m1")).toMatchObject({ meetupId: "m1", title: "12월 모임", status: "confirmed", version: 1, startAt: START * MIN });
    expect(parseMeetup({ ...good, status: "weird" }, "m1")).toBeNull();
    expect(parseMeetup({ ...good, title: "" }, "m1")).toBeNull();
    expect(parseMeetup({ ...good, endAt: good.startAt }, "m1")).toBeNull();
    expect(parseMeetup({ ...good, version: "1" }, "m1")).toBeNull();
    expect(parseMeetup(null, "m1")).toBeNull();
    expect(parseMeetups([{ ...good, meetupId: "m1" }, { meetupId: "x" }, { id: "m2", data: good }]).map((m) => m.meetupId)).toEqual(["m1", "m2"]);
  });
  it("멤버 목록에 없는 targetUids는 무시한다(MEETUP-1 규칙 2)", () => {
    expect(visibleTargetUids({ targetUids: ["a", "gone", "b"] }, [{ uid: "a" }, { uid: "b" }])).toEqual(["a", "b"]);
  });
  it("작성자 표시: 멤버·나간 멤버·탈퇴한 멤버", () => {
    const members = [{ uid: "a", displayName: "수연" }];
    expect(authorLabel("a", members)).toBe("수연");
    expect(authorLabel("x", members)).toBe("나간 멤버");
    expect(authorLabel("deleted", members)).toBe("탈퇴한 멤버");
  });
  it("변경 권한: 작성자·방장만, 활성 방·확정 상태에서만", () => {
    const m = { createdBy: "a", status: "confirmed" };
    const room = { status: "active", ownerUid: "o" };
    expect(canEditMeetup(m, "a", room)).toBe(true);
    expect(canEditMeetup(m, "o", room)).toBe(true);
    expect(canEditMeetup(m, "z", room)).toBe(false);
    expect(canEditMeetup(m, "a", { ...room, status: "closed" })).toBe(false);
    expect(canEditMeetup({ ...m, status: "cancelled" }, "a", room)).toBe(false);
    expect(canEditMeetup(m, "a", null)).toBe(false);
  });
});

describe("경고(5.13)", () => {
  const free = { cells: [
    { start: 100, end: 130, busyUids: ["a"] }, { start: 130, end: 160, busyUids: ["a", "b"] }, { start: 160, end: 190, busyUids: [] },
  ] };
  it("겹치는 칸의 바쁜 멤버를 합집합으로 센다", () => {
    expect(busyCountAt({ start: 100, end: 160 }, free)).toEqual({ count: 2, uids: ["a", "b"] });
    expect(busyCountAt({ start: 160, end: 190 }, free).count).toBe(0);
    expect(busyCountAt({ start: 130, end: 131 }, free).count).toBe(2);
    expect(busyCountAt({ start: 100, end: 160 }, null).count).toBe(0);
  });
  it("같은 시간 약속(취소·자기 자신 제외)", () => {
    const list = [
      { meetupId: "c", title: "취소됨", status: "cancelled", startAt: 100 * MIN, endAt: 200 * MIN },
      { meetupId: "m", title: "독서 모임", status: "confirmed", startAt: 120 * MIN, endAt: 180 * MIN },
    ];
    expect(sameTimeMeetup({ start: 150, end: 170 }, list)?.title).toBe("독서 모임");
    expect(sameTimeMeetup({ start: 150, end: 170 }, list, "m")).toBeNull();
    expect(sameTimeMeetup({ start: 180, end: 200 }, list)).toBeNull(); // 끝과 시작이 맞닿으면 겹침이 아니다
  });
});

describe("로컬 연결(MEETUP-2)", () => {
  const m = { meetupId: "m1", title: "독서 모임", placeName: "합정 북카페", description: "", status: "confirmed", version: 3,
    startAt: Date.parse("2026-12-06T05:00:00Z"), endAt: Date.parse("2026-12-06T06:30:00Z") };
  it("연결 일정 모양: source meetup, meetupLink, 기기 시간대 날짜·시각", () => {
    const ev = meetupToLocalEvent(m, { roomId: "r1", uid: "u1", now: 0, tz: "Asia/Seoul", id: "e1" });
    expect(ev).toMatchObject({ id: "e1", title: "독서 모임", date: "2026-12-06", start: "14:00", end: "15:30", location: "합정 북카페", source: "meetup" });
    expect(ev.meetupLink).toEqual({ roomId: "r1", meetupId: "m1", version: 3, uid: "u1", linkedAt: "1970-01-01T00:00:00.000Z", localEdited: false });
  });
  it("같은 약속을 두 번 추가해도 로컬 일정은 1개", () => {
    const a = addLinkedEvent([], m, { roomId: "r1", uid: "u1", tz: "Asia/Seoul" });
    expect(a.added).toBe(true);
    const b = addLinkedEvent(a.events, m, { roomId: "r1", uid: "u1", tz: "Asia/Seoul" });
    expect(b.added).toBe(false);
    expect(b.events).toHaveLength(1);
  });
  it("방 A 약속을 추가하면 방 B 바쁨 블록에 들어간다(투영 코드 변경 없음)", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const ev = meetupToLocalEvent(m, { roomId: "roomA", uid: "u1", tz });
    const p = projectShare({ events: [ev], roomId: "roomB", visibility: "busy", now });
    expect(p.blocks).toHaveLength(1);
    expect(p.titleItems).toEqual([]); // 바쁨만 공개이면 제목 없음
  });
});

describe("reconcileLinkedEvents·acceptRemoteMeetup(4.11, MEETUP-3 규칙 6)", () => {
  const TZ = "Asia/Seoul";
  const at = (h) => Date.parse(`2026-11-16T${String(h).padStart(2, "0")}:00:00+09:00`);
  const base = { meetupId: "m1", roomId: "r1", title: "독서모임", description: "", placeName: "카페", startAt: at(15), endAt: at(17), status: "confirmed", version: 1, cancelledAt: null };
  const event = (link = {}) => ({ ...meetupToLocalEvent(base, { roomId: "r1", uid: "me", now: 0, tz: TZ, id: "e1" }), ...{}, meetupLink: { roomId: "r1", meetupId: "m1", version: 1, uid: "me", linkedAt: "x", localEdited: false, ...link } });
  const opts = { tz: TZ, now: 0 };
  const v2 = { ...base, version: 2, title: "바뀐 모임", startAt: at(18), endAt: at(19), placeName: "도서관" };

  it("localEdited false: 새 값으로 갱신하고 version도 올린다", () => {
    const r = reconcileLinkedEvents([event()], [v2], opts);
    expect(r.changed).toBe(true);
    expect(r.events[0]).toMatchObject({ title: "바뀐 모임", start: "18:00", end: "19:00", location: "도서관" });
    expect(r.events[0].meetupLink).toMatchObject({ version: 2, localEdited: false });
    expect(r.notices).toEqual([{ kind: "updated", eventId: "e1", meetupId: "m1", title: "바뀐 모임" }]);
  });
  it("localEdited true: 덮어쓰지 않고 새 값을 보관, 같은 version은 다시 알리지 않는다", () => {
    const r = reconcileLinkedEvents([event({ localEdited: true })], [v2], opts);
    expect(r.events[0]).toMatchObject({ title: "독서모임", start: "15:00" });
    expect(r.events[0].meetupLink).toMatchObject({ version: 1, localEdited: true, remote: { version: 2, title: "바뀐 모임" } });
    expect(r.notices[0].kind).toBe("needs-confirm");
    const again = reconcileLinkedEvents(r.events, [v2], opts);
    expect(again.changed).toBe(false);
    expect(again.events).toBe(r.events);
    expect(again.notices).toEqual([]);
  });
  it("취소: 일정은 남고 cancelled 표시만 붙는다(편집한 일정도 같다)", () => {
    for (const link of [{}, { localEdited: true }]) {
      const r = reconcileLinkedEvents([event(link)], [{ ...v2, status: "cancelled", cancelledAt: 1 }], opts);
      expect(r.events).toHaveLength(1);
      expect(r.events[0].meetupLink.cancelled).toBe(true);
      expect(r.events[0].start).toBe("15:00");
    }
  });
  it("version이 같거나 낮으면 변화 없음, 다른 방의 같은 ID·연결 없는 일정은 건드리지 않는다", () => {
    const evs = [event(), { id: "plain", title: "개인", date: "2026-11-16", start: "10:00", end: "11:00" }];
    expect(reconcileLinkedEvents(evs, [base], opts).events).toBe(evs);
    expect(reconcileLinkedEvents(evs, [{ ...v2, roomId: "other" }], opts).changed).toBe(false);
    expect(reconcileLinkedEvents(evs, [], opts).changed).toBe(false);
  });
  it("내 일정도 바꾸기: 보관해 둔 새 값을 적용하고 localEdited를 푼다", () => {
    const held = reconcileLinkedEvents([event({ localEdited: true })], [v2], opts).events;
    const done = acceptRemoteMeetup(held, "e1", opts);
    expect(done[0]).toMatchObject({ title: "바뀐 모임", start: "18:00", end: "19:00" });
    expect(done[0].meetupLink).toMatchObject({ version: 2, localEdited: false });
    expect(done[0].meetupLink.remote).toBeUndefined();
    expect(acceptRemoteMeetup(done, "e1", opts)[0]).toBe(done[0]); // 보관값이 없으면 그대로
  });
});
