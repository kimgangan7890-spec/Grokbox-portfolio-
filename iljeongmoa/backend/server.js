const path = require('node:path');
const express = require('express');
const { openDb } = require('./db');
const { record } = require('./metrics');
const { createRateLimiter } = require('./rateLimit');

const PUBLIC_DIR = path.join(__dirname, '..', 'frontend', 'public');

function createApp({ dbPath, rateLimit } = {}) {
  const app = express();
  app.locals.db = openDb(dbPath);
  app.use(express.json());

  const limitPosts = createRateLimiter({ windowMs: 60000, max: 60, ...rateLimit });
  app.use('/api/events', (req, res, next) => {
    if (req.method === 'POST') return limitPosts(req, res, next);
    next();
  });

  app.use('/api/events', require('./routes/events'));
  app.use('/api/events', require('./routes/responses'));
  app.use('/api/events', require('./routes/results'));

  app.use(express.static(PUBLIC_DIR));
  app.get('/e/:id', (req, res) => {
    const db = app.locals.db;
    if (db.prepare('SELECT id FROM events WHERE id = ?').get(req.params.id)) {
      record(db, 'view', req.params.id);
    }
    res.sendFile(path.join(PUBLIC_DIR, 'event.html'));
  });
  app.get('/e/:id/results', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'results.html')));

  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '잘못된 JSON입니다.' });
    console.error(err);
    res.status(500).json({ error: '서버 오류' });
  });
  return app;
}

module.exports = { createApp };

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log('http://localhost:' + port));
}
