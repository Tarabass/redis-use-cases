// (Re)builds the leaderboard from PostgreSQL, the source of truth.
// Redis holds a derived, always-sorted view; this is how you seed it or repair it.
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const t0 = performance.now()
  const { rows } = await usePg().query(`
    SELECT o.customer_id AS id, c.name, round(sum(o.total), 2) AS score
    FROM orders o JOIN customers c ON c.id = o.customer_id
    WHERE o.status NOT IN ('cancelled', 'refunded')
    GROUP BY o.customer_id, c.name`)
  const pgMs = ms(t0)

  const t1 = performance.now()
  const tmp = `${BOARD}:building`
  await redis.del(tmp, `${BOARD_NAMES}:building`)
  const CHUNK = 5000
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK)
    const pipe = redis.pipeline()
    pipe.zadd(tmp, ...slice.flatMap((r) => [r.score, r.id]))
    pipe.hset(`${BOARD_NAMES}:building`, Object.fromEntries(slice.map((r) => [r.id, r.name])))
    await pipe.exec()
  }
  // Build under a temporary key, then RENAME atomically: readers never see a half-built board.
  await redis.multi().rename(tmp, BOARD).rename(`${BOARD_NAMES}:building`, BOARD_NAMES).exec()
  return { members: rows.length, pgMs, redisMs: ms(t1), trace: trace.length > 12 ? [...trace.slice(0, 6), { cmd: `… ${trace.length - 8} more pipelines`, ms: 0 }, ...trace.slice(-2)] : trace }
})
