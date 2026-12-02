// Deletes the cached report, then fires N simultaneous requests at web-a and web-b.
// Without protection all N would query PostgreSQL; with the rebuild lock only one does.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ category?: string; requests?: number }>(event)
  const category = body?.category && CATEGORIES.includes(body.category) ? body.category : 'Electronics'
  const n = Math.min(Math.max(Number(body?.requests ?? 20), 1), 100)

  const redis = useRedis()
  await redis.del(reportKey(category))
  const before = Number((await redis.get('cache:stats:db_queries')) ?? 0)

  const { totalMs, results } = await fanOut<{ source: string; ms: number; instance: string }>(
    n,
    `/api/caching/report?category=${encodeURIComponent(category)}`,
  )
  const after = Number((await redis.get('cache:stats:db_queries')) ?? 0)

  return {
    category,
    requests: n,
    totalMs,
    dbQueries: after - before,
    results: results.map((r) => ({ via: r.via, ok: r.ok, ms: r.ms, source: r.ok ? r.data.source : 'error' })),
  }
})
