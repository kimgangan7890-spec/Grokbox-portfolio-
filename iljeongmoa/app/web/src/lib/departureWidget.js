import { readSnapshot } from './snapshot.js';
import { departureStage, occurrenceId } from './departureStages.js';
import { minuteTimestamp, zonedParts, shiftDate, compareId } from './depart.js';
import { hhmm } from './time.js';
import { alarmKey, stopped } from './departurePlan.js';

const MINUTE = 60000;
const empty = (status, message) => ({ status, stage: 'none', header: '', message, footer: '', countdownAt: null,
  date: null, occurrenceId: null, startLabel: '', actions: [] });
const failureMessage = (status) => status === 'missing' ? '설정 필요 — 눌러서 일정모아 열기' : '앱을 열어 주세요';
// Stages in which a departure owns the widget (PRD DEP-3: otherwise "다음 일정 한 줄").
const ACTIVE = new Set(['ahead', 'ready', 'go', 'over', 'soon', 'moving']);

/** Selection + subtraction only on an already-validated snapshot `s` (SNAP-1 rule 2). */
function modelAt(s, now, tz, records) {
  const rows = s.upcoming.filter((r) => !r.allDay && minuteTimestamp(r.date, r.start, tz) > +now
    && !records.some((v) => v.occurrenceId === occurrenceId(r) && (v.arrivedAt || v.cancelledAt)));
  // Defense in depth: don't trust an unredacted incoming title in short/color mode.
  const safe = (row) => ({ ...row, title: s.privacy === 'color' ? '' : s.privacy === 'short' ? row.title?.match(/[\p{L}\p{N}]/u)?.[0] ?? '' : row.title ?? '' });
  const dep = rows.filter((r) => r.leaveAt !== null)
    .sort((a, b) => minuteTimestamp(a.date, a.leaveAt, tz) - minuteTimestamp(b.date, b.leaveAt, tz) || compareId(a, b))[0];
  const depStage = dep ? departureStage(safe(dep), { now, tz, records }) : null;
  const active = depStage && ACTIVE.has(depStage.stage);
  const row = active ? dep : [...rows].sort((a, b) => minuteTimestamp(a.date, a.start, tz) - minuteTimestamp(b.date, b.start, tz) || compareId(a, b))[0];
  if (!row) return empty('normal', '출발할 일정 없음');
  const shown = safe(row);
  const d = active ? depStage : departureStage(shown, { now, tz, records });
  const today = zonedParts(now, tz).date;
  const dateLabel = row.date === today ? '' : row.date === shiftDate(today, 1) ? '내일 ' : `${row.date} `;
  const header = `${dateLabel}${hhmm(row.start)}${shown.title ? ` ${shown.title}` : ''}`;
  const id = occurrenceId(row);
  // TODO(DQ-61): ahead/ready show the system countdown; ahead has no extra line ("위 표대로").
  // C14: 모임 변경 승인 대기 중에는 카운트다운 대신 "변경 확인 필요"만 보인다(countdownAt 없음, 소리 알림 없음).
  // TODO(DQ-16·DQ-32·DQ-38): 대기 상태의 위젯 문구·만료 규칙은 결정 전. Kotlin은 이 모델의 header/message만 그린다.
  const confirm = !active && row.confirmPending === true;
  const message = confirm ? '변경 확인 필요' : !active ? header : d.stage === 'ahead' ? '' : d.message;
  return { status: 'normal', stage: confirm ? 'confirm' : active ? d.stage : 'idle', header: active || confirm ? header : '', message,
    footer: !active || row.leaveAt === null ? '' : `${hhmm(row.leaveAt)} 출발 · ${row.travelQuality === 'manual' ? '직접 입력' : '예상'}`,
    countdownAt: active && ['ahead', 'ready'].includes(d.stage) ? d.leaveAt : null,
    date: row.date, occurrenceId: id, startLabel: hhmm(row.start),
    // TODO(DQ-53): fixed 2x2 shape, no canvas link. DEP-3 rule 5: no visible buttons on 2x2.
    actions: [
      { id: 'directions', label: '길찾기', visible: false, enabled: false }, // DEP-7 later; no route/URI data.
      // TODO(DQ-56): proposal keeps the button (banner/notification); TODO(DQ-54): never starts sharing.
      { id: 'depart', label: '출발했어요', visible: false, enabled: active && !stopped(records, id) },
    ] };
}

export function widgetModel(snapshot, { now, tz, records = [] }) {
  const view = readSnapshot(snapshot, { now, tz, records });
  if (view.status !== 'normal') return empty(view.status, failureMessage(view.status));
  return modelAt(view.snapshot, now, tz, records);
}

/** Fixed display frames contain only already-redacted summaries, never source events.
 * Kotlin only selects by time and subtracts countdownAt; stage decisions stay in the shared JS table.
 */
export function compileWidget(snapshot, { now, tz }) {
  const checked = readSnapshot(snapshot, { now, tz });
  const s = checked.snapshot;
  const start = +now, end = s ? Date.parse(s.validUntil) : start;
  const covered = new Set(s?.days.map((d) => d.date) ?? []);
  const at = (t) => !s || t >= end || !covered.has(zonedParts(t, tz).date)
    ? empty(s ? 'expired' : checked.status, failureMessage(s ? 'expired' : checked.status)) : modelAt(s, t, tz, []);
  const points = [start, end];
  for (let t = Math.floor(start / MINUTE) * MINUTE + MINUTE; t < end; t += MINUTE) points.push(t);
  points.sort((a, b) => a - b);
  const frames = [];
  let last;
  for (const t of points) {
    const model = at(t), key = JSON.stringify(model);
    if (key !== last || (t === end && frames.at(-1)?.at !== end)) frames.push({ at: t, model });
    last = key;
  }
  return { schema: 'ilmoa.widget', version: 1, snapshotVersion: snapshot?.generatedAt ?? null, tz,
    generatedAt: snapshot?.generatedAt ?? null, validUntil: snapshot?.validUntil ?? null, frames };
}

/** DEP-3 rule 3: one silent `widget` item per display change; stage vs expiry vs per-minute text. */
export function widgetReservations(compiled) {
  const end = Date.parse(compiled.validUntil);
  return compiled.frames.slice(1).map(({ at, model }, i) => ({
    key: alarmKey('widget', compiled.snapshotVersion, `widget:${at}`, 1), kind: 'widget',
    eventId: 'widget', occurrenceId: model.occurrenceId ?? 'widget', calcVersion: 1,
    snapshotVersion: compiled.snapshotVersion, fireAt: new Date(at).toISOString(),
    // TODO(DQ-77): "text" = minute text inside over/soon ("n분 지났어요"); delay limits need device review.
    reason: at === end ? 'expiry' : model.stage !== compiled.frames[i].model.stage ? 'stage' : 'text',
  }));
}

export function readWidget(compiled, snapshot, { now, tz, records = [] }) {
  const checked = readSnapshot(snapshot, { now, tz });
  if (checked.status !== 'normal') return empty(checked.status, failureMessage(checked.status));
  if (!compiled || compiled.schema !== 'ilmoa.widget' || compiled.version !== 1 || compiled.snapshotVersion !== checked.snapshot.generatedAt || compiled.tz !== tz)
    return empty('broken', '앱을 열어 주세요');
  // Records can change while WebView is closed. Only selection/subtraction occurs here.
  const model = compiled.frames.filter((f) => f.at <= +now).at(-1)?.model;
  if (!model) return empty('missing', failureMessage('missing'));
  const r = records.find((v) => v.occurrenceId === model.occurrenceId);
  if (r?.arrivedAt || r?.cancelledAt) return empty('normal', '출발할 일정 없음');
  if (r?.departedAt && Date.parse(r.departedAt) <= +now && ACTIVE.has(model.stage))
    return { ...model, stage: 'moving', message: `이동 중 · ${model.startLabel} 시작`, countdownAt: null,
      actions: model.actions.map((a) => a.id === 'depart' ? { ...a, enabled: false } : a) };
  return model;
}
