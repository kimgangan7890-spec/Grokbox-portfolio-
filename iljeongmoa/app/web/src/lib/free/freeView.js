/*
 * 공통 빈 시간 화면용 모델(PRD_v3 4.9, FREE-4, 13.3). freeTime.js의 계산 결과(computeFreeTime, withCells)를 격자·목록이 쓰는 모양으로만 바꾼다.
 * 격자와 목록은 같은 계산 결과(slots·cells)에서 나오므로 서로 어긋나지 않는다(FREE-4). 순수 함수이고 시간 가정은 freeTime.js와 같다(기기 시간대 벽시계).
 *
 * 칸 상태(색·패턴·글자 세 가지로 구별 — 13.3):
 *   "모두" 줄: free(빔, 진한 점무늬) · freeSoft(빔, 옅은 점무늬 — 전원 확인 아님) · short(짧, 비어 있지만 최소 길이보다 짧아 강조 안 함)
 *            · busy(숫자, 몇 명이 바쁜지) · unknown(?, 빗금 — 정보 없음) · none(지난 시간)
 *   멤버 줄: free(빔) · busy(바) · unknown(?, 빗금) · none
 */
import { DOW, pad } from "../time.js";
import { CELL_MINUTES, staleLabel } from "./freeTime.js";

export const GLYPH = Object.freeze({ free: "빔", short: "짧", busy: "바", unknown: "?", none: "" });
export const LEGEND = Object.freeze([
  { state: "free", glyph: GLYPH.free, text: "모두 비어 있음 (진한 점무늬)" },
  { state: "freeSoft", glyph: GLYPH.free, text: "전원 확인 아님 (옅은 점무늬)" },
  { state: "busy", glyph: GLYPH.busy, text: "바쁨 (숫자는 바쁜 사람 수)" },
  { state: "unknown", glyph: GLYPH.unknown, text: "정보 없음 (빗금)" },
  { state: "short", glyph: GLYPH.short, text: "비어 있지만 최소 길이보다 짧음" },
]);

const toMin = (d) => Math.floor(d.getTime() / 60000);
const dateOfKey = (key) => { const [y, m, d] = String(key).split("-").map(Number); return new Date(y, m - 1, d); };
const dateOfMin = (min) => new Date(min * 60000);

/** "11월 26일 (목)" */
export function dayLabel(dayKey) { const d = dateOfKey(dayKey); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`; }
/** "목요일" */
export const weekdayName = (dayKey) => `${DOW[dateOfKey(dayKey).getDay()]}요일`;
/** epoch 분 → "15:00" */
export function clockOf(min) { const d = dateOfMin(min); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
/** epoch 분 → "오후 3시" / "오후 3시 30분" (화면 읽기용) */
export function koTime(min) {
  const d = dateOfMin(min);
  const h = d.getHours(), m = d.getMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h < 12 ? "오전" : "오후"} ${h12}시${m ? ` ${m}분` : ""}`;
}
/** 분 → "30분" / "1시간" / "1시간 30분" */
export function durationLabel(min) {
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

const nameList = (uids, members) => uids.map((u) => members.find((m) => m.uid === u)?.name || "이름 없음").join(", ");

/* ---------- 텍스트 목록(S-14) ---------- */

/**
 * 공통 빈 시간 목록: 날짜·시간 순서. 분 단위 실제 경계를 그대로 보인다.
 * 항목: { key, start, end, minutes, dayKey, text(보이는 글), label(읽어 줄 글), stale: [이름], soft(전원 확인 아님) }
 */
export function buildFreeList(result) {
  if (!result?.ok) return [];
  const soft = !result.summary.allConfirmed;
  return result.slots.map((s) => {
    const staleNames = s.staleUids.map((u) => result.members.find((m) => m.uid === u)?.name || "이름 없음");
    const len = durationLabel(s.minutes);
    return {
      key: `${s.start}`, start: s.start, end: s.end, minutes: s.minutes, dayKey: s.dayKey, targetCount: s.targetCount, stale: staleNames, soft,
      text: `${dayLabel(s.dayKey)} ${clockOf(s.start)}~${clockOf(s.end)} · ${len}`,
      label: `${dayLabel(s.dayKey)} ${koTime(s.start)}부터 ${koTime(s.end)}까지, ${len}, ${s.targetCount}명 기준${soft ? ", 전원 확인 아님" : ""}${staleNames.length ? `, 오래된 정보 포함: ${staleNames.join(", ")}` : ""}`,
    };
  });
}

/** 정보 범위 밖(모름) 구간 목록. 빈 시간으로 세지 않은 구간을 글로도 알린다. */
export function buildUnknownList(result) {
  if (!result?.ok) return [];
  return result.unknownRanges.map((u, i) => {
    const who = nameList(u.unknownUids, result.members);
    return {
      key: `${u.start}-${i}`, dayKey: u.dayKey, start: u.start, end: u.end, names: who,
      text: `${dayLabel(u.dayKey)} ${clockOf(u.start)}~${clockOf(u.end)} · 정보 없음(${who})`,
      label: `${dayLabel(u.dayKey)} ${koTime(u.start)}부터 ${koTime(u.end)}까지, 정보 없음, ${who}님의 공유 기간 밖이라 빈 시간으로 세지 않음`,
    };
  });
}

/* ---------- 주간 격자(4.9) ---------- */

/**
 * 격자: 날짜별 한 덩어리. 줄 = "모두" + 계산에 들어간 멤버, 칸 = 30분(조회 시간대 전체; 지난 시간은 none).
 * 반환 { days: [{ dayKey, label, weekday, columns:[{start, label}], rows:[{ key, uid|null, name, stale, cells:[{key,start,end,state,glyph,label,slotStart}] }] }], legend } 또는 계산할 칸이 없으면 null.
 * 칸 label(FREE-4): "목요일 오후 3시, 모두 비어 있음, 5명 기준" / "목요일 오후 3시, 3명 바쁨".
 */
export function buildFreeGrid(result, { titles = null } = {}) {
  if (!result?.ok || !result.cells.length) return null;
  const { startMin, endMin } = result.filters.dayWindow;
  const sum = result.summary;
  const soft = !sum.allConfirmed;
  const included = result.members.filter((m) => m.status === "included");
  const slotOf = (start) => result.slots.find((s) => s.start <= start && start < s.end) ?? null;

  const byDay = new Map();
  for (const c of result.cells) {
    if (!byDay.has(c.dayKey)) byDay.set(c.dayKey, new Map());
    byDay.get(c.dayKey).set(c.start, c);
  }

  const days = [];
  for (const [dayKey, map] of byDay) {
    const d = dateOfKey(dayKey);
    const columns = [];
    for (let k = startMin; k < endMin; k += CELL_MINUTES) {
      const start = toMin(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, k));
      columns.push({ start, label: clockOf(start) });
    }
    const wd = weekdayName(dayKey);
    const when = (start) => `${wd} ${koTime(start)}`;

    const allCells = columns.map(({ start }) => {
      const c = map.get(start);
      const key = `all-${start}`;
      if (!c) return { key, start, end: start + CELL_MINUTES, state: "none", glyph: GLYPH.none, label: `${when(start)}, 지난 시간`, slotStart: null };
      let state, glyph, label, slotStart = null;
      if (c.unknownCount > 0) {
        state = "unknown"; glyph = GLYPH.unknown;
        label = `${when(start)}, 정보 없음, ${nameList(c.unknownUids, result.members)}님의 공유 기간 밖`;
      } else if (c.inSlot) {
        state = soft ? "freeSoft" : "free"; glyph = GLYPH.free; slotStart = slotOf(start)?.start ?? null;
        label = `${when(start)}, 모두 비어 있음, ${sum.targetCount}명 기준${soft ? ", 전원 확인 아님" : ""}`;
      } else if (c.busyCount === 0) {
        state = "short"; glyph = GLYPH.short;
        label = `${when(start)}, 모두 비어 있지만 최소 길이보다 짧아 제외, ${sum.targetCount}명 기준`;
      } else {
        state = "busy"; glyph = String(c.busyCount);
        label = `${when(start)}, ${c.busyCount}명 바쁨`;
      }
      return { key, start, end: c.end, state, glyph, label, slotStart };
    });

    const memberRows = included.map((m) => ({
      key: m.uid, uid: m.uid, name: m.name || "이름 없음", isMe: m.isMe, stale: m.stale ? staleLabel(m.ageDays) || "오래된 정보" : "",
      ...(titles?.get(m.uid)?.length ? { titles: titles.get(m.uid) } : {}),
      cells: columns.map(({ start }) => {
        const c = map.get(start);
        const key = `${m.uid}-${start}`;
        const nm = m.name || "이름 없음";
        if (!c) return { key, start, end: start + CELL_MINUTES, state: "none", glyph: GLYPH.none, label: `${nm}, ${when(start)}, 지난 시간`, slotStart: null };
        if (c.unknownUids.includes(m.uid)) return { key, start, end: c.end, state: "unknown", glyph: GLYPH.unknown, label: `${nm}, ${when(start)}, 정보 없음`, slotStart: null };
        if (c.busyUids.includes(m.uid)) {
          // 공개 제목(7.8): 바쁨 블록 안에 든 제목만 붙인다. 바쁨만 공개한 블록에는 title 키 자체가 없다(5.10).
          const t = titles?.get(m.uid)?.find((it) => it.s < c.end && it.e > start);
          return { key, start, end: c.end, state: "busy", glyph: GLYPH.busy, label: `${nm}, ${when(start)}, ${t ? `바쁨, ${t.title}` : "바쁨"}`, slotStart: null, ...(t ? { title: t.title } : {}) };
        }
        return { key, start, end: c.end, state: "free", glyph: GLYPH.free, label: `${nm}, ${when(start)}, 비어 있음`, slotStart: null };
      }),
    }));

    days.push({
      dayKey, label: dayLabel(dayKey), weekday: wd, columns,
      rows: [{ key: "all", uid: null, name: "모두", stale: "", cells: allCells }, ...memberRows],
    });
  }
  return { days, legend: LEGEND };
}

/** 선택한 빈 시간의 앞에서부터 최소 길이만큼(4.10 1단계)을 약속 시트에 넘길 값으로 만든다. */
export function pickedRange(result, slotStart) {
  const s = result?.slots?.find((x) => x.start === slotStart);
  if (!s) return null;
  const end = Math.min(s.end, s.start + result.filters.minLength);
  return { slotStart: s.start, slotEnd: s.end, start: s.start, end, dayKey: s.dayKey, targetUids: [...s.availableUids], text: `${dayLabel(s.dayKey)} ${clockOf(s.start)}~${clockOf(end)}` };
}
