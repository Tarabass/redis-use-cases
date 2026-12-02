// Update a flag, then PUBLISH the change so every instance drops its local cache.
export default defineEventHandler(async (event) => {
  const name = getRouterParam(event, 'name')!
  const body = await readBody<{ enabled?: boolean; rollout?: number; allow?: (string | number)[] }>(event)
  const { redis, trace } = useTracedRedis()
  if (!(await redis.sismember(FLAGS_INDEX, name))) throw createError({ statusCode: 404, message: 'Unknown flag' })

  const fields: Record<string, string | number> = { updatedAt: new Date().toISOString(), updatedBy: instanceName() }
  if (typeof body?.enabled === 'boolean') fields.enabled = body.enabled ? 1 : 0
  if (body?.rollout !== undefined) fields.rollout = Math.min(100, Math.max(0, Math.round(Number(body.rollout))))

  const tx = redis.multi().hset(flagKey(name), fields)
  if (Array.isArray(body?.allow)) {
    tx.del(allowKey(name))
    const ids = body.allow.map(String).filter((s) => /^\d+$/.test(s))
    if (ids.length) tx.sadd(allowKey(name), ...ids)
  }
  await tx.exec()

  // PUBLISH returns how many subscribers received it (= number of running instances).
  const receivers = await redis.publish(FLAGS_CHANNEL, name)
  return { ok: true, receivers, trace }
})
