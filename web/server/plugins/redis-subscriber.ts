// One dedicated subscriber connection per instance (a connection in subscribe
// mode can't run normal commands). Used by:
//   use case 8 — Feature Flags: `flags:changed` invalidates the local flag cache
//   use case 9 — Pub/Sub:      `chat:*` messages are fanned out to SSE clients
export default defineNitroPlugin((nitro) => {
  const sub = newRedisConnection(`subscriber-${instanceName()}`)
  const bus = useBus()

  sub.subscribe(FLAGS_CHANNEL).catch((e) => console.error('[subscriber] subscribe failed', e))
  sub.psubscribe('chat:*').catch((e) => console.error('[subscriber] psubscribe failed', e))

  sub.on('message', (channel, message) => {
    if (channel === FLAGS_CHANNEL) {
      invalidateLocalFlags(message)
      bus.emit('flags', message)
    }
  })

  sub.on('pmessage', (_pattern, channel, message) => {
    bus.emit('chat', { room: channel.slice('chat:'.length), message })
  })

  nitro.hooks.hook('close', () => {
    sub.disconnect()
  })
})
