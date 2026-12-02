// Invalidate one category (or all) — what you'd call after writing new orders.
export default defineEventHandler(async (event) => {
  const category = getQuery(event).category as string | undefined
  const { redis, trace } = useTracedRedis()
  let deleted = 0
  if (category) {
    deleted = await redis.del(reportKey(category))
  } else {
    // SCAN, never KEYS, in production: KEYS blocks Redis while it walks every key.
    let cursor = '0'
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', 'cache:report:*', 'COUNT', 100)
      cursor = next
      if (keys.length) deleted += await redis.del(...keys)
    } while (cursor !== '0')
  }
  return { deleted, trace }
})
