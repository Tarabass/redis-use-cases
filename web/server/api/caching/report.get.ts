// Use case 1 — API Response Caching (cache-aside + stampede protection).
//
//   GET /api/caching/report?category=Electronics            -> cache-aside via Redis
//   GET /api/caching/report?category=Electronics&mode=db    -> always PostgreSQL
//
// On a miss only ONE caller recomputes (it holds a short lock); concurrent
// callers wait for the value instead of all hammering PostgreSQL.

const REPORT_SQL = `
  SELECT to_char(date_trunc('month', o.created_at), 'YYYY-MM') AS month,
         count(*)::int                                       AS lines,
         round(sum(oi.quantity * oi.unit_price))::bigint     AS revenue
  FROM order_items oi
  JOIN products p ON p.id = oi.product_id
  JOIN orders   o ON o.id = oi.order_id
  WHERE p.category = $1
    AND o.status NOT IN ('cancelled', 'refunded')
  GROUP BY 1
  ORDER BY 1`

export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const category = String(q.category ?? 'Electronics')
  if (!CATEGORIES.includes(category)) throw createError({ statusCode: 400, message: 'Unknown category' })
  const mode = q.mode === 'db' ? 'db' : 'cache'

  const { redis, trace } = useTracedRedis()
  const key = reportKey(category)
  const t0 = performance.now()

  const queryDb = async () => {
    const tq = performance.now()
    const { rows } = await usePg().query(REPORT_SQL, [category])
    const dbMs = ms(tq)
    await redis.incr('cache:stats:db_queries')
    return { rows, dbMs }
  }

  if (mode === 'db') {
    const { rows, dbMs } = await queryDb()
    return { instance: instanceName(), category, source: 'postgres', ms: ms(t0), dbMs, ttl: null, rows, trace }
  }

  // 1. Try the cache.
  const cached = await redis.get(key)
  if (cached) {
    await redis.incr('cache:stats:hits')
    const ttl = await redis.ttl(key)
    return { instance: instanceName(), category, source: 'redis', ms: ms(t0), ttl, rows: JSON.parse(cached), trace }
  }
  await redis.incr('cache:stats:misses')

  // 2. Miss: only one caller may rebuild (stampede / dog-pile protection).
  const lockKey = `lock:${key}`
  const lock = await acquireLock(redis, lockKey, { ttlMs: 15_000 })
  if (lock) {
    try {
      const { rows, dbMs } = await queryDb()
      await redis.set(key, JSON.stringify(rows), 'EX', CACHE_TTL)
      return { instance: instanceName(), category, source: 'postgres', ms: ms(t0), dbMs, ttl: CACHE_TTL, rows, trace }
    } finally {
      await releaseLock(redis, lockKey, lock.token)
    }
  }

  // 3. Someone else is rebuilding: poll the cache instead of querying PostgreSQL.
  const deadline = Date.now() + 15_000
  let polls = 0
  while (Date.now() < deadline) {
    await sleep(50)
    polls++
    const value = await useRedis().get(key) // untraced: polling would flood the trace
    if (value) {
      trace.push({ cmd: `GET ${key}  (polled ${polls}× while another request rebuilt it)`, ms: 0 })
      return { instance: instanceName(), category, source: 'redis-after-wait', ms: ms(t0), ttl: CACHE_TTL, rows: JSON.parse(value), trace }
    }
  }
  throw createError({ statusCode: 504, message: 'Timed out waiting for the cache to be rebuilt' })
})
