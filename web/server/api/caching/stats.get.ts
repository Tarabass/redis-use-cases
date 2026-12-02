export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const [hits, misses, dbQueries] = await redis.mget('cache:stats:hits', 'cache:stats:misses', 'cache:stats:db_queries')
  const pipe = redis.pipeline()
  for (const c of CATEGORIES) pipe.ttl(reportKey(c))
  const ttls = (await pipe.exec())!.map(([, v]) => v as number)
  return {
    hits: Number(hits ?? 0),
    misses: Number(misses ?? 0),
    dbQueries: Number(dbQueries ?? 0),
    keys: CATEGORIES.map((c, i) => ({ category: c, key: reportKey(c), ttl: ttls[i] })),
    trace,
  }
})
