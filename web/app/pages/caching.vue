<script setup lang="ts">
const categories = ['Electronics', 'Home', 'Garden', 'Sports', 'Toys', 'Books', 'Fashion', 'Beauty', 'Tools', 'Food']
const category = ref('Electronics')
const last = ref<any>(null)
const history = ref<{ source: string; ms: number }[]>([])
const stats = ref<any>(null)
const stampede = ref<any>(null)
const busy = ref(false)

async function loadStats() {
  stats.value = await $fetch('/api/caching/stats')
}
async function fetchReport(mode: 'cache' | 'db') {
  busy.value = true
  try {
    last.value = await $fetch('/api/caching/report', { query: { category: category.value, mode } })
    history.value = [...history.value, { source: last.value.source, ms: last.value.ms }].slice(-30)
    await loadStats()
  } finally {
    busy.value = false
  }
}
async function invalidate() {
  last.value = { ...(await $fetch('/api/caching/report', { method: 'DELETE', query: { category: category.value } })), invalidated: true }
  await loadStats()
}
async function runStampede() {
  busy.value = true
  try {
    stampede.value = await $fetch('/api/caching/stampede', { method: 'POST', body: { category: category.value, requests: 30 } })
    await loadStats()
  } finally {
    busy.value = false
  }
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  loadStats()
  timer = setInterval(loadStats, 2000)
})
onBeforeUnmount(() => clearInterval(timer))

const maxRevenue = computed(() => Math.max(1, ...(last.value?.rows ?? []).map((r: any) => r.revenue)))
const color = (s: string) => (s === 'postgres' ? 'var(--bad)' : s === 'redis-after-wait' ? 'var(--warn)' : 'var(--good)')
</script>

<template>
  <UseCase slug="caching">
    <template #how>
      <p>
        <b>Cache-aside:</b> the API first does <code>GET cache:report:category:&lt;name&gt;</code>. On a hit it returns
        immediately. On a miss it runs the expensive SQL (joins 6M order lines), stores the JSON with
        <code>SET … EX 60</code> and returns it. The TTL bounds staleness; <code>DEL</code> invalidates on write.
      </p>
      <p>
        <b>Stampede protection:</b> when a hot key expires, hundreds of requests could miss at once and all hit
        the database. Here only the request that wins <code>SET lock:… NX PX 15000</code> rebuilds; the others poll
        the cache for a moment.
      </p>
    </template>

    <div class="grid two">
      <div class="card">
        <h2>Monthly revenue report</h2>
        <div class="row">
          <select v-model="category"><option v-for="c in categories" :key="c">{{ c }}</option></select>
          <button class="primary" :disabled="busy" @click="fetchReport('cache')">Fetch via Redis</button>
          <button :disabled="busy" @click="fetchReport('db')">Fetch from PostgreSQL</button>
          <button :disabled="busy" @click="invalidate">Invalidate</button>
        </div>
        <div v-if="last && !last.invalidated" class="stats">
          <Stat label="served from" :value="last.source" :tone="last.source === 'postgres' ? 'bad' : 'good'" />
          <Stat label="response time" :value="`${last.ms} ms`" />
          <Stat label="TTL left" :value="last.ttl == null ? '—' : `${last.ttl} s`" />
          <Stat label="instance" :value="last.instance" />
        </div>
        <p v-else-if="last?.invalidated" class="muted">Deleted {{ last.deleted }} key(s). The next request is a miss.</p>
        <div v-if="last?.rows" class="revenue">
          <div v-for="r in last.rows" :key="r.month" class="rev-row">
            <span class="mono small muted">{{ r.month }}</span>
            <span class="rev-bar" :style="{ width: (r.revenue / maxRevenue) * 100 + '%' }" />
            <span class="mono small">€{{ (r.revenue / 1e6).toFixed(2) }}M</span>
          </div>
        </div>
        <RedisTrace :trace="last?.trace" />
      </div>

      <div class="card">
        <h2>Response times (last 30)</h2>
        <Bars :values="history.map((h) => h.ms)" :colors="history.map((h) => color(h.source))" :height="140" />
        <div class="legend">
          <span style="--c: var(--good)">Redis hit</span>
          <span style="--c: var(--bad)">PostgreSQL</span>
          <span style="--c: var(--warn)">waited for rebuild</span>
        </div>
        <div class="stats">
          <Stat label="cache hits" :value="stats?.hits" tone="good" />
          <Stat label="cache misses" :value="stats?.misses" />
          <Stat label="DB queries" :value="stats?.dbQueries" tone="bad" />
          <Stat label="hit ratio" :value="stats && stats.hits + stats.misses ? Math.round((stats.hits / (stats.hits + stats.misses)) * 100) + '%' : '—'" />
        </div>
        <h3>Keys and TTLs</h3>
        <div class="row small">
          <span v-for="k in stats?.keys" :key="k.key" class="pill" :class="k.ttl > 0 ? 'good' : ''">{{ k.category }} {{ k.ttl > 0 ? k.ttl + 's' : '—' }}</span>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 16px">
      <h2>Cache stampede test</h2>
      <p class="muted">
        Deletes the {{ category }} key, then fires 30 simultaneous requests at web-a and web-b.
        Without protection that would be 30 identical heavy queries.
      </p>
      <button class="primary" :disabled="busy" @click="runStampede">Run stampede ({{ category }})</button>
      <div v-if="stampede" style="margin-top: 12px">
        <div class="stats">
          <Stat label="requests" :value="stampede.requests" />
          <Stat label="PostgreSQL queries" :value="stampede.dbQueries" :tone="stampede.dbQueries <= 1 ? 'good' : 'bad'" />
          <Stat label="wall time" :value="`${stampede.totalMs} ms`" />
        </div>
        <div class="dots">
          <span v-for="r in stampede.results" :key="r.via + r.ms" class="dot" :class="r.source === 'postgres' ? 'bad' : r.source === 'redis' ? 'good' : 'wait'" :title="`${r.via} · ${r.source} · ${r.ms} ms`">{{ r.via.slice(-1) }}</span>
        </div>
        <div class="legend">
          <span style="--c: var(--bad)">rebuilt from PostgreSQL</span>
          <span style="--c: var(--warn)">waited, then read Redis</span>
          <span style="--c: var(--good)">cache hit</span>
        </div>
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.revenue { margin-top: 12px; display: grid; gap: 2px; max-height: 260px; overflow-y: auto; }
.rev-row { display: grid; grid-template-columns: 64px 1fr 70px; gap: 8px; align-items: center; }
.rev-bar { height: 8px; border-radius: 4px; background: var(--accent); opacity: 0.8; }
</style>
