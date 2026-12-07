const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base;
test.before(async () => {
  const app = createApp({ dbPath: ':memory:' });
  await new Promise((r) => { server = app.listen(0, r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

const post = (body) => fetch(base + '/api/events', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

const month = (n) => Array.from({ length: n }, (_, i) => '2026-12-' + String(i + 1).padStart(2, '0'));

test('이벤트 생성 201 및 계약 형태', async () => {
  const res = await post({ title: '팀 회식', dates: ['2026-11-22', '2026-11-20', '2026-11-20', '2026-11-21'] });
  assert.equal(res.status, 201);
  const j = await res.json();
  assert.match(j.id, /^[a-z0-9]{10}$/);
  assert.equal(j.title, '팀 회식');
  assert.deepEqual(j.dates, ['2026-11-20', '2026-11-21', '2026-11-22']);
  assert.equal(j.shareUrl, '/e/' + j.id);
});

test('생성 후 조회 200', async () => {
  const c = await (await post({ title: 'A', dates: ['2026-12-01'] })).json();
  const res = await fetch(base + '/api/events/' + c.id);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.id, c.id);
  assert.equal(j.title, 'A');
  assert.deepEqual(j.dates, ['2026-12-01']);
  assert.match(j.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test('없는 이벤트 404', async () => {
  const res = await fetch(base + '/api/events/nope');
  assert.equal(res.status, 404);
  assert.ok((await res.json()).error);
});

test('검증 오류 400', async () => {
  const bad = [
    { title: '', dates: ['2026-11-20'] },
    { title: 'x'.repeat(101), dates: ['2026-11-20'] },
    { title: 'ok', dates: [] },
    { title: 'ok', dates: ['2026-02-30'] },
    { title: 'ok', dates: ['20261120'] },
    { title: 'ok' },
    { title: 'ok', dates: month(31).concat('2027-01-01') },
  ];
  for (const b of bad) {
    const res = await post(b);
    assert.equal(res.status, 400, JSON.stringify(b).slice(0, 60));
    assert.ok((await res.json()).error);
  }
});

test('31개 날짜는 허용', async () => {
  assert.equal((await post({ title: 'ok', dates: month(31) })).status, 201);
});
