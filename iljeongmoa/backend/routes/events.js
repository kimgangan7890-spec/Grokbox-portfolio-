// 기능1: 이벤트 생성·조회 (DESIGN.md 3장 계약)
const crypto = require('node:crypto');
const { Router } = require('express');

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function newId(len = 10) {
  const bytes = crypto.randomBytes(len);
  let id = '';
  for (let i = 0; i < len; i++) id += ALPHABET[bytes[i] % ALPHABET.length];
  return id;
}

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const router = Router();

router.post('/', (req, res) => {
  const { title, dates } = req.body || {};
  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 100) {
    return res.status(400).json({ error: '제목은 1~100자여야 합니다.' });
  }
  if (!Array.isArray(dates) || !dates.every(isValidDate)) {
    return res.status(400).json({ error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });
  }
  const unique = [...new Set(dates)].sort();
  if (unique.length < 1 || unique.length > 31) {
    return res.status(400).json({ error: '날짜는 1~31개여야 합니다.' });
  }

  const db = req.app.locals.db;
  const id = newId();
  const cleanTitle = title.trim();
  const createdAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  db.transaction(() => {
    db.prepare('INSERT INTO events (id, title, created_at) VALUES (?, ?, ?)').run(id, cleanTitle, createdAt);
    const ins = db.prepare('INSERT INTO event_dates (event_id, date) VALUES (?, ?)');
    for (const d of unique) ins.run(id, d);
  })();
  res.status(201).json({ id, title: cleanTitle, dates: unique, shareUrl: '/e/' + id });
});

router.get('/:id', (req, res) => {
  const db = req.app.locals.db;
  const ev = db.prepare('SELECT id, title, created_at FROM events WHERE id = ?').get(req.params.id);
  if (!ev) return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  const dates = db.prepare('SELECT date FROM event_dates WHERE event_id = ? ORDER BY date').all(ev.id).map((r) => r.date);
  res.json({ id: ev.id, title: ev.title, dates, createdAt: ev.created_at });
});

module.exports = router;
