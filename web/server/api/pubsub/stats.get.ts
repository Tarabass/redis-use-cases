// Introspection: which channels/patterns have subscribers right now.
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const channels = (await redis.pubsub('CHANNELS')) as string[]
  const numpat = (await redis.pubsub('NUMPAT')) as unknown as number
  const numsub = channels.length ? ((await redis.pubsub('NUMSUB', ...channels)) as (string | number)[]) : []
  const subs: Record<string, number> = {}
  for (let i = 0; i < numsub.length; i += 2) subs[String(numsub[i])] = Number(numsub[i + 1])
  return { channels: subs, patternSubscriptions: numpat, trace }
})
