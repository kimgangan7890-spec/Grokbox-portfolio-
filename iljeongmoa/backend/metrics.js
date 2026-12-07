function record(db, type, eventId) {
  try {
    db.prepare("INSERT INTO metric_events(type, event_id, created_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
      .run(type, eventId);
  } catch {
    // Metrics are best effort and must not interrupt requests.
  }
}

module.exports = { record };
