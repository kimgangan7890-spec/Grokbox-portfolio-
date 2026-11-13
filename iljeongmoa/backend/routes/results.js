// 기능3 (GPT 매니저 담당): GET /api/events/:id/results
// 계약: DESIGN.md 3장 참조. /api/events 에 마운트됨 → 여기서는 router.get('/:id/results', ...) 로 구현.
// DB: req.app.locals.db (better-sqlite3)
const { Router } = require('express');
const { record } = require('../metrics');

const router = Router();

router.get('/:id/results', (req, res) => {
  const db = req.app.locals.db;
  const event = db.prepare('SELECT id, title FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  const responses = db.prepare('SELECT id, name FROM responses WHERE event_id = ? ORDER BY id').all(event.id);
  const dates = db.prepare('SELECT date FROM event_dates WHERE event_id = ? ORDER BY date').all(event.id);
  const selections = db.prepare(`
    SELECT rd.date, r.name FROM response_dates rd
    JOIN responses r ON r.id = rd.response_id
    WHERE r.event_id = ? ORDER BY r.id
  `).all(event.id);
  const namesByDate = new Map(dates.map(({ date }) => [date, []]));
  for (const selection of selections) namesByDate.get(selection.date)?.push(selection.name);
  const ranking = dates.map(({ date }) => ({ date, count: namesByDate.get(date).length, rank: 0, names: namesByDate.get(date) }));
  ranking.sort((a, b) => b.count - a.count || a.date.localeCompare(b.date));
  ranking.forEach((row, index) => {
    row.rank = index > 0 && row.count === ranking[index - 1].count ? ranking[index - 1].rank : index + 1;
  });
  record(db, 'result_view', event.id);
  res.json({ eventId: event.id, title: event.title, totalParticipants: responses.length, participants: responses.map(row => row.name), ranking });
});

module.exports = router;
