// Top N from Redis (ZREVRANGE: O(log n + N)), optionally compared with the same query in SQL.
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const n = Math.min(Math.max(Number(q.n ?? 10), 1), 100)
  const { redis, trace } = useTracedRedis()

  const t0 = performance.now()
  const flat = await redis.zrevrange(BOARD, 0, n - 1, 'WITHSCORES')
  const entries = withScores(flat, 1)
  const names = entries.length ? await redis.hmget(BOARD_NAMES, ...entries.map((e) => String(e.id))) : []
  const members = await redis.zcard(BOARD)
  const redisMs = ms(t0)

  let sql: { ms: number; ids: number[] } | null = null
  if (q.sql === '1') {
    const t1 = performance.now()
    const { rows } = await usePg().query(TOP_SQL, [n])
    sql = { ms: ms(t1), ids: rows.map((r) => r.id) }
  }

  return {
    members,
    redisMs,
    sql,
    top: entries.map((e, i) => ({ ...e, name: names[i] ?? `Customer ${e.id}` })),
    trace,
  }
})
