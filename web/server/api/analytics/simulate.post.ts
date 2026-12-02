// Use case 6 — Real-Time Analytics: ingest a batch of page-view events.
// Each event updates several pre-aggregated structures in one pipeline:
//   per-second counter (INCRBY), unique visitors (HyperLogLog PFADD),
//   top products (sorted set ZINCRBY), views per country (hash HINCRBY),
//   daily active customers (bitmap SETBIT).
const COUNTRIES = ['NL', 'BE', 'DE', 'FR', 'GB', 'ES', 'IT', 'PL']

export default defineEventHandler(async (event) => {
  const body = await readBody<{ events?: number }>(event)
  const n = Math.min(Math.max(Number(body?.events ?? 100), 1), 5000)
  const { redis, trace } = useTracedRedis()

  const now = Date.now()
  const sec = Math.floor(now / 1000)
  const k = analyticsKeys(now)

  // Skewed random data: a few hot products, many returning visitors.
  const visitors: string[] = []
  const products = new Map<number, number>()
  const countries = new Map<string, number>()
  const customers: number[] = []
  for (let i = 0; i < n; i++) {
    const customerId = 1 + Math.floor(Math.pow(Math.random(), 2) * 300_000)
    const productId = 1 + Math.floor(Math.pow(Math.random(), 4) * 10_000)
    const country = COUNTRIES[Math.floor(Math.pow(Math.random(), 1.5) * COUNTRIES.length)]!
    visitors.push(String(customerId))
    customers.push(customerId)
    products.set(productId, (products.get(productId) ?? 0) + 1)
    countries.set(country, (countries.get(country) ?? 0) + 1)
  }

  const pipe = redis.pipeline()
  pipe.incrby(k.views(sec), n).expire(k.views(sec), 3600)
  pipe.pfadd(k.uniques(sec), ...visitors).expire(k.uniques(sec), 3600)
  pipe.pfadd(k.uniquesDay, ...visitors).expire(k.uniquesDay, 2 * 86400)
  // Exact counterpart of the HLL, only to compare accuracy and memory.
  pipe.sadd(k.uniquesDayExact, ...visitors).expire(k.uniquesDayExact, 2 * 86400)
  for (const [pid, c] of products) pipe.zincrby(k.topProducts, c, pid)
  pipe.expire(k.topProducts, 2 * 3600)
  for (const [cc, c] of countries) pipe.hincrby(k.countries, cc, c)
  pipe.expire(k.countries, 2 * 3600)
  for (const id of customers) pipe.setbit(k.dau, id, 1)
  pipe.expire(k.dau, 2 * 86400)
  pipe.incrby(k.total, n)
  await pipe.exec()

  return { ingested: n, trace }
})
