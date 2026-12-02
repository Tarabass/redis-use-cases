<script setup lang="ts">
const flags = ref<any>(null)
const evaluation = ref<any>(null)
const instances = ref<any>(null)
const lastUpdate = ref<any>(null)
const allowEdit = ref<Record<string, string>>({})

async function refresh() {
  flags.value = await $fetch('/api/flags')
  for (const f of flags.value.flags) allowEdit.value[f.name] ??= f.allow.join(', ')
}
async function evaluate() {
  evaluation.value = await $fetch('/api/flags/evaluate', { query: { users: 12 } })
}
async function loadInstances() {
  instances.value = await $fetch('/api/flags/instances')
}
async function update(name: string, patch: Record<string, unknown>) {
  lastUpdate.value = await $fetch(`/api/flags/${name}`, { method: 'PUT', body: patch })
  await refresh()
  await new Promise((r) => setTimeout(r, 100))
  await Promise.all([loadInstances(), evaluate()])
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
  await refresh()
  await evaluate()
  await loadInstances()
  timer = setInterval(loadInstances, 2000)
})
onBeforeUnmount(() => clearInterval(timer))
const ago = (t: number) => (t ? `${((Date.now() - t) / 1000).toFixed(1)}s ago` : 'never')
</script>

<template>
  <UseCase slug="feature-flags">
    <template #how>
      <p>
        Each flag is a hash <code>flag:&lt;name&gt;</code> (<code>enabled</code>, <code>rollout</code> %) plus an allow-list set
        <code>flag:&lt;name&gt;:allow</code>. A user is in the rollout when <code>hash(flag:user) % 100 &lt; rollout</code> — deterministic,
        so a user doesn't flip between variants, and raising 25% → 50% only <i>adds</i> users.
      </p>
      <p>
        Flags are evaluated on every request, so each instance keeps them in <b>local memory</b>. A change is written to Redis
        and then <code>PUBLISH flags:changed &lt;name&gt;</code>; every instance's subscriber drops its cache within milliseconds.
      </p>
    </template>

    <div class="card">
      <h2>Flags (stored in Redis)</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>flag</th><th>enabled</th><th>rollout</th><th>allow-list (customer ids)</th><th>updated</th></tr></thead>
          <tbody>
            <tr v-for="f in flags?.flags" :key="f.name">
              <td><b class="mono">{{ f.name }}</b><br><span class="small muted">{{ f.description }}</span></td>
              <td><input type="checkbox" :checked="f.enabled" @change="update(f.name, { enabled: ($event.target as HTMLInputElement).checked })" /></td>
              <td style="min-width: 170px">
                <input type="range" min="0" max="100" step="5" :value="f.rollout" @change="update(f.name, { rollout: Number(($event.target as HTMLInputElement).value) })" />
                <span class="mono"> {{ f.rollout }}%</span>
              </td>
              <td>
                <input v-model="allowEdit[f.name]" style="width: 120px" @keyup.enter="update(f.name, { allow: allowEdit[f.name]!.split(/[ ,]+/).filter(Boolean) })" />
                <span class="small muted"> ⏎</span>
              </td>
              <td class="small muted">{{ f.updatedBy }}<br>{{ f.updatedAt?.slice(11, 19) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="lastUpdate" class="small">Change published to <b>{{ lastUpdate.receivers }}</b> subscriber(s) (one per running instance).</p>
      <RedisTrace :trace="lastUpdate?.trace" title="Redis commands (last update)" />
    </div>

    <div class="grid two" style="margin-top: 16px">
      <div class="card">
        <h2>Evaluation for customers 1–12</h2>
        <p class="small muted">
          Evaluated on <b>{{ evaluation?.instance }}</b> in {{ evaluation?.evalMs }} ms —
          <span :class="evaluation?.fromCache ? 'pill good' : 'pill warn'">{{ evaluation?.fromCache ? 'local cache' : 'loaded from Redis' }}</span>
        </p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>user</th><th v-for="f in evaluation?.flags" :key="f" class="mono small">{{ f }}</th></tr></thead>
            <tbody>
              <tr v-for="row in evaluation?.matrix" :key="row.userId">
                <td class="mono">{{ row.userId }}</td>
                <td v-for="f in evaluation.flags" :key="f" :title="row.flags[f].reason">
                  <span class="pill" :class="row.flags[f].on ? 'good' : ''">{{ row.flags[f].on ? 'on' : 'off' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <button style="margin-top: 10px" @click="evaluate">Evaluate again</button>
        <RedisTrace :trace="evaluation?.trace" />
      </div>
      <div class="card">
        <h2>Local cache per instance</h2>
        <div v-for="s in instances?.states" :key="s.instance" class="inst">
          <div class="row"><b class="instance-badge" :data-instance="s.instance">{{ s.instance }}</b>
            <span v-if="s.unreachable" class="pill bad">unreachable</span>
            <span v-else class="pill" :class="s.cached ? 'good' : 'warn'">{{ s.cached ? 'cache warm' : 'cache empty (invalidated)' }}</span>
          </div>
          <p v-if="!s.unreachable" class="small muted" style="margin: 6px 0 0">
            loaded {{ s.loads }}× from Redis · {{ s.invalidations }} invalidations ·
            last: {{ s.lastInvalidation ? `${s.lastInvalidation.flag} ${ago(s.lastInvalidation.at)}` : '—' }}
          </p>
        </div>
        <p class="small muted">Change a flag above: both instances show “invalidated”, then reload from Redis on their next evaluation.</p>
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.inst { padding: 10px 0; border-bottom: 1px solid var(--line); }
</style>
