/**
 * Fires `count` concurrent requests at the web instances, round-robin, from the
 * server side. Used to create real contention between web-a and web-b (two
 * processes, one Redis) for the locks, caching and rate-limit demos.
 */
export async function fanOut<T>(count: number, path: string, init: { method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string> } = {}) {
  const list = peers()
  const started = performance.now()
  const results = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const peer = list[i % list.length]!
      const t0 = performance.now()
      try {
        const data = await $fetch<T>(peer.url + path, { method: init.method ?? 'GET', body: init.body as any, headers: init.headers })
        return { i, via: peer.name, ok: true as const, ms: ms(t0), data }
      } catch (e: any) {
        return { i, via: peer.name, ok: false as const, ms: ms(t0), status: e?.statusCode ?? 0, error: e?.data?.message ?? e?.message ?? 'error', data: e?.data?.data as T | undefined }
      }
    }),
  )
  return { totalMs: ms(started), results }
}
