import { describe, it, expect } from "vitest";
import {
  hhmm, mins, span, normTime, normDate, normMin, fmtDur, splitList, occursOn, dayList,
  clashSet, freeTime, assignLanes, hourRange, weekKeys, SRC, INPUT_SOURCES, inputSource,
} from "./time.js";
import * as time from "./time.js";
// P0-0(17.3): 출발 함수는 time.js에서 빠져 레거시 depart.js(L-4 삭제 대상)로 옮겼다. 그 전까지 회귀 확인에 쓴다(18.4).
import { chained, departMin, upcomingDepartures, bufferOf } from "./depart.js";

describe("v3 time.js 정리 (17.3·REMOVE-4)", () => {
  it("출발 함수(departMin·upcomingDepartures·chained·bufferOf)는 time.js에 없다", () => {
    for (const name of ["departMin", "upcomingDepartures", "chained", "bufferOf", "DEFAULT_BUFFER"]) expect(time[name]).toBeUndefined();
  });
  it("SRC.meetup이 있고 기존 eta 라벨은 표시용으로 남는다", () => {
    expect(SRC.meetup).toBe("약속");
    expect(SRC.eta).toBe("에타");
  });
  it("새 입력 출처 목록에 eta가 없고 eta 입력은 other로 바뀐다", () => {
    expect(INPUT_SOURCES).not.toContain("eta");
    expect(inputSource("eta")).toBe("other");
    expect(inputSource("manual")).toBe("manual");
  });
});

const ev = (o) => ({ id: Math.random().toString(36), title: "x", source: "manual", ...o });
const NOW = new Date(2026, 10, 5, 10, 0); // 2026-11-05(목) 10:00
const KEY = "2026-11-05";

describe("기본 변환", () => {
  it("hhmm 은 분을 HH:MM 으로, 음수·24시간 초과는 하루 안으로 감는다", () => {
    expect(hhmm(485)).toBe("08:05");
    expect(hhmm(-30)).toBe("23:30");
    expect(hhmm(1440 + 5)).toBe("00:05");
  });
  it("normTime/normDate/normMin 검증", () => {
    expect(normTime("9:05")).toBe("09:05");
    expect(normTime("24:00")).toBeNull();
    expect(normTime("")).toBeNull();
    expect(normDate("2026-11-05")).toBe("2026-11-05");
    expect(normDate("26-1-1")).toBeNull();
    expect(normMin("40")).toBe(40);
    expect(normMin("")).toBeNull();
    expect(normMin(601)).toBeNull();
  });
  it("fmtDur, splitList", () => {
    expect(fmtDur(0)).toBe("0분");
    expect(fmtDur(90)).toBe("1시간 30분");
    expect(fmtDur(120)).toBe("2시간");
    expect(splitList("노트북, 발표자료，\n충전기")).toEqual(["노트북", "발표자료", "충전기"]);
  });
  it("bufferOf 는 기본 20", () => {
    expect(bufferOf({})).toBe(20);
    expect(bufferOf({ buffer: 35 })).toBe(35);
    expect(bufferOf({ buffer: "" })).toBe(20);
  });
});

describe("span", () => {
  it("끝이 없으면 60분", () => expect(span(ev({ start: "09:00" }))).toEqual([540, 600]));
  it("끝이 시작 이하면 60분", () => expect(span(ev({ start: "09:00", end: "08:00" }))).toEqual([540, 600]));
  it("자정을 넘기지 않는다", () => expect(span(ev({ start: "23:30" }))).toEqual([1410, 1440]));
  it("종일은 null", () => expect(span(ev({}))).toBeNull());
});

describe("반복 일정 펼치기", () => {
  const r = ev({ recur: { dow: 4, from: "2026-11-01", until: "2026-11-30", skip: ["2026-11-12"] }, start: "09:00" });
  it("요일·기간·skip 을 따른다", () => {
    expect(occursOn(r, "2026-11-05")).toBe(true);
    expect(occursOn(r, "2026-11-12")).toBe(false); // 빼기
    expect(occursOn(r, "2026-11-06")).toBe(false); // 다른 요일
    expect(occursOn(r, "2026-12-03")).toBe(false); // 기간 밖
  });
  it("dayList 는 시작 시각순, 종일이 앞", () => {
    const a = ev({ date: KEY, start: "13:00" }), b = ev({ date: KEY, start: "09:00" }), c = ev({ date: KEY });
    expect(dayList([a, b, c], KEY)).toEqual([c, b, a]);
  });
});

describe("연강(chained) 60분 규칙", () => {
  const a = ev({ date: KEY, start: "09:00", end: "10:30" });
  it("앞 일정이 끝나고 60분 이내에 시작하면 true", () => {
    const b = ev({ date: KEY, start: "11:30" });
    expect(chained(b, KEY, [a, b])).toBe(true);
  });
  it("정확히 60분 간격은 true, 61분은 false", () => {
    expect(chained(ev({ date: KEY, start: "11:30" }), KEY, [a])).toBe(true);
    const c = ev({ date: KEY, start: "11:31" });
    expect(chained(c, KEY, [a, c])).toBe(false);
  });
  it("겹치는(앞 일정이 아직 안 끝난) 경우는 연강이 아니다", () => {
    const b = ev({ date: KEY, start: "10:00" });
    expect(chained(b, KEY, [a, b])).toBe(false);
  });
});

describe("departMin", () => {
  it("시작 − 이동 − 여유", () => {
    const e = ev({ date: KEY, start: "13:00", travelMin: 25 });
    expect(departMin(e, KEY, [e], 20)).toBe(13 * 60 - 25 - 20);
  });
  it("이동 시간·시작 시각이 없으면 null", () => {
    const a = ev({ date: KEY, start: "13:00" }), b = ev({ date: KEY, travelMin: 10 });
    expect(departMin(a, KEY, [a], 20)).toBeNull();
    expect(departMin(b, KEY, [b], 20)).toBeNull();
  });
  it("이동 0분은 계산한다(0 은 null 이 아님)", () => {
    const e = ev({ date: KEY, start: "13:00", travelMin: 0 });
    expect(departMin(e, KEY, [e], 20)).toBe(13 * 60 - 20);
  });
  it("연강이면 null", () => {
    const a = ev({ date: KEY, start: "09:00", end: "10:00" });
    const b = ev({ date: KEY, start: "10:30", travelMin: 30 });
    expect(departMin(b, KEY, [a, b], 20)).toBeNull();
  });
});

describe("clashSet", () => {
  it("겹치는 쌍만 잡고, 맞닿는 일정은 겹침이 아니다", () => {
    const a = ev({ start: "13:00", end: "14:30" }), b = ev({ start: "14:00", end: "15:00" });
    const c = ev({ start: "15:00", end: "16:00" }), d = ev({});
    const hit = clashSet([a, b, c, d]);
    expect(hit.has(a) && hit.has(b)).toBe(true);
    expect(hit.has(c)).toBe(false);
    expect(hit.has(d)).toBe(false);
  });
});

describe("freeTime", () => {
  const ctx = (events, now = NOW) => ({ events, buffer: 20, now });
  it("다른 날은 8시~자정 = 960분에서 바쁜 시간을 뺀다", () => {
    const e = ev({ date: "2026-11-06", start: "13:00", end: "14:00" });
    const r = freeTime("2026-11-06", [e], ctx([e]));
    expect(r.free).toBe(960 - 60);
  });
  it("오늘은 지금부터", () => {
    const r = freeTime(KEY, [], ctx([]));
    expect(r.from).toBe(600);
    expect(r.free).toBe(1440 - 600);
  });
  it("v3: 이동 시간이 있어도 일정 시간만 바쁜 시간(출발 구간 없음)", () => {
    const e = ev({ date: "2026-11-06", start: "13:00", end: "14:00", travelMin: 40 });
    expect(freeTime("2026-11-06", [e], ctx([e])).free).toBe(960 - 60);
  });
  it("겹치는 일정은 한 번만 센다", () => {
    const a = ev({ date: "2026-11-06", start: "09:00", end: "11:00" }), b = ev({ date: "2026-11-06", start: "10:00", end: "12:00" });
    expect(freeTime("2026-11-06", [a, b], ctx([a, b])).free).toBe(960 - 180);
  });
  it("지금이 자정 직전이면 0 이하로 내려가지 않는다", () => {
    const late = new Date(2026, 10, 5, 23, 59);
    expect(freeTime(KEY, [], ctx([], late)).free).toBe(1);
  });
});

describe("upcomingDepartures", () => {
  const mk = (o) => ev({ date: KEY, travelMin: 30, ...o });
  it("24시간 안, 약속이 아직 안 지난 것만. 시각순", () => {
    const a = mk({ start: "15:00" }), b = mk({ start: "11:00" }), past = mk({ start: "08:00" });
    const out = upcomingDepartures({ events: [a, b, past], buffer: 20, now: NOW });
    expect(out.map((o) => o.ev)).toEqual([b, a]);
    expect(out[0].dm).toBe(11 * 60 - 50);
    expect(out[0].late).toBe(false);
  });
  it("출발 시각이 이미 지났으면 late", () => {
    const e = mk({ start: "10:30" }); // 출발 09:40 < 10:00
    expect(upcomingDepartures({ events: [e], buffer: 20, now: NOW })[0].late).toBe(true);
  });
  it("내일 새벽 일정은 포함, 24시간 밖은 제외", () => {
    const tm = ev({ date: "2026-11-06", start: "07:00", travelMin: 30 }); // 출발 06:10, 20시간 뒤
    const far = ev({ date: "2026-11-06", start: "13:00", travelMin: 30 }); // 출발 12:10, 26시간 뒤
    const out = upcomingDepartures({ events: [tm, far], buffer: 20, now: NOW });
    expect(out.map((o) => o.ev)).toEqual([tm]);
  });
});

describe("레이아웃", () => {
  it("겹치는 일정은 칸을 나누고 끝난 칸은 재사용", () => {
    const a = ev({ start: "13:00", end: "14:30" }), b = ev({ start: "14:00", end: "15:00" }), c = ev({ start: "15:00", end: "16:00" });
    const { laneOf, count } = assignLanes([a, b, c]);
    expect(count).toBe(2);
    expect(laneOf.get(a)).toBe(0);
    expect(laneOf.get(b)).toBe(1);
    expect(laneOf.get(c)).toBe(0);
  });
  it("시간 범위는 기본 8~22, 이른·늦은 일정에 맞춰 늘어나고 이동 시간은 보지 않는다", () => {
    expect(hourRange([])).toEqual([8, 22]);
    const e = ev({ date: KEY, start: "07:30", end: "23:10", travelMin: 60 });
    expect(hourRange([e])).toEqual([7, 24]);
  });
  it("weekKeys 는 일요일부터 7일", () => {
    expect(weekKeys("2026-11-05")).toEqual([
      "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07",
    ]);
  });
});

describe("mins", () => {
  it("HH:MM → 분", () => expect(mins("13:05")).toBe(785));
});
