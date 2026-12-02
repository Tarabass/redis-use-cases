// Clears the demo queue (stream, dead letters, job hashes, stats).
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const recent = await redis.lrange(RECENT_JOBS, 0, -1)
  await redis.del(JOB_STREAM, DEAD_STREAM, RECENT_JOBS, JOB_STATS, ...recent.map(jobKey))
  return { ok: true, trace }
})
