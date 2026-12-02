// "Forget me": delete a conversation's memory.
export default defineEventHandler(async (event) => {
  const id = String(getQuery(event).conversationId ?? '')
  const { redis, trace } = useTracedRedis()
  const deleted = await redis.del(convMessagesKey(id), convMetaKey(id))
  await redis.zrem(CONVS_INDEX, id)
  return { deleted, trace }
})
