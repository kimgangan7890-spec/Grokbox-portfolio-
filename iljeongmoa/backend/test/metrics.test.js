const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');
const { createRateLimiter } = require('../rateLimit');

async function setup(t, rateLimit) {
  const app = createApp({ dbPath: ':memory:', rateLimit });
  const db = app.locals.db;
  const server = app.listen(0);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(base + path);
  const post = (path, body) => fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const create = () => post('/api/events', { title: '모임', dates: ['2026-11-20'] });
  return { db, get, post, create };
}

test('성공한 제출, 재제출, 결과 조회 및 참여 페이지 방문만 기록한다', async t => {
  const { db, get, post, create } = await setup(t);
  const { id } = await (await create()).json();
  for (let i = 0; i < 2; i++) {
    assert.equal((await post(`/api/events/${id}/responses`, { name: '민수', dates: [] })).status, 201);
    assert.equal((await get(`/api/events/${id}/results`)).status, 200);
    assert.equal((await get(`/e/${id}`)).status, 200);
  }
  assert.equal((await post(`/api/events/${id}/responses`, { name: '', dates: [] })).status, 400);
  assert.equal((await post('/api/events/missing/responses', { name: '민수', dates: [] })).status, 404);
  assert.equal((await get('/api/events/missing/results')).status, 404);
  assert.equal((await get('/e/missing')).status, 200);
  assert.equal((await get(`/api/events/${id}`)).status, 200);
  assert.equal((await get(`/e/${id}/results`)).status, 200);
  assert.deepEqual(db.prepare('SELECT type, count(*) AS n FROM metric_events GROUP BY type ORDER BY type').all(), [
    { type: 'result_view', n: 2 }, { type: 'submit', n: 2 }, { type: 'view', n: 2 },
  ]);
  for (const row of db.prepare('SELECT * FROM metric_events').all()) {
    assert.equal(row.event_id, id);
    assert.match(row.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  }
  assert.deepEqual(db.prepare('PRAGMA table_info(metric_events)').all().map(c => c.name),
    ['id', 'type', 'event_id', 'created_at']);
});

test('지표 INSERT 실패가 정상 요청을 실패시키지 않는다', async t => {
  const { db, get, post, create } = await setup(t);
  const { id } = await (await create()).json();
  db.exec("CREATE TRIGGER reject_metric BEFORE INSERT ON metric_events BEGIN SELECT RAISE(ABORT, 'metric failure'); END;");
  assert.equal((await post(`/api/events/${id}/responses`, { name: '민수', dates: [] })).status, 201);
  assert.equal((await get(`/api/events/${id}/results`)).status, 200);
  assert.equal((await get(`/e/${id}`)).status, 200);
  assert.equal(db.prepare('SELECT count(*) AS n FROM metric_events').get().n, 0);
});

test('POST 전체에 한도를 공유하고 GET은 한도를 소비하거나 제한받지 않는다', async t => {
  const { db, get, post, create } = await setup(t, { windowMs: 60000, max: 2 });
  const { id } = await (await create()).json();
  for (let i = 0; i < 3; i++) assert.equal((await get(`/api/events/${id}`)).status, 200);
  assert.equal((await post(`/api/events/${id}/responses`, { name: '민수', dates: [] })).status, 201);
  for (const request of [() => create(), () => post(`/api/events/${id}/responses`, { name: '지은', dates: [] })]) {
    const res = await request();
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' });
    assert.ok(Number(res.headers.get('retry-after')) >= 1);
    assert.ok(Number(res.headers.get('retry-after')) <= 60);
  }
  for (const path of [`/api/events/${id}`, `/api/events/${id}/results`, `/e/${id}`]) {
    assert.equal((await get(path)).status, 200);
  }
  assert.equal(db.prepare("SELECT count(*) AS n FROM metric_events WHERE type = 'submit'").get().n, 1);
});

test('고정 윈도우 만료 후 재허용하고 IP별로 한도를 분리한다', t => {
  t.mock.method(Date, 'now', () => 1000);
  const limit = createRateLimiter({ windowMs: 1000, max: 1 });
  function request(ip) {
    const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; }, json() {} };
    limit({ ip }, res, () => {});
    return res;
  }
  assert.equal(request('a').statusCode, 200);
  assert.equal(request('a').statusCode, 429);
  assert.equal(request('b').statusCode, 200);
  Date.now.mock.mockImplementation(() => 2000);
  assert.equal(request('a').statusCode, 200);
  assert.equal(request('b').statusCode, 200);
});
