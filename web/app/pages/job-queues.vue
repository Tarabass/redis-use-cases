<script setup lang="ts">
const status = ref<any>(null)
const last = ref<any>(null)
const failRate = ref(0)
const selected = ref<any>(null)

async function refresh() {
  status.value = await $fetch('/api/jobs/status')
}
async function enqueue(count: number) {
  last.value = await $fetch('/api/jobs/enqueue', { method: 'POST', body: { count, failRate: failRate.value / 100 } })
  await refresh()
}
async function reset() {
  last.value = await $fetch('/api/jobs/reset', { method: 'POST' })
  await refresh()
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  refresh()
  timer = setInterval(refresh, 700)
})
onBeforeUnmount(() => clearInterval(timer))

const tone: Record<string, string> = { queued: '', processing: 'warn', retrying: 'warn', done: 'good', dead: 'bad' }
const age = (t: string) => (t ? `${((Date.now() - Number(t)) / 1000).toFixed(0)}s ago` : '')
</script>

<template>
  <UseCase slug="job-queues">
    <template #how>
      <p>
        The web app is the <b>producer</b>: <code>XADD queue:reports * jobId … customerId …</code>. The
        <code>worker</code> containers are <b>consumers</b> in one consumer group; <code>XREADGROUP … BLOCK 2000 … &gt;</code>
        gives each new entry to exactly one worker. The worker builds a customer statement from PostgreSQL and
        stores the result in <code>job:&lt;id&gt;</code>.
      </p>
      <p>
        Reliability: an entry stays in the group's <b>pending list</b> until the worker <code>XACK</code>s it. If a
        worker fails or crashes, another one takes the job over with <code>XAUTOCLAIM</code> after 5 s. After 3
        attempts the job goes to the dead-letter stream <code>queue:reports:dead</code>.
        Try a fail rate, or <code>docker compose stop worker</code> while jobs are queued.
      </p>
    </template>

    <div class="card">
      <div class="row">
        <button class="primary" @click="enqueue(1)">Enqueue 1 job</button>
        <button @click="enqueue(10)">Enqueue 10</button>
        <button @click="enqueue(50)">Enqueue 50</button>
        <label>failure rate <input v-model.number="failRate" type="range" min="0" max="90" step="10" /> {{ failRate }}%</label>
        <span class="spacer" />
        <button @click="reset">Reset queue</button>
      </div>
      <div class="stats">
        <Stat label="stream length (XLEN)" :value="status?.streamLength" />
        <Stat label="pending (not ACKed)" :value="status?.pending.count" tone="accent" />
        <Stat label="done" :value="status?.stats.done ?? 0" tone="good" />
        <Stat label="retries" :value="status?.stats.retried ?? 0" />
        <Stat label="dead letters" :value="status?.deadLetters" tone="bad" />
        <Stat label="live workers" :value="status?.workers?.length" />
      </div>
      <div class="row small">
        <span class="muted">Consumers in group:</span>
        <span v-for="c in status?.consumers" :key="c.name" class="pill" :class="status?.workers?.includes(c.name) ? 'good' : ''">
          {{ c.name }} · pending {{ c.pending }} · idle {{ (c.idleMs / 1000).toFixed(1) }}s
        </span>
        <span v-if="!status?.consumers?.length" class="muted">none yet — enqueue a job</span>
      </div>
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div class="card">
        <h2>Recent jobs</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>job</th><th>status</th><th>worker</th><th class="num">tries</th><th>enqueued</th></tr></thead>
            <tbody>
              <tr v-for="j in status?.jobs" :key="j.id" style="cursor: pointer" @click="selected = j">
                <td class="mono">{{ j.id }}</td>
                <td><span class="pill" :class="tone[j.status]">{{ j.status }}</span></td>
                <td class="mono small">{{ j.worker?.replace('worker-', '') ?? '—' }}</td>
                <td class="num">{{ j.attempts }}</td>
                <td class="small muted">{{ age(j.enqueuedAt) }} · {{ j.enqueuedBy }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <h2>Job detail</h2>
        <template v-if="selected">
          <p class="small">Hash <code>job:{{ selected.id }}</code> (HGETALL), customer {{ selected.customerId }}</p>
          <pre class="trace">{{ JSON.stringify({ ...selected, result: selected.result ? JSON.parse(selected.result) : undefined }, null, 2) }}</pre>
        </template>
        <p v-else class="muted">Click a job.</p>
        <RedisTrace :trace="last?.trace" title="Redis commands (last enqueue)" />
      </div>
    </div>
  </UseCase>
</template>
