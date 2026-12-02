// Use case 2 — Distributed Locks.
//
// A flash sale with 10 items in stock. The "buy" critical section is a classic
// read-modify-write: read stock, do some work (payment check, ~40 ms), write
// stock - 1. Two instances (web-a, web-b) run it concurrently.
//
//   mode=none  -> no lock: concurrent buyers read the same stock => oversold
//   mode=redis -> SET lock:flash-sale:1 <token> NX PX 5000 around the section
//
// (Inside one PostgreSQL database you could also use SELECT … FOR UPDATE. A Redis
// lock is for when the critical section spans systems: a payment provider, a
// file, an external API, a job that must run on only one instance.)

const SALE_ID = 1
const LOCK_KEY = `lock:flash-sale:${SALE_ID}`

export default defineEventHandler(async (event) => {
  const mode = getQuery(event).mode === 'redis' ? 'redis' : 'none'
  const { redis, trace } = useTracedRedis()
  const db = usePg()
  const t0 = performance.now()

  let lock: { token: string; attempts: number } | null = null
  if (mode === 'redis') {
    lock = await acquireLock(redis, LOCK_KEY, { ttlMs: 5_000, waitMs: 10_000, retryMs: 20 })
    if (!lock) throw createError({ statusCode: 409, message: 'Could not acquire lock' })
    // Fencing token: a strictly increasing number per lock grant. Downstream
    // systems can reject writes carrying an older token (see docs).
    const fence = await redis.incr(`${LOCK_KEY}:fence`)
    trace.push({ cmd: `(lock acquired after ${lock.attempts} attempt(s), fencing token ${fence})`, ms: 0 })
  }

  try {
    // --- critical section ------------------------------------------------
    const { rows } = await db.query('SELECT stock FROM flash_sales WHERE id = $1', [SALE_ID])
    const stock: number = rows[0].stock
    await sleep(30 + Math.random() * 20) // "check payment" — widens the race window
    if (stock <= 0) {
      return { instance: instanceName(), mode, bought: false, reason: 'sold out', stockSeen: stock, ms: ms(t0), trace }
    }
    await db.query('UPDATE flash_sales SET stock = $2 WHERE id = $1', [SALE_ID, stock - 1])
    await db.query('INSERT INTO flash_sale_orders (sale_id, instance, mode) VALUES ($1, $2, $3)', [SALE_ID, instanceName(), mode])
    // ---------------------------------------------------------------------
    return { instance: instanceName(), mode, bought: true, stockSeen: stock, ms: ms(t0), lockAttempts: lock?.attempts, trace }
  } finally {
    if (lock) await releaseLock(redis, LOCK_KEY, lock.token)
  }
})
