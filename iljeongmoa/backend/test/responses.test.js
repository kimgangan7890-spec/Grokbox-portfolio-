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
async function event() {
  return (await post('', { title: '모임', dates: ['2026-11-20', '2026-11-21', '2026-11-22'] })).json();
}

test('정상 제출: 이름 trim, 날짜 중복 제거 및 오름차순', async () => {
  const ev = await event();
  const res = await post('/' + ev.id + '/responses', { name: '  민수  ', dates: ['2026-11-22', '2026-11-20', '2026-11-22'] });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(typeof body.id, 'number');
  assert.deepEqual(body, { id: body.id, name: '민수', dates: ['2026-11-20', '2026-11-22'] });
});

test('같은 이름 덮어쓰기: id 유지 및 기존 날짜 완전 교체, 빈 배열 허용', async () => {
  const ev = await event();
  const path = '/' + ev.id + '/responses';
  const first = await (await post(path, { name: '민수', dates: ['2026-11-20'] })).json();
  for (const dates of [['2026-11-22'], []]) {
    const res = await post(path, { name: ' 민수 ', dates });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { id: first.id, name: '민수', dates });
    assert.deepEqual(db.prepare('SELECT date FROM response_dates WHERE response_id = ? ORDER BY date').all(first.id).map(row => row.date), dates);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM responses WHERE event_id = ?').get(ev.id).n, 1);
});

test('새 참여자의 빈 배열과 이름 길이 경계 허용', async () => {
  const ev = await event();
  for (const name of ['가', '가'.repeat(30)]) {
    const res = await post('/' + ev.id + '/responses', { name, dates: [] });
    assert.equal(res.status, 201);
    assert.deepEqual((await res.json()).dates, []);
  }
});

test('이름 및 날짜 검증 실패는 400이고 기존 응답 보존', async () => {
  const ev = await event();
  const path = '/' + ev.id + '/responses';
  await post(path, { name: '민수', dates: ['2026-11-20'] });
  const invalid = [
    null, {}, { name: '', dates: [] }, { name: '  ', dates: [] },
    { name: '가'.repeat(31), dates: [] }, { name: 123, dates: [] },
    { name: '민수' }, { name: '민수', dates: null }, { name: '민수', dates: '2026-11-20' },
    { name: '민수', dates: ['2026-11-20', '2026-11-23'] },
    { name: '민수', dates: [null] }, { name: '민수', dates: [123] },
  ];
  for (const body of invalid) {
    const res = await post(path, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof (await res.json()).error, 'string');
  }
  assert.deepEqual(db.prepare('SELECT date FROM response_dates WHERE response_id IN (SELECT id FROM responses WHERE event_id = ?)').all(ev.id), [{ date: '2026-11-20' }]);
});

test('없는 이벤트는 404', async () => {
  const res = await post('/missing/responses', { name: '민수', dates: [] });
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, 'string');
});

test('저장 도중 실패하면 응답과 날짜 변경을 롤백', async () => {
  const ev = await event();
  const path = '/' + ev.id + '/responses';
  const first = await (await post(path, { name: '민수', dates: ['2026-11-20'] })).json();
  db.exec(`CREATE TRIGGER reject_test_date BEFORE INSERT ON response_dates
    WHEN NEW.date = '2026-11-22' BEGIN SELECT RAISE(ABORT, 'test failure'); END;`);
  // 라우터를 직접 호출하여 의도적으로 발생시킨 DB 오류가 전파되는지 확인한다.
  const router = require('../routes/responses');
  const handler = router.stack.find(layer => layer.route).route.stack[0].handle;
  const res = { status() { return this; }, json() {} };
  const req = { app: { locals: { db } }, params: { id: ev.id }, body: { name: '민수', dates: ['2026-11-21', '2026-11-22'] } };
  try {
    assert.throws(() => handler(req, res), /test failure/);
    assert.deepEqual(db.prepare('SELECT date FROM response_dates WHERE response_id = ?').all(first.id), [{ date: '2026-11-20' }]);
    req.body.name = '새 이름';
    assert.throws(() => handler(req, res), /test failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM responses WHERE event_id = ?').get(ev.id).n, 1);
  } finally {
    db.exec('DROP TRIGGER reject_test_date');
  }
});
