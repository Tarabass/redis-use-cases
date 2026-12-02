// Use case 4 — Job Queues: the consumer side.
//
// Each replica of this container is one consumer in the consumer group
// `report-workers` on the stream `queue:reports`. Redis hands every entry to
// exactly one consumer. A job is only removed from the group's Pending Entries
// List (PEL) when the worker XACKs it, so a crashed worker loses nothing:
// another worker XAUTOCLAIMs entries that stayed pending for too long.
import os from 'node:os'
import Redis from 'ioredis'
import pg from 'pg'

const STREAM = 'queue:reports'
const GROUP = 'report-workers'
const DEAD = 'queue:reports:dead'
const STATS = 'jobs:stats'
const HEARTBEATS = 'workers:heartbeat'
const MAX_ATTEMPTS = 3
const CLAIM_IDLE_MS = 5_000 // pending longer than this => assume the worker died / failed

const consumer = `worker-${os.hostname()}`
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379'
// Blocking commands (XREADGROUP … BLOCK) occupy their connection, so they get their own.
const blocking = new Redis(redisUrl, { connectionName: `${consumer}-blocking` })
const redis = new Redis(redisUrl, { connectionName: consumer })
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v))

const log = (...a) => console.log(new Date().toISOString(), consumer, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const toObj = (arr) => Object.fromEntries(arr.reduce((acc, v, i) => (i % 2 ? acc[acc.length - 1].push(v) : acc.push([v]), acc), []))

async function ensureGroup() {
  try {
    await redis.xgroup('CREATE', STREAM, GROUP, '0', 'MKSTREAM')
    log('created consumer group')
  } catch (e) {
    if (!String(e.message).includes('BUSYGROUP')) throw e
  }
}

async function buildStatement(customerId) {
  const { rows } = await db.query(
    `SELECT c.name, c.country,
            count(o.id)::int              AS orders,
            coalesce(sum(o.total), 0)     AS spent,
            max(o.created_at)             AS last_order
     FROM customers c
     LEFT JOIN orders o ON o.customer_id = c.id AND o.status NOT IN ('cancelled','refunded')
     WHERE c.id = $1
     GROUP BY c.id`,
    [customerId],
  )
  return rows[0] ?? null
}

async function handle(entryId, fields) {
  const { jobId, customerId, failRate } = fields
  const key = `job:${jobId}`
  const started = Date.now()
  const attempts = await redis.hincrby(key, 'attempts', 1)
  await redis.hset(key, { status: 'processing', worker: consumer, startedAt: started })

  try {
    await sleep(400 + Math.random() * 1200) // pretend this is expensive
    if (Math.random() < Number(failRate ?? 0)) throw new Error('simulated failure')
    const result = await buildStatement(Number(customerId))
    await redis
      .multi()
      .hset(key, { status: 'done', result: JSON.stringify(result), finishedAt: Date.now(), durationMs: Date.now() - started })
      .xack(STREAM, GROUP, entryId) // done: remove from the pending list
      .hincrby(STATS, 'done', 1)
      .exec()
    log('done', jobId, `attempt ${attempts}`)
  } catch (err) {
    if (attempts >= MAX_ATTEMPTS) {
      // Give up: park it in a dead-letter stream for inspection, then ACK.
      await redis
        .multi()
        .xadd(DEAD, 'MAXLEN', '~', 1000, '*', 'jobId', jobId, 'entryId', entryId, 'error', err.message, 'attempts', attempts)
        .xack(STREAM, GROUP, entryId)
        .hset(key, { status: 'dead', error: err.message, finishedAt: Date.now() })
        .hincrby(STATS, 'dead', 1)
        .exec()
      log('dead-lettered', jobId, err.message)
    } else {
      // Not ACKed: it stays pending and will be XAUTOCLAIMed for a retry.
      await redis.multi().hset(key, { status: 'retrying', error: err.message }).hincrby(STATS, 'retried', 1).exec()
      log('failed, will retry', jobId, err.message)
    }
  }
}

let running = true
async function heartbeat() {
  while (running) {
    await redis.zadd(HEARTBEATS, Date.now(), consumer).catch(() => {})
    await redis.zremrangebyscore(HEARTBEATS, '-inf', Date.now() - 60_000).catch(() => {})
    await sleep(2_000)
  }
}

async function main() {
  await ensureGroup()
  heartbeat()
  log('waiting for jobs')
  while (running) {
    try {
      // 1. Recover jobs another worker failed on (or died with).
      const [, claimed] = await redis.xautoclaim(STREAM, GROUP, consumer, CLAIM_IDLE_MS, '0-0', 'COUNT', 5)
      for (const [id, fields] of claimed) {
        if (fields) await handle(id, toObj(fields))
      }
      // 2. Read new jobs; BLOCK waits up to 2 s instead of busy-polling.
      const res = await blocking.xreadgroup('GROUP', GROUP, consumer, 'COUNT', 1, 'BLOCK', 2_000, 'STREAMS', STREAM, '>')
      if (!res) continue
      for (const [, entries] of res) {
        for (const [id, fields] of entries) await handle(id, toObj(fields))
      }
    } catch (err) {
      if (String(err.message).includes('NOGROUP')) await ensureGroup()
      else log('error', err.message)
      await sleep(1_000)
    }
  }
}

async function shutdown() {
  log('shutting down')
  running = false
  await redis.zrem(HEARTBEATS, consumer).catch(() => {})
  blocking.disconnect()
  redis.disconnect()
  await db.end()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

main()
