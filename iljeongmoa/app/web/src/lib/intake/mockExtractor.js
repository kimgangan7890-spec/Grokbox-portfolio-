/*
 * 개발용 모의 추출 서버. functionsClient.createFunctionsClient({ call })에 넣는 `call(name, data)` 계약을 따른다(API.md 1장).
 * 실제 AI(외부 API)를 부르지 않는다. 줄마다 날짜 표현을 찾아 기준일(received)로 계산한 일정 후보를 돌려준다.
 * 같은 requestId 재요청은 저장된 결과를 돌려주고 사용량을 다시 차감하지 않는다(API.md 2장 ALREADY_IN_PROGRESS 설명, LIM-2).
 * 원문은 결과 계산에만 쓰고 보관하지 않는다(PRV-2). 결과에는 근거 구절(note, 160자)만 남는다.
 * TODO(Firebase 연결): 실제 call 주입 시 이 파일은 개발·시험에서만 쓴다.
 */
import { findDateExpr, findTime } from "./relativeDate.js";
import { addDays, parseYmd, ymd } from "../time.js";

const LIMIT = 15; // 모의 사용량 표시용. 실제 한도는 서버 config.
export const MAX_CACHED_RESULTS = 32; // TODO(DQ-74·V76): 모의 결과 근거 구절의 메모리 상한.

/** 원문 → API.md Item[] (title, date, start, end, location, note, detail, unsure, travelMin, bring, received, source) + dateExpr */
export function ruleExtract(text, received, source = "text") {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const d = findDateExpr(line, received);
    if (!d) continue;
    const t = findTime(line);
    let title = line.replace(d.expr, " ");
    if (t) title = title.replace(t.expr, " ");
    title = title.replace(/^[\s\-•·*\[\]():]+|[\s,.!?~]+$/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "약속";
    const date = d.date && t?.dayOffset ? ymd(addDays(parseYmd(d.date), t.dayOffset)) : d.date;
    out.push({
      title, date, start: t && !t.unsure ? t.time : null, end: null, location: null,
      note: line.slice(0, 160), detail: null,
      unsure: d.date === null || d.unsure || Boolean(t?.unsure) || (date !== null && date < received), timeUnsure: Boolean(t?.unsure),
      travelMin: null, bring: [], received, source, dateExpr: d.expr, timeDayOffset: t?.dayOffset ?? 0,
    });
  }
  return out;
}

export function createMockExtractCall({ fail = () => null, delay = null } = {}) {
  const results = new Map();
  let used = 0;
  const stats = { calls: 0, charged: 0, get cacheSize() { return results.size; } };
  const usage = () => ({ used, limit: LIMIT, remaining: Math.max(0, LIMIT - used), resetsAt: "2099-01-01T00:00:00.000Z" });
  const call = async (name, data) => {
    stats.calls += 1;
    if (name === "getUsage") return { usage: { ai_extract: usage() } };
    if (name !== "extractFromText") throw Object.assign(new Error("not supported"), { code: "functions/invalid-argument" });
    if (results.has(data.requestId)) return { items: results.get(data.requestId), usage: usage() };
    if (delay) await delay();
    const e = fail(data);
    if (e) throw e;
    const items = ruleExtract(data.text, data.received, data.source);
    used += 1; stats.charged += 1;
    results.set(data.requestId, items);
    if (results.size > MAX_CACHED_RESULTS) results.delete(results.keys().next().value);
    return { items, usage: usage() };
  };
  return { call, stats };
}
