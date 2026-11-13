const path = require('node:path');
const Database = require('better-sqlite3');

const DEFAULT_PATH = path.join(__dirname, 'data.sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT,
  admin_key TEXT
);
CREATE TABLE IF NOT EXISTS event_dates (
  event_id TEXT NOT NULL REFERENCES events(id),
  date TEXT NOT NULL,
  PRIMARY KEY (event_id, date)
);
CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id),
  name TEXT NOT NULL,
  created_at TEXT,
  UNIQUE (event_id, name)
);
CREATE TABLE IF NOT EXISTS response_dates (
  response_id INTEGER NOT NULL REFERENCES responses(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  PRIMARY KEY (response_id, date)
);
CREATE TABLE IF NOT EXISTS metric_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('view', 'submit', 'result_view')),
  event_id TEXT,
  created_at TEXT
);
`;

function openDb(dbPath = process.env.DB_PATH || DEFAULT_PATH) {
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  // 기존 DB에는 admin_key 컬럼이 없을 수 있으므로 없을 때만 추가
  const cols = db.prepare('PRAGMA table_info(events)').all();
  if (!cols.some((c) => c.name === 'admin_key')) {
    db.exec('ALTER TABLE events ADD COLUMN admin_key TEXT');
  }
  return db;
}

module.exports = { openDb, DEFAULT_PATH };
