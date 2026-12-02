import { randomUUID } from 'node:crypto'

// Producer side: XADD a job to a Redis Stream. Workers in a consumer group
// share the stream; each entry is delivered to exactly one worker.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ count?: number; failRate?: number }>(event)
  const count = Math.min(Math.max(Number(body?.count ?? 1), 1), 200)
  const failRate = Math.min(Math.max(Number(body?.failRate ?? 0), 0), 1)
  const { redis, trace } = useTracedRedis()

  // Idempotent group creation; MKSTREAM creates the stream if needed.
  try {
    await redis.xgroup('CREATE', JOB_STREAM, JOB_GROUP, '0', 'MKSTREAM')
  } catch (e: any) {
    if (!String(e?.message).includes('BUSYGROUP')) throw e
  }

  const { rows } = await usePg().query(
    'SELECT id FROM customers WHERE id = ANY($1::int[])',
    [Array.from({ length: count }, () => 1 + Math.floor(Math.random() * 300_000))],
  )
  const customerIds = rows.length ? rows.map((r) => r.id) : [1]

  const pipe = redis.pipeline()
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    const id = randomUUID().slice(0, 8)
    ids.push(id)
    const customerId = customerIds[i % customerIds.length]
    // The job's state lives in a hash with a TTL; the stream only carries the work item.
    pipe.hset(jobKey(id), { id, type: 'customer-statement', customerId, status: 'queued', attempts: 0, enqueuedBy: instanceName(), enqueuedAt: Date.now() })
    pipe.expire(jobKey(id), 3600)
    // MAXLEN ~ caps memory: old, acknowledged entries are trimmed approximately.
    pipe.xadd(JOB_STREAM, 'MAXLEN', '~', 10_000, '*', 'jobId', id, 'customerId', customerId, 'failRate', failRate)
    pipe.lpush(RECENT_JOBS, id)
  }
  pipe.ltrim(RECENT_JOBS, 0, 49)
  await pipe.exec()
  return { enqueued: ids.length, ids, trace }
})
