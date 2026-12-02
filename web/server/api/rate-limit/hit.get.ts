// A rate-limited endpoint. Returns 429 + Retry-After when the client is over budget,
// otherwise does the "real work" (a product search in PostgreSQL).
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const algo = (['fixed', 'sliding', 'token'].includes(String(q.algo)) ? q.algo : 'fixed') as Algo
  const client = String(q.client ?? getRequestIP(event, { xForwardedFor: true }) ?? 'anonymous').slice(0, 64)
  const { redis, trace } = useTracedRedis()

  const d = await checkRateLimit(redis, algo, client)
  setResponseHeader(event, 'X-RateLimit-Limit', LIMIT)
  setResponseHeader(event, 'X-RateLimit-Remaining', d.remaining)
  const base = { instance: instanceName(), algo, at: Date.now(), ...d, trace }
  if (!d.allowed) {
    setResponseStatus(event, 429)
    setResponseHeader(event, 'Retry-After', Math.ceil(d.retryAfterMs / 1000))
    return base
  }
  const { rows } = await usePg().query('SELECT id, name, price FROM products WHERE id = (SELECT 1 + floor(random() * max(id))::int FROM products)')
  return { ...base, product: rows[0] }
})
