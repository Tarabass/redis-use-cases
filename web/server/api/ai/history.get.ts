export default defineEventHandler(async (event) => {
  const id = String(getQuery(event).conversationId ?? '')
  const { redis, trace } = useTracedRedis()
  const [messages, meta, ttl] = await Promise.all([
    redis.lrange(convMessagesKey(id), 0, -1),
    redis.hgetall(convMetaKey(id)),
    redis.ttl(convMessagesKey(id)),
  ])
  const recent = await redis.zrevrange(CONVS_INDEX, 0, 9, 'WITHSCORES')
  const conversations: { id: string; lastActive: number }[] = []
  for (let i = 0; i < recent.length; i += 2) conversations.push({ id: recent[i]!, lastActive: Number(recent[i + 1]) })
  return {
    messages: messages.map((m) => JSON.parse(m) as StoredMessage),
    meta,
    ttl,
    window: WINDOW,
    maxStored: MAX_STORED,
    aiEnabled: Boolean(useRuntimeConfig().anthropicApiKey),
    conversations,
    trace,
  }
})
