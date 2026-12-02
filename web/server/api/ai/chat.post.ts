import Anthropic from '@anthropic-ai/sdk'

// One chat turn: store the user message, load the window, call the model,
// store the reply. All history lives in Redis, so any instance can serve the
// next turn and the conversation survives restarts of the web containers.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ conversationId?: string; message?: string }>(event)
  const id = String(body?.conversationId ?? '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40)
  const text = String(body?.message ?? '').trim().slice(0, 4000)
  if (!id || !text) throw createError({ statusCode: 400, message: 'conversationId and message are required' })

  const { redis, trace } = useTracedRedis()
  const listKey = convMessagesKey(id)
  const metaKey = convMetaKey(id)
  const now = Date.now()

  // 1. Append the user message (RPUSH = chronological order).
  const userMsg: StoredMessage = { role: 'user', content: text, ts: now }
  await redis.multi().rpush(listKey, JSON.stringify(userMsg)).hsetnx(metaKey, 'createdAt', now).exec()

  // 2. Load the sliding window: the last WINDOW messages (negative indexes = from the end).
  let window = (await redis.lrange(listKey, -WINDOW, -1)).map((s) => JSON.parse(s) as StoredMessage)
  // The API requires the first message to be from the user.
  while (window.length && window[0]!.role !== 'user') window = window.slice(1)

  // 3. Ask the model.
  let reply: Reply
  try {
    reply = await generateReply(window)
  } catch (e) {
    // Roll back the user message so history stays consistent with what the model saw.
    await redis.rpop(listKey)
    if (e instanceof Anthropic.AuthenticationError) throw createError({ statusCode: 502, message: 'Invalid ANTHROPIC_API_KEY' })
    if (e instanceof Anthropic.RateLimitError) throw createError({ statusCode: 429, message: 'Claude API rate limit — try again shortly' })
    if (e instanceof Anthropic.APIError) throw createError({ statusCode: 502, message: `Claude API error ${e.status}: ${e.message}` })
    throw e
  }

  // 4. Store the reply, cap the history, refresh TTLs, update stats — one round trip.
  const assistantMsg: StoredMessage = { role: 'assistant', content: reply.text, ts: Date.now() }
  const res = await redis
    .multi()
    .rpush(listKey, JSON.stringify(assistantMsg))
    .ltrim(listKey, -MAX_STORED, -1)
    .hincrby(metaKey, 'turns', 1)
    .hincrby(metaKey, 'inputTokens', reply.inputTokens)
    .hincrby(metaKey, 'outputTokens', reply.outputTokens)
    .hset(metaKey, 'model', reply.model, 'lastInstance', instanceName())
    .expire(listKey, CONV_TTL)
    .expire(metaKey, CONV_TTL)
    .zadd(CONVS_INDEX, Date.now(), id)
    .llen(listKey)
    .exec()

  return {
    instance: instanceName(),
    reply: assistantMsg,
    mode: reply.mode,
    model: reply.model,
    windowSent: window.length,
    storedMessages: res![res!.length - 1]![1] as number,
    usage: { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens },
    trace,
  }
})
