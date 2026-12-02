import { EventEmitter } from 'node:events'

// In-process event bus. The Redis subscriber plugin (server/plugins/redis-subscriber.ts)
// receives pub/sub messages once per instance and re-emits them here, so any
// number of local SSE connections can listen without opening extra Redis connections.
const bus = new EventEmitter()
bus.setMaxListeners(0)

export function useBus() {
  return bus
}
