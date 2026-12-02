// Reads the session from Redis and slides its expiry forward.
export default defineEventHandler(async (event) => {
  const sid = getSessionId(event)
  const { redis, trace } = useTracedRedis()
  if (!sid) return { instance: instanceName(), session: null, trace }

  const key = sessionKey(sid)
  const session = await redis.hgetall(key)
  if (Object.keys(session).length === 0) {
    // Expired (TTL ran out) or logged out elsewhere.
    deleteCookie(event, SESSION_COOKIE, { path: '/' })
    return { instance: instanceName(), session: null, expired: true, trace }
  }

  // Sliding expiration: every request resets the idle timer.
  const res = (await redis.multi().hincrby(key, 'requests', 1).expire(key, SESSION_TTL).ttl(key).exec())!
  const requests = res[0]![1] as number
  const ttl = res[2]![1] as number

  return {
    instance: instanceName(),
    sessionKey: key,
    session: { ...session, requests, cart: JSON.parse(session.cart ?? '[]') },
    ttl,
    trace,
  }
})
