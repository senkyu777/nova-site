/** Счётчик попыток в памяти: сервер один, после перезапуска счёт начинается заново. */
export function limiter(max, windowMs) {
  const hits = new Map();
  const fresh = (key) => {
    const h = hits.get(key);
    return h && h.until > Date.now() ? h : null;
  };
  setInterval(() => {
    for (const key of hits.keys()) if (!fresh(key)) hits.delete(key);
  }, 60_000).unref();
  return {
    blocked: (key) => (fresh(key)?.count ?? 0) >= max,
    hit(key) {
      const h = fresh(key) ?? { count: 0, until: Date.now() + windowMs };
      h.count++;
      hits.set(key, h);
    },
    clear: (key) => hits.delete(key),
  };
}
