// Logout (this session) or logout everywhere (all sessions of this customer).
export default defineEventHandler(async (event) => {
  const everywhere = getQuery(event).everywhere === '1'
  const sid = getSessionId(event)
  const { redis, trace } = useTracedRedis()
  let deleted = 0
  if (sid) {
    const customerId = await redis.hget(sessionKey(sid), 'customerId')
    if (everywhere && customerId) {
      const all = await redis.smembers(userSessionsKey(customerId))
      if (all.length) deleted = await redis.del(...all.map(sessionKey))
      await redis.del(userSessionsKey(customerId))
    } else {
      deleted = await redis.del(sessionKey(sid))
      if (customerId) await redis.srem(userSessionsKey(customerId), sid)
    }
  }
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
  return { deleted, trace }
})
