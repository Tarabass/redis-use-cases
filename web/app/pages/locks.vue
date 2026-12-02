<script setup lang="ts">
const buyers = ref(40)
const stock = ref(10)
const results = ref<Record<string, any>>({})
const busy = ref<string | null>(null)
const single = ref<any>(null)

async function run(mode: 'none' | 'redis') {
  busy.value = mode
  try {
    results.value = { ...results.value, [mode]: await $fetch('/api/locks/simulate', { method: 'POST', body: { buyers: buyers.value, stock: stock.value, mode } }) }
  } finally {
    busy.value = null
  }
}
async function buyOnce() {
  try {
    single.value = await $fetch('/api/locks/buy', { method: 'POST', query: { mode: 'redis' } })
  } catch (e: any) {
    single.value = { error: e?.data?.message ?? e.message }
  }
}
</script>

<template>
  <UseCase slug="locks">
    <template #how>
      <p>
        The flash-sale “buy” is a read-modify-write: read stock → check payment (~40 ms) → write stock − 1.
        Two processes doing that at once both read “1 left” and both sell it.
      </p>
      <ol>
        <li><b>Acquire:</b> <code>SET lock:flash-sale:1 &lt;random-token&gt; NX PX 5000</code> — only succeeds if nobody holds it; expires on its own if the holder crashes.</li>
        <li><b>Work</b> inside the critical section. <code>INCR …:fence</code> hands out a fencing token.</li>
        <li><b>Release</b> with a Lua script that deletes the key <i>only if it still holds our token</i>, so we never delete someone else's lock.</li>
      </ol>
    </template>

    <div class="card">
      <div class="row">
        <label>buyers <input v-model.number="buyers" type="number" min="1" max="200" style="width: 80px" /></label>
        <label>stock <input v-model.number="stock" type="number" min="1" max="100" style="width: 70px" /></label>
        <span class="spacer" />
        <button :disabled="!!busy" @click="run('none')">{{ busy === 'none' ? 'Running…' : 'Run without lock' }}</button>
        <button class="primary" :disabled="!!busy" @click="run('redis')">{{ busy === 'redis' ? 'Running…' : 'Run with Redis lock' }}</button>
      </div>
      <p class="muted small" style="margin-top: 8px">Each run resets the sale and sends all buyers at the same moment, alternating between web-a and web-b.</p>
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div v-for="mode in ['none', 'redis']" :key="mode" class="card">
        <h2>{{ mode === 'none' ? 'Without a lock' : 'With a Redis lock' }}</h2>
        <template v-if="results[mode]">
          <div class="stats">
            <Stat label="initial stock" :value="results[mode].initial" />
            <Stat label="items sold" :value="results[mode].sold" :tone="results[mode].oversold ? 'bad' : 'good'" />
            <Stat label="oversold" :value="results[mode].oversold" :tone="results[mode].oversold ? 'bad' : 'good'" />
            <Stat label="final stock (DB)" :value="results[mode].finalStock" />
            <Stat label="wall time" :value="`${results[mode].totalMs} ms`" />
          </div>
          <div class="dots">
            <span v-for="r in results[mode].results" :key="r.via + r.ms" class="dot" :class="r.bought ? 'good' : 'neutral'" :title="`${r.via} · saw stock ${r.stockSeen} · ${r.ms} ms`">{{ r.via.slice(-1) }}</span>
          </div>
          <div class="legend"><span style="--c: var(--good)">bought (letter = instance)</span><span style="--c: var(--muted)">sold out</span></div>
          <p v-if="results[mode].oversold" class="error" style="margin-top: 10px">
            {{ results[mode].sold }} orders for {{ results[mode].initial }} items: several buyers read the same stock value at the same time.
          </p>
          <p v-else class="muted small" style="margin-top: 10px">Exactly {{ results[mode].initial }} sold. The lock serialised the critical section across both instances — at the cost of throughput.</p>
        </template>
        <p v-else class="muted">Not run yet.</p>
      </div>
    </div>

    <div class="card" style="margin-top: 16px">
      <h2>One locked purchase, step by step</h2>
      <button @click="buyOnce">Buy one (with lock)</button>
      <p v-if="single?.error" class="error">{{ single.error }}</p>
      <p v-else-if="single" class="small">Served by <b>{{ single.instance }}</b> — {{ single.bought ? 'bought' : single.reason }} (stock seen: {{ single.stockSeen }}).</p>
      <RedisTrace :trace="single?.trace" />
    </div>
  </UseCase>
</template>
