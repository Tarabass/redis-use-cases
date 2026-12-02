<script setup lang="ts">
const top = ref<any>(null)
const rebuild = ref<any>(null)
const rank = ref<any>(null)
const lastSim = ref<any>(null)
const customerId = ref(12345)
const busy = ref(false)
const live = ref(false)
const prevRanks = ref<Record<number, number>>({})
let poll: ReturnType<typeof setInterval> | undefined
let sim: ReturnType<typeof setInterval> | undefined

async function refresh(sql = false) {
  const before = Object.fromEntries((top.value?.top ?? []).map((e: any) => [e.id, e.rank]))
  top.value = await $fetch('/api/leaderboard/top', { query: { n: 15, sql: sql ? '1' : undefined } })
  prevRanks.value = before
}
async function doRebuild() {
  busy.value = true
  try {
    rebuild.value = await $fetch('/api/leaderboard/rebuild', { method: 'POST' })
    await refresh()
  } finally {
    busy.value = false
  }
}
async function lookup() {
  rank.value = await $fetch('/api/leaderboard/rank', { query: { customerId: customerId.value, sql: '1' } })
}
function toggleLive() {
  live.value = !live.value
  clearInterval(sim)
  if (live.value) sim = setInterval(async () => (lastSim.value = await $fetch('/api/leaderboard/simulate', { method: 'POST', body: { orders: 5 } })), 1000)
}
onMounted(async () => {
  await refresh()
  if (!top.value?.members) await doRebuild()
  poll = setInterval(() => refresh(), 1000)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  clearInterval(sim)
})
const money = (n: number) => '€' + Math.round(n).toLocaleString('en-US')
const move = (e: any) => {
  const p = prevRanks.value[e.id]
  if (p == null) return ''
  return p > e.rank ? '▲' : p < e.rank ? '▼' : ''
}
</script>

<template>
  <UseCase slug="leaderboard">
    <template #how>
      <p>
        A <b>sorted set</b> keeps members ordered by score at all times (skip list: O(log n) inserts and lookups).
        <code>ZINCRBY leaderboard:spend &lt;amount&gt; &lt;customerId&gt;</code> on every order, <code>ZREVRANGE … 0 14 WITHSCORES</code>
        for the top 15 and <code>ZREVRANK</code> for “what's my position?” — instant, even with 300k members.
      </p>
      <p>
        PostgreSQL stays the source of truth: the board is built from it (<code>GROUP BY customer</code> over 2M orders) into a
        temporary key and swapped in with <code>RENAME</code>, so readers never see a half-built board.
      </p>
    </template>

    <div class="card">
      <div class="row">
        <button class="primary" @click="toggleLive">{{ live ? 'Stop new orders' : 'Simulate live orders' }}</button>
        <button :disabled="busy" @click="doRebuild">{{ busy ? 'Rebuilding…' : 'Rebuild from PostgreSQL' }}</button>
        <button @click="refresh(true)">Compare top 15 with SQL</button>
      </div>
      <div class="stats">
        <Stat label="members (ZCARD)" :value="top?.members?.toLocaleString('en-US')" />
        <Stat label="top 15 from Redis" :value="top ? `${top.redisMs} ms` : null" tone="good" />
        <Stat label="top 15 from SQL" :value="top?.sql ? `${top.sql.ms} ms` : 'click compare'" :tone="top?.sql ? 'bad' : undefined" />
        <Stat v-if="rebuild" label="last rebuild" :value="`${Math.round(rebuild.pgMs + rebuild.redisMs)} ms`" :hint="`SQL ${rebuild.pgMs} ms + load ${rebuild.redisMs} ms`" />
      </div>
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div class="card">
        <h2>Top spenders</h2>
        <table>
          <thead><tr><th>#</th><th>customer</th><th class="num">spent</th><th /></tr></thead>
          <TransitionGroup tag="tbody" name="lb">
            <tr v-for="e in top?.top" :key="e.id">
              <td class="mono">{{ e.rank }}</td>
              <td>{{ e.name }} <span class="muted small">#{{ e.id }}</span></td>
              <td class="num mono">{{ money(e.score) }}</td>
              <td :class="move(e) === '▲' ? 'up' : 'down'">{{ move(e) }}</td>
            </tr>
          </TransitionGroup>
        </table>
        <RedisTrace :trace="top?.trace" />
      </div>
      <div class="card">
        <h2>What's my rank?</h2>
        <div class="row">
          <input v-model.number="customerId" type="number" min="1" style="width: 140px" />
          <button class="primary" @click="lookup">Look up</button>
        </div>
        <template v-if="rank?.found">
          <div class="stats">
            <Stat label="rank (ZREVRANK + 1)" :value="rank.rank.toLocaleString('en-US')" tone="accent" />
            <Stat label="Redis" :value="`${rank.redisMs} ms`" tone="good" />
            <Stat label="SQL rank() window" :value="`${rank.sql?.ms} ms`" tone="bad" :hint="`SQL says #${rank.sql?.rank}`" />
          </div>
          <table>
            <tbody>
              <tr v-for="e in rank.around" :key="e.id" :style="e.id === rank.customerId ? 'font-weight:600' : ''">
                <td class="mono">{{ e.rank.toLocaleString('en-US') }}</td><td>{{ e.name }}</td><td class="num mono">{{ money(e.score) }}</td>
              </tr>
            </tbody>
          </table>
          <p class="small muted">SQL and Redis can differ once you simulated orders: those only went to Redis.</p>
          <RedisTrace :trace="rank.trace" />
        </template>
        <p v-else-if="rank" class="muted">Customer not on the board (no orders).</p>
        <RedisTrace v-if="lastSim" :trace="lastSim.trace" title="Redis commands (simulated orders)" />
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.lb-move { transition: transform 0.5s ease; }
.up { color: var(--good); }
.down { color: var(--bad); }
</style>
