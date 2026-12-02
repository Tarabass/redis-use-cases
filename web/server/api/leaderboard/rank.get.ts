// "What is my rank?" — ZREVRANK is O(log n). The SQL equivalent has to aggregate
// and rank every customer first.
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const id = Number(q.customerId ?? 1)
  const { redis, trace } = useTracedRedis()

  const t0 = performance.now()
  const [rank, score] = await Promise.all([redis.zrevrank(BOARD, String(id)), redis.zscore(BOARD, String(id))])
  if (rank === null) return { found: false, trace }
  // Neighbours: two above, two below.
  const from = Math.max(0, rank - 2)
  const around = withScores(await redis.zrevrange(BOARD, from, rank + 2, 'WITHSCORES'), from + 1)
  const names = await redis.hmget(BOARD_NAMES, ...around.map((e) => String(e.id)))
  const redisMs = ms(t0)

  let sql: { ms: number; rank: number } | null = null
  if (q.sql === '1') {
    const t1 = performance.now()
    const { rows } = await usePg().query(RANK_SQL, [id])
    sql = { ms: ms(t1), rank: Number(rows[0]?.rank) }
  }

  return {
    found: true,
    customerId: id,
    rank: rank + 1,
    score: Number(score),
    around: around.map((e, i) => ({ ...e, name: names[i] })),
    redisMs,
    sql,
    trace,
  }
})
