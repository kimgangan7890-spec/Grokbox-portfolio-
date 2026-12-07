function createRateLimiter({ windowMs, max }) {
  if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isInteger(max) || max < 1) {
    throw new TypeError('windowMs must be positive and max must be a positive integer');
  }
  const windows = new Map();
  let nextCleanup = 0;

  return (req, res, next) => {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [key, entry] of windows) {
        if (entry.expiresAt <= now) windows.delete(key);
      }
      nextCleanup = now + windowMs;
    }
    let entry = windows.get(req.ip);
    if (!entry || entry.expiresAt <= now) {
      entry = { count: 0, expiresAt: now + windowMs };
      windows.set(req.ip, entry);
    }
    if (entry.count >= max) {
      res.set('Retry-After', String(Math.ceil((entry.expiresAt - now) / 1000)));
      return res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' });
    }
    entry.count += 1;
    next();
  };
}

module.exports = { createRateLimiter };
