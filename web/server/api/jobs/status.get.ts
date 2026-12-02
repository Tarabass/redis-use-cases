// Queue dashboard: recent jobs, stream length, pending entries, consumers, dead letters.
const pairs = (arr: unknown[]) => {
  const o: Record<string, unknown> = {}
  for (let i = 0; i < arr.length; i += 2) o[String(arr[i])] = arr[i + 1]
  return o
}

export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const recent = await redis.lrange(RECENT_JOBS, 0, 24)

  const pipe = redis.pipeline()
  for (const id of recent) pipe.hgetall(jobKey(id))
  pipe.xlen(JOB_STREAM)
  pipe.xlen(DEAD_STREAM)
  pipe.hgetall(JOB_STATS)
  pipe.zrangebyscore(WORKER_HEARTBEATS, Date.now() - 10_000, '+inf')
  const out = (await pipe.exec()) ?? []
  const jobs = out.slice(0, recent.length).map(([, v]) => v as Record<string, string>).filter((j) => j && j.id)
  const [streamLength, deadLetters, stats, workers] = out.slice(recent.length).map(([, v]) => v)

  let pending: { count: number; consumers: { name: string; pending: number }[] } = { count: 0, consumers: [] }
  let consumers: { name: string; pending: number; idleMs: number }[] = []
  try {
    // XPENDING summary: delivered to a worker but not yet XACKed.
    const [count, , , perConsumer] = (await redis.xpending(JOB_STREAM, JOB_GROUP)) as [number, string, string, [string, string][] | null]
    pending = { count, consumers: (perConsumer ?? []).map(([name, n]) => ({ name, pending: Number(n) })) }
    const info = (await redis.xinfo('CONSUMERS', JOB_STREAM, JOB_GROUP)) as unknown[][]
    consumers = info.map((c) => {
      const o = pairs(c)
      return { name: String(o.name), pending: Number(o.pending), idleMs: Number(o.idle) }
    })
  } catch {
    // Stream / group doesn't exist yet.
  }

  return {
    jobs,
    streamLength,
    deadLetters,
    stats: stats ?? {},
    workers,
    pending,
    consumers,
    trace,
  }
})
