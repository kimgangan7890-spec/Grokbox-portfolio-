// 기능2 (GPT 매니저 담당): POST /api/events/:id/responses
// 계약: DESIGN.md 3장 참조. /api/events 에 마운트됨 → 여기서는 router.post('/:id/responses', ...) 로 구현.
// DB: req.app.locals.db (better-sqlite3)
const { Router } = require('express');
const { record } = require('../metrics');

const router = Router();

router.post('/:id/responses', (req, res) => {
  const db = req.app.locals.db;
  const eventId = req.params.id;
  if (!db.prepare('SELECT id FROM events WHERE id = ?').get(eventId)) {
    return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  }
  const { name, dates } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 30) {
    return res.status(400).json({ error: '이름은 1~30자여야 합니다.' });
  }
  const candidates = new Set(db.prepare('SELECT date FROM event_dates WHERE event_id = ?').all(eventId).map(row => row.date));
  if (!Array.isArray(dates) || dates.some(date => !candidates.has(date))) {
    return res.status(400).json({ error: 'dates는 후보 날짜의 배열이어야 합니다.' });
  }
  const normalizedName = name.trim();
  const normalizedDates = [...new Set(dates)].sort();
  const save = db.transaction(() => {
    let response = db.prepare('SELECT id FROM responses WHERE event_id = ? AND name = ?').get(eventId, normalizedName);
    if (!response) {
      const result = db.prepare("INSERT INTO responses (event_id, name, created_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))").run(eventId, normalizedName);
      response = { id: Number(result.lastInsertRowid) };
    }
    db.prepare('DELETE FROM response_dates WHERE response_id = ?').run(response.id);
    const insert = db.prepare('INSERT INTO response_dates (response_id, date) VALUES (?, ?)');
    for (const date of normalizedDates) insert.run(response.id, date);
    return { id: response.id, name: normalizedName, dates: normalizedDates };
  });
  const response = save();
  record(db, 'submit', eventId);
  res.status(201).json(response);
});

module.exports = router;
