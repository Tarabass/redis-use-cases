// Adds a random product to the cart stored inside the session hash.
export default defineEventHandler(async (event) => {
  const sid = getSessionId(event)
  if (!sid) throw createError({ statusCode: 401, message: 'Not logged in' })
  const { redis, trace } = useTracedRedis()
  const key = sessionKey(sid)
  const raw = await redis.hget(key, 'cart')
  if (raw === null) throw createError({ statusCode: 401, message: 'Session expired' })

  const { rows } = await usePg().query('SELECT id, name, price FROM products WHERE id = (SELECT 1 + floor(random() * max(id))::int FROM products)')
  const cart = JSON.parse(raw)
  cart.push(rows[0])
  await redis.hset(key, 'cart', JSON.stringify(cart))
  return { instance: instanceName(), cart, trace }
})
