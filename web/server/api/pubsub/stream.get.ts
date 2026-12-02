// Server-Sent Events stream for one room. The browser keeps this connection open;
// messages arrive from Redis via the instance's subscriber (see plugins/redis-subscriber.ts).
export default defineEventHandler(async (event) => {
  const room = String(getQuery(event).room ?? 'lobby')
  const stream = createEventStream(event)
  const bus = useBus()

  const onChat = ({ room: r, message }: { room: string; message: string }) => {
    if (r !== room) return
    const m = JSON.parse(message)
    stream.push(JSON.stringify({ ...m, deliveredBy: instanceName(), receivedAt: Date.now() }))
  }
  const onFlags = (flag: string) => {
    stream.push({ event: 'flags', data: JSON.stringify({ flag, instance: instanceName() }) })
  }
  bus.on('chat', onChat)
  bus.on('flags', onFlags)
  const keepAlive = setInterval(() => stream.push({ event: 'ping', data: String(Date.now()) }), 15_000)

  stream.onClosed(async () => {
    clearInterval(keepAlive)
    bus.off('chat', onChat)
    bus.off('flags', onFlags)
    await stream.close()
  })

  // Don't await: the write only completes once send() has started streaming.
  void stream.push({ event: 'hello', data: JSON.stringify({ instance: instanceName(), room }) })
  return stream.send()
})
