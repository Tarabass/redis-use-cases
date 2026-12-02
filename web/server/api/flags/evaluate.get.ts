// Evaluates every flag for customers 1..N using this instance's local cache.
export default defineEventHandler(async (event) => {
  const n = Math.min(Math.max(Number(getQuery(event).users ?? 12), 1), 50)
  const { redis, trace } = useTracedRedis()
  const t0 = performance.now()
  const { flags, fromCache } = await getFlagsCached(redis)
  const users = Array.from({ length: n }, (_, i) => String(i + 1))
  const matrix = users.map((u) => ({
    userId: u,
    flags: Object.fromEntries(flags.map((f) => [f.name, evaluate(f, u)])),
  }))
  return {
    instance: instanceName(),
    fromCache,
    evalMs: ms(t0),
    flags: flags.map((f) => f.name),
    matrix,
    trace: fromCache ? [{ cmd: '(no Redis call — served from the local in-memory cache)', ms: 0 }] : trace,
  }
})
