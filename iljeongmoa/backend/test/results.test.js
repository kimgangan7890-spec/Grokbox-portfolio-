const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base, db;
test.before(async () => {
  const app = createApp({ dbPath: ':memory:' });
  db = app.locals.db;
  await new Promise(resolve => { server = app.listen(0, resolve); });
  base = 'http://127.0.0.1:' + server.address().port + '/api/events';
});
test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});
const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const dates = ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23'];
async function event() {
  return (await post('', { title: '팀 회식', dates: [...dates].reverse() })).json();
}
async function submit(id, name, selected) {
  const res = await post('/' + id + '/responses', { name, dates: selected });
  assert.equal(res.status, 201);
  return res.json();
}

test('결과 계약, 동률 competition ranking 및 응답 id 순 이름', async () => {
  const ev = await event();
  await submit(ev.id, '지은', [dates[0], dates[1]]);
  await submit(ev.id, '민수', [dates[0], dates[1], dates[2]]);
  await submit(ev.id, '가영', []);
  // 재제출 순서나 이름 정렬이 아닌 최초 응답 id 순을 유지한다.
  await submit(ev.id, '지은', [dates[1], dates[0]]);
  const res = await fetch(base + '/' + ev.id + '/results');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    eventId: ev.id, title: '팀 회식', totalParticipants: 3,
    participants: ['지은', '민수', '가영'],
    ranking: [
      { date: dates[0], count: 2, rank: 1, names: ['지은', '민수'] },
      { date: dates[1], count: 2, rank: 1, names: ['지은', '민수'] },
      { date: dates[2], count: 1, rank: 3, names: ['민수'] },
      { date: dates[3], count: 0, rank: 4, names: [] },
    ],
  });
});

test('덮어쓰기 결과 반영 및 다른 이벤트 응답 제외', async () => {
  const ev = await event();
  const other = await event();
  await submit(other.id, '다른 참여자', dates);
  await submit(ev.id, '민수', [dates[0]]);
  await submit(ev.id, '민수', [dates[2]]);
  const body = await (await fetch(base + '/' + ev.id + '/results')).json();
  assert.equal(body.totalParticipants, 1);
  assert.deepEqual(body.participants, ['민수']);
  assert.deepEqual(body.ranking, [
    { date: dates[2], count: 1, rank: 1, names: ['민수'] },
    { date: dates[0], count: 0, rank: 2, names: [] },
    { date: dates[1], count: 0, rank: 2, names: [] },
    { date: dates[3], count: 0, rank: 2, names: [] },
  ]);
});

test('참여자 0명: 모든 후보 날짜가 0명 공동 1위', async () => {
  const ev = await event();
  const res = await fetch(base + '/' + ev.id + '/results');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    eventId: ev.id, title: '팀 회식', totalParticipants: 0, participants: [],
    ranking: dates.map(date => ({ date, count: 0, rank: 1, names: [] })),
  });
});

test('없는 이벤트 결과는 404', async () => {
  const res = await fetch(base + '/missing/results');
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, 'string');
});
