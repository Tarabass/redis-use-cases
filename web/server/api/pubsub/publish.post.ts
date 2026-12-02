// Use case 9 — Pub/Sub Messaging: publish a chat message to channel chat:<room>.
// Every instance has a subscriber; each pushes the message to its own browsers
// over Server-Sent Events. Fire-and-forget: nobody listening = message gone.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ room?: string; user?: string; text?: string }>(event)
  const room = String(body?.room ?? 'lobby').replace(/[^a-z0-9-]/gi, '').slice(0, 32) || 'lobby'
  const text = String(body?.text ?? '').trim().slice(0, 500)
  if (!text) throw createError({ statusCode: 400, message: 'Empty message' })
  const { redis, trace } = useTracedRedis()
  const message = { id: crypto.randomUUID(), user: String(body?.user ?? 'anonymous').slice(0, 32), text, publishedBy: instanceName(), at: Date.now() }
  const receivers = await redis.publish(`chat:${room}`, JSON.stringify(message))
  return { receivers, message, trace }
})
