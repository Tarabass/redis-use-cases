// All flags, read straight from Redis (the admin view).
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const flags = await loadFlags(redis)
  return { flags, trace }
})
