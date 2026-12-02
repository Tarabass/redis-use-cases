<script setup lang="ts">
const stats = ref<any>(null)
const lastIngest = ref<any>(null)
const live = ref(false)
const rate = ref(200)
let poll: ReturnType<typeof setInterval> | undefined
let traffic: ReturnType<typeof setInterval> | undefined

async function refresh() {
  stats.value = await $fetch('/api/analytics/stats')
}
async function ingest(n: number) {
  lastIngest.value = await $fetch('/api/analytics/simulate', { method: 'POST', body: { events: n } })
}
function toggleLive() {
  live.value = !live.value
  clearInterval(traffic)
  if (live.value) {
    traffic = setInterval(() => ingest(Math.round(rate.value * (0.5 + Math.random()))), 1000)
  }
}
onMounted(() => {
  refresh()
  poll = setInterval(refresh, 1000)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  clearInterval(traffic)
})
const fmt = (n?: number) => (n == null ? '—' : n.toLocaleString('en-US'))
const kb = (b?: number) => (b == null ? '—' : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${(b / 1024).toFixed(1)} KB`)
const errPct = computed(() => {
  const u = stats.value?.uniquesToday
  if (!u?.exact) return '—'
  return `${(((u.hyperloglog - u.exact) / u.exact) * 100).toFixed(2)}%`
})
const maxCountry = computed(() => Math.max(1, ...(stats.value?.countries ?? []).map((c: any) => c.views)))
</script>

<template>
  <UseCase slug="analytics">
    <template #how>
      <p>
        Instead of storing raw events and running <code>GROUP BY</code> later, every event updates <b>pre-aggregated</b>
        structures the moment it arrives. Reading the dashboard is then a few constant-time commands.
      </p>
      <ul>
        <li><code>INCRBY analytics:views:&lt;second&gt;</code> — views per second (keys expire after an hour)</li>
        <li><code>PFADD analytics:uv:…</code> — unique visitors with a <b>HyperLogLog</b>: ~0.8% error in at most 12 KB, whatever the count</li>
        <li><code>ZINCRBY analytics:top-products:&lt;hour&gt;</code> — trending products, sorted at all times</li>
        <li><code>HINCRBY analytics:countries:&lt;hour&gt;</code> and <code>SETBIT analytics:dau:&lt;day&gt; &lt;customerId&gt; 1</code> — a bitmap: 1 bit per customer</li>
      </ul>
    </template>

    <div class="card">
      <div class="row">
        <button class="primary" @click="toggleLive">{{ live ? 'Stop traffic' : 'Start live traffic' }}</button>
        <label>~events/s <input v-model.number="rate" type="range" min="20" max="2000" step="20" /> {{ rate }}</label>
        <button @click="ingest(1000)">Ingest 1,000 events once</button>
      </div>
      <div class="stats">
        <Stat label="views, last 60 s" :value="fmt(stats?.perSecond.reduce((a: number, p: any) => a + p.views, 0))" tone="accent" />
        <Stat label="unique visitors, last 60 s" :value="fmt(stats?.uniquesLastMinute)" hint="PFCOUNT over 60 HLLs" />
        <Stat label="daily active customers" :value="fmt(stats?.dailyActiveCustomers)" hint="BITCOUNT" />
        <Stat label="events ingested (total)" :value="fmt(stats?.totalEvents)" />
      </div>
      <h3>Views per second (last 60 s)</h3>
      <Bars :values="stats?.perSecond.map((p: any) => p.views) ?? []" :height="110" />
      <RedisTrace :trace="lastIngest?.trace" title="Redis commands (one ingest batch, pipelined)" />
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div class="card">
        <h2>Top products this hour</h2>
        <table>
          <thead><tr><th>#</th><th>product</th><th class="num">views</th></tr></thead>
          <tbody>
            <tr v-for="(p, i) in stats?.topProducts" :key="p.productId"><td>{{ Number(i) + 1 }}</td><td>{{ p.name }}</td><td class="num">{{ fmt(p.views) }}</td></tr>
          </tbody>
        </table>
        <h2 style="margin-top: 18px">Views by country this hour</h2>
        <div v-for="c in stats?.countries" :key="c.country" class="crow">
          <span class="mono">{{ c.country }}</span>
          <span class="cbar" :style="{ width: (c.views / maxCountry) * 100 + '%' }" />
          <span class="mono small">{{ fmt(c.views) }}</span>
        </div>
      </div>
      <div class="card">
        <h2>HyperLogLog vs exact set (today)</h2>
        <p class="muted small">Unique visitors counted twice: once with an HLL, once with a regular Set (only for this comparison).</p>
        <div class="stats">
          <Stat label="HLL estimate (PFCOUNT)" :value="fmt(stats?.uniquesToday.hyperloglog)" tone="accent" />
          <Stat label="exact (SCARD)" :value="fmt(stats?.uniquesToday.exact)" />
          <Stat label="error" :value="errPct" />
          <Stat label="HLL memory" :value="kb(stats?.uniquesToday.hllBytes)" tone="good" />
          <Stat label="Set memory" :value="kb(stats?.uniquesToday.setBytes)" tone="bad" />
        </div>
        <p class="small muted">The HLL never grows beyond ~12 KB (plus key overhead), however many visitors; the Set grows with every one of them.</p>
        <RedisTrace :trace="stats?.trace" title="Redis commands (dashboard read)" />
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.crow { display: grid; grid-template-columns: 32px 1fr 64px; gap: 8px; align-items: center; margin: 3px 0; }
.cbar { height: 10px; border-radius: 4px; background: var(--accent); opacity: 0.75; }
</style>
