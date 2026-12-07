/*
 * 공유 미리보기(PRD_v3 4.5·4.6, S-13)와 일정별 공개 토글 보조. 전부 순수 함수다.
 * 미리보기와 실제 올림은 같은 투영 함수(projectShare)를 쓴다(SHARE-4 규칙 10). 이 파일은 그 결과를 사람이 읽는 모양으로 바꿀 뿐이다.
 */
import { addDays, day0, pad } from "../time.js";
import { DEFAULT_WEEKS, hashBlocks, projectShare, serializeBlocks, titleShared } from "./projection.js";

/** 4.5 "공유에서 빠지는 것" 목록. */
export const EXCLUDED_FROM_SHARE = Object.freeze(["메모", "장소", "준비물", "반복 규칙", "일정 개수(겹친 일정은 하나의 블록으로 합쳐 보여요)"]);

const toMin = (d) => Math.floor(d.getTime() / 60000);
const clock = (epochMin) => { const d = new Date(epochMin * 60000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/**
 * 투영 결과의 지문. 블록과 공개 제목이 같으면 같다(4.7 규칙 5 "내용이 같으면 쓰지 않는다"). 정보 범위 끝(coverage)은 넣지 않는다:
 * 범위만 하루씩 밀린 경우는 6시간 갱신(강제 쓰기)이 따로 맡는다. 기기 안에만 저장하는 값이다.
 */
export function shareSignature(proj) {
  const titles = proj.titleItems.map((t) => `${t.s}-${t.e}:${t.title}`).join("\n");
  return hashBlocks(`${serializeBlocks(proj.blocks)}|${proj.coarsened ? 1 : 0}|${titles}`);
}

/** 일정 하나의 방별 제목 공개 덮어쓰기를 바꾼 새 일정(원본은 건드리지 않는다). value: true(공개)·false(바쁨만)·null(방 설정을 따름). */
export function withTitleShare(ev, roomId, value) {
  const share = { ...(ev?.share && typeof ev.share === "object" ? ev.share : {}) };
  const map = { ...(share.titleByRoom && typeof share.titleByRoom === "object" ? share.titleByRoom : {}) };
  if (value === true || value === false) map[roomId] = value; else delete map[roomId];
  if (Object.keys(map).length) share.titleByRoom = map; else delete share.titleByRoom;
  const next = { ...ev };
  if (Object.keys(share).length) next.share = share; else delete next.share;
  return next;
}

/**
 * 이 방에 대해 공유 기간 안에서 바쁨 블록을 만드는 일정 목록(일정별 토글 대상). 반복 일정은 하나로 센다(SHARE-2 규칙 5).
 * 반환: [{ id, title, shared(지금 이 방에서 제목이 나가는지), override(true|false|null), firstStart }] 가까운 순.
 */
export function listShareableEvents({ events = [], roomId, visibility = "busy", now = new Date(), weeks = DEFAULT_WEEKS, limit = 60 } = {}) {
  const out = [];
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || typeof ev !== "object" || !ev.id) continue;
    const p = projectShare({ events: [ev], roomId, visibility: "busy", now, weeks });
    if (!p.blocks.length) continue;
    const o = ev.share?.titleByRoom?.[roomId];
    out.push({ id: ev.id, title: String(ev.title ?? ""), shared: titleShared(ev, roomId, visibility), override: o === true || o === false ? o : null, firstStart: p.blocks[0][0] });
  }
  out.sort((a, b) => a.firstStart - b.firstStart);
  return out.slice(0, limit);
}

/**
 * 공유 미리보기(S-13). 입력: { events, roomId, visibility, now, weeks, otherMemberCount }
 * 반환: { visibility, weeks, summary, empty, coarsened, signature, days:[{ key, label, blocks:[{ s, e, from, to, left, width, titles }] }], excluded, projection }
 * days는 "이번 주"(오늘부터 7일)다. 바쁨만이면 titles가 항상 빈 목록이다.
 */
export function buildPreview({ events = [], roomId, visibility = "busy", now = new Date(), weeks = DEFAULT_WEEKS, otherMemberCount = 0 } = {}) {
  const projection = projectShare({ events, roomId, visibility, now, weeks });
  const start = day0(now);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(start, i);
    const a = toMin(day), b = toMin(addDays(day, 1));
    const blocks = [];
    for (const [s, e] of projection.blocks) {
      const cs = Math.max(s, a), ce = Math.min(e, b);
      if (cs >= ce) continue;
      const titles = projection.titleItems.filter((t) => t.s < ce && t.e > cs).map((t) => t.title);
      blocks.push({ s: cs, e: ce, from: clock(cs), to: ce === b ? "24:00" : clock(ce), left: ((cs - a) / (b - a)) * 100, width: ((ce - cs) / (b - a)) * 100, titles: [...new Set(titles)] });
    }
    days.push({ key: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`, label: `${day.getMonth() + 1}/${day.getDate()}(${"일월화수목금토"[day.getDay()]})`, blocks });
  }
  const n = Math.max(0, Math.floor(otherMemberCount));
  return {
    visibility, weeks, projection, days,
    summary: `이 방 멤버 ${n}명에게 앞으로 ${weeks}주 동안의 바쁜 시간이 보여요.`,
    empty: projection.blocks.length === 0,
    emptyNote: "지금 일정이 없어서 전부 빈 시간으로 보여요.",
    coarsened: projection.coarsened === true,
    coarsenedNote: "너무 잘게 나뉜 일정이 많아서 가까운 일정은 하나로 합쳐 올려요.",
    excluded: EXCLUDED_FROM_SHARE,
    signature: shareSignature(projection),
  };
}
