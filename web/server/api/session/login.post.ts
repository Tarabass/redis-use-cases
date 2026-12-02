import { randomBytes } from 'node:crypto'

// Demo login: no password, you "become" a customer from PostgreSQL.
// The session lives in Redis, so web-a and web-b both see it (cookies are
// shared across ports on localhost, the session data is shared via Redis).
export default defineEventHandler(async (event) => {
  const body = await readBody<{ customerId?: number }>(event)
  const db = usePg()
  const { rows } = body?.customerId
    ? await db.query('SELECT id, name, email, country, segment FROM customers WHERE id = $1', [body.customerId])
    : await db.query('SELECT id, name, email, country, segment FROM customers WHERE id = (SELECT 1 + floor(random() * max(id))::int FROM customers)')
  const customer = rows[0]
  if (!customer) throw createError({ statusCode: 404, message: 'Customer not found' })

  const { redis, trace } = useTracedRedis()
  const sid = randomBytes(24).toString('base64url')
  const key = sessionKey(sid)

  await redis
    .multi()
    .hset(key, {
      customerId: customer.id,
      name: customer.name,
      email: customer.email,
      country: customer.country,
      segment: customer.segment,
      loginAt: new Date().toISOString(),
      loginInstance: instanceName(),
      requests: 0,
      cart: '[]',
    })
    .expire(key, SESSION_TTL)
    // Index of a user's sessions, so "log out everywhere" is one SMEMBERS + DEL.
    .sadd(userSessionsKey(customer.id), sid)
    .expire(userSessionsKey(customer.id), SESSION_TTL)
    .exec()

  setCookie(event, SESSION_COOKIE, sid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL })
  return { ok: true, sessionKey: key, customer, trace }
})
