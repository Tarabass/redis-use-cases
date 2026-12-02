<script setup lang="ts">
type Algo = 'fixed' | 'sliding' | 'token'
const algo = ref<Algo>('fixed')
const client = ref(`browser-${Math.random().toString(36).slice(2, 7)}`)
const hits = ref<{ at: number; allowed: boolean; remaining: number; instance: string }[]>([])
const last = ref<any>(null)
const burst = ref<any>(null)
const auto = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

async function hit() {
  const res = await $fetch.raw<any>('/api/rate-limit/hit', { query: { algo: algo.value, client: client.value }, ignoreResponseError: true })
  last.value = { ...res._data, status: res.status, headers: { limit: res.headers.get('x-ratelimit-limit'), remaining: res.headers.get('x-ratelimit-remaining'), retryAfter: res.headers.get('retry-after') } }
  hits.value = [...hits.value, { at: Date.now(), allowed: res.status === 200, remaining: res._data.remaining, instance: res._data.instance }].slice(-60)
}
function toggleAuto() {
  auto.value = !auto.value
  clearInterval(timer)
  if (auto.value) timer = setInterval(hit, 250) // 4 req/s against a budget of 1 req/s
}
async function runBurst() {
  burst.value = await $fetch('/api/rate-limit/burst', { method: 'POST', body: { algo: algo.value, client: `burst-${Date.now()}`, requests: 25 } })
}
watch(algo, () => {
  hits.value = []
  client.value = `browser-${Math.random().toString(36).slice(2, 7)}`
})
onBeforeUnmount(() => clearInterval(timer))

const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 200)
onBeforeUnmount(() => clearInterval(tick))
const desc: Record<Algo, string> = {
  fixed: 'INCR ratelimit:fixed:<client>:<window-start> + PEXPIRE. Cheapest. Allows up to 2× the limit around a window boundary.',
  sliding: 'Sorted set of request timestamps: ZREMRANGEBYSCORE old ones, ZCARD, ZADD — in one Lua script. Exact, but stores one entry per request.',
  token: 'Hash {tokens, ts}: refill 1 token/s up to 10, take one per request — in one Lua script. Allows short bursts, smooth average rate.',
}
</script>

<template>
  <UseCase slug="rate-limiting">
    <template #how>
      <p>
        Budget: <b>10 requests per 10 seconds per client</b>. The counter lives in Redis, not in the app process, so the limit
        holds across every instance. Each check is a single atomic round trip (<code>MULTI</code> or <code>EVAL</code>), so two
        concurrent requests can never both take the last slot. Blocked requests get <code>429</code> with <code>Retry-After</code>.
      </p>
    </template>

    <div class="card">
      <div class="row">
        <label>algorithm
          <select v-model="algo">
            <option value="fixed">Fixed window</option>
            <option value="sliding">Sliding window log</option>
            <option value="token">Token bucket</option>
          </select>
        </label>
        <button class="primary" @click="hit">Send 1 request</button>
        <button :class="{ primary: auto }" @click="toggleAuto">{{ auto ? 'Stop' : 'Send 4 req/s' }}</button>
        <button @click="runBurst">Burst 25 at once (web-a + web-b)</button>
      </div>
      <p class="small muted" style="margin-top: 8px"><code>{{ desc[algo] }}</code></p>
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div class="card">
        <h2>Your requests (client <code>{{ client }}</code>)</h2>
        <div class="timeline">
          <span v-for="h in hits" :key="h.at" class="tick" :class="h.allowed ? 'ok' : 'no'" :style="{ right: Math.min(100, ((now - h.at) / 15000) * 100) + '%' }" :title="`${h.allowed ? '200' : '429'} via ${h.instance}`" />
        </div>
        <div class="legend"><span style="--c: var(--good)">200 allowed</span><span style="--c: var(--bad)">429 blocked</span><span>last 15 s →</span></div>
        <div v-if="last" class="stats">
          <Stat label="status" :value="last.status" :tone="last.status === 200 ? 'good' : 'bad'" />
          <Stat label="X-RateLimit-Remaining" :value="last.headers.remaining" />
          <Stat label="Retry-After" :value="last.headers.retryAfter ? last.headers.retryAfter + ' s' : '—'" />
          <Stat label="instance" :value="last.instance" />
        </div>
        <RedisTrace :trace="last?.trace" />
      </div>
      <div class="card">
        <h2>Burst across instances</h2>
        <p class="muted small">25 simultaneous requests for one fresh client, split over web-a and web-b. Exactly 10 should pass.</p>
        <template v-if="burst">
          <div class="stats">
            <Stat label="allowed" :value="burst.allowed" tone="good" />
            <Stat label="blocked (429)" :value="burst.blocked" tone="bad" />
            <Stat label="algorithm" :value="burst.algo" />
          </div>
          <div class="dots">
            <span v-for="(r, i) in burst.results" :key="i" class="dot" :class="r.status === 200 ? 'good' : 'bad'" :title="`${r.via} · ${r.status}`">{{ r.via.slice(-1) }}</span>
          </div>
        </template>
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.timeline { position: relative; height: 46px; background: var(--panel-2); border-radius: 8px; overflow: hidden; margin: 8px 0; }
.tick { position: absolute; top: 8px; width: 6px; height: 30px; border-radius: 3px; transition: right 0.2s linear; }
.tick.ok { background: var(--good); }
.tick.no { background: var(--bad); }
</style>
