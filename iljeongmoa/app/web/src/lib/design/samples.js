// Test/preview fixtures, not starter designs. No personal or application state is read here.
export const sampleDesign = {
  schema: 'ilmoa.design', version: 1, minRenderer: 1, id: 'fixture_hand', name: '렌더러 비교 샘플',
  canvas: { frameW: 1000, frameH: 2000, fit: 'contain', bleed: '#101418' }, assets: [],
  layers: [
    { id: 'bg', type: 'bg', fill: { kind: 'gradient', color: '#101418', color2: '#243044' } },
    { id: 'clock', type: 'clock.digital', x: 500, y: 280, w: 800, h: 180, style: { size: 120, font: 'builtin:sans-bold' } },
    { id: 'ring', type: 'ring24', x: 500, y: 950, w: 760, h: 760, currentTimeStyle: 'hand', nextCountdownPlacement: 'center', style: { size: 36 } },
    { id: 'title', type: 'bind.text', bind: 'next.title', x: 500, y: 1450, w: 850, h: 100, style: { size: 44, maxLines: 2 } },
    { id: 'caption', type: 'text', text: '샘플 일정 · 읽기 전용', x: 500, y: 1700, w: 800, h: 80, style: { size: 36 } },
  ],
};
export const dotDesign = { ...sampleDesign, id: 'fixture_dot', layers: sampleDesign.layers.map(l => l.id === 'ring'
  ? { ...l, currentTimeStyle: 'dot', nextCountdownPlacement: 'below' } : l) };
/** 스냅샷 v3 샘플(12.3): 출발 필드·travel 구간·meeting 없음. 다음 일정 1개 + 내 일정에 추가하지 않은 방 약속 1개(내일). */
export function sampleSnapshot(date = '2027-03-04', tz = 'Asia/Seoul', generatedAt = '2027-03-04T00:00:00+09:00') {
  const tomorrow = new Date(`${date}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const t = tomorrow.toISOString().slice(0, 10);
  return { schema: 'ilmoa.snapshot', version: 3, generatedAt, validUntil: new Date(Date.parse(generatedAt) + 86400000).toISOString(), tz, privacy: 'title',
    days: [{ date, segments: [{ kind: 'free', from: 0, to: 780 },
      { kind: 'event', from: 780, to: 840, eventId: 'sample1', title: '샘플 약속' }, { kind: 'free', from: 840, to: 1440 }] },
    { date: t, segments: [{ kind: 'free', from: 0, to: 1140 }, { kind: 'event', from: 1140, to: 1260, meetup: true, title: '샘플 방 약속', source: 'room' }, { kind: 'free', from: 1260, to: 1440 }] }],
    upcoming: [{ eventId: 'sample1', date, title: '샘플 약속', place: '샘플 장소', start: 780, end: 840, allDay: false, kind: 'event' },
      { eventId: null, date: t, title: '샘플 방 약속', start: 1140, end: 1260, allDay: false, source: 'room', kind: 'meetup', meetupId: 'm_sample' }],
    counts: { todoOpen: 0 } };
}
/** 전환 기간 읽기 검사용 옛 v2 샘플(travel 구간·출발 필드 포함). 렌더러는 출발 표시 없이 일정만 그려야 한다(SNAP-3). */
export function sampleSnapshotV2(date = '2027-03-04', tz = 'Asia/Seoul', generatedAt = '2027-03-04T00:00:00+09:00') {
  const tomorrow = new Date(`${date}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return { schema: 'ilmoa.snapshot', version: 2, generatedAt, validUntil: new Date(Date.parse(generatedAt) + 86400000).toISOString(), tz, privacy: 'title',
    days: [{ date, segments: [{ kind: 'free', from: 0, to: 750 }, { kind: 'travel', from: 750, to: 780, eventId: 'sample1' },
      { kind: 'event', from: 780, to: 840, eventId: 'sample1', title: '샘플 약속' }, { kind: 'free', from: 840, to: 1440 }] },
    { date: tomorrow.toISOString().slice(0, 10), segments: [{ kind: 'free', from: 0, to: 1440 }] }],
    upcoming: [{ eventId: 'sample1', date, title: '샘플 약속', place: '샘플 장소', start: 780, end: 840, allDay: false,
      travelMin: 20, bufferMin: 10, prepMin: 0, leaveAt: 750, prepAt: null, travelQuality: 'manual' }], meeting: null, counts: { todoOpen: 0 } };
}
