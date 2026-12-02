// Lists active sessions (SCAN over session:*) — what an admin "who is online" view does.
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  // SCAN walks the keyspace in small steps without blocking Redis (unlike KEYS).
  const keys: string[] = []
  let cursor = '0'
  do {
    const [next, batch] = await useRedis().scan(cursor, 'MATCH', 'session:*', 'COUNT', 1000)
    cursor = next
    keys.push(...batch)
  } while (cursor !== '0')
  trace.push({ cmd: `SCAN … MATCH session:* COUNT 1000  (until cursor 0 → ${keys.length} keys)`, ms: 0 })

  const shown = keys.slice(0, 20)
  const pipe = redis.pipeline()
  for (const k of shown) pipe.hmget(k, 'name', 'loginInstance', 'requests').ttl(k)
  const out = (await pipe.exec()) ?? []
  const sessions = shown.map((key, i) => {
    const [name, loginInstance, requests] = out[i * 2]![1] as string[]
    return { key: key.slice(0, 20) + '…', name, loginInstance, requests: Number(requests), ttl: out[i * 2 + 1]![1] as number }
  })
  return { count: keys.length, sessions, trace }
})
