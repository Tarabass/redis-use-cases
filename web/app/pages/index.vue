<script setup lang="ts">
const config = useRuntimeConfig()
const { info, links, refresh } = useInstance()
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(refresh, 3000)))
onBeforeUnmount(() => clearInterval(timer))
const fmt = (n?: number) => (n == null ? '—' : n.toLocaleString('en-US'))
</script>

<template>
  <div>
    <header class="uc-head">
      <p class="eyebrow">Docker stack · Nuxt × Redis × PostgreSQL</p>
      <h1>Ten things Redis is great at</h1>
      <p class="tagline">
        Each page is a working demo with the exact Redis commands it ran. Two copies of the same Nuxt app
        (<b>web-a</b>, <b>web-b</b>) share one Redis, so you can watch state move between processes.
      </p>
    </header>

    <div class="grid three">
      <NuxtLink v-for="u in USE_CASES" :key="u.slug" :to="`/${u.slug}`" class="card uc-card">
        <span class="eyebrow">{{ String(u.n).padStart(2, '0') }}</span>
        <h3>{{ u.title }}</h3>
        <p class="muted small">{{ u.tagline }}</p>
        <div class="chips"><span v-for="s in u.structures.slice(0, 3)" :key="s" class="chip">{{ s }}</span></div>
      </NuxtLink>
    </div>

    <div class="grid two" style="margin-top: 24px">
      <div class="card">
        <h2>Redis</h2>
        <div class="stats">
          <Stat label="version" :value="info?.redis.version" />
          <Stat label="keys" :value="fmt(info?.redis.keys)" tone="accent" />
          <Stat label="memory used" :value="info?.redis.usedMemory" :hint="`max ${info?.redis.maxMemory ?? '—'}`" />
          <Stat label="ops/sec" :value="fmt(info?.redis.opsPerSec)" />
          <Stat label="clients" :value="info?.redis.connectedClients" />
          <Stat label="eviction policy" :value="info?.redis.evictionPolicy" />
        </div>
        <a :href="config.public.redisinsightUrl" target="_blank" rel="noopener">Open Redis Insight ↗</a>
      </div>
      <div class="card">
        <h2>PostgreSQL (source of truth)</h2>
        <div class="stats">
          <Stat label="customers" :value="fmt(info?.postgres?.customers)" />
          <Stat label="products" :value="fmt(info?.postgres?.products)" />
          <Stat label="orders" :value="fmt(info?.postgres?.orders)" />
          <Stat label="order lines" :value="fmt(info?.postgres?.order_items)" />
        </div>
        <a :href="config.public.pgadminUrl" target="_blank" rel="noopener">Open pgAdmin ↗</a>
      </div>
    </div>

    <div class="card" style="margin-top: 16px">
      <h2>The stack</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Service</th><th>What it does</th><th>Open</th></tr></thead>
          <tbody>
            <tr v-for="l in links" :key="l.name"><td><code>{{ l.name }}</code></td><td>Nuxt 4 app (UI + API routes). Same image, different instance name.</td><td><a :href="l.url">{{ l.url }}</a></td></tr>
            <tr><td><code>worker</code></td><td>Job-queue consumers (Redis Streams consumer group), 2 replicas.</td><td class="muted">logs: <code>docker compose logs -f worker</code></td></tr>
            <tr><td><code>redis</code></td><td>Redis 8, AOF persistence, 512 MB, <code>volatile-lru</code>.</td><td class="muted"><code>redis-cli -p 6380</code></td></tr>
            <tr><td><code>postgres</code></td><td>PostgreSQL 18 with ~8M seeded rows.</td><td class="muted">via pgAdmin</td></tr>
            <tr><td><code>redisinsight</code></td><td>Browse keys, run commands, watch the Profiler.</td><td><a :href="config.public.redisinsightUrl">{{ config.public.redisinsightUrl }}</a></td></tr>
            <tr><td><code>pgadmin</code></td><td>Browse and query PostgreSQL.</td><td><a :href="config.public.pgadminUrl">{{ config.public.pgadminUrl }}</a></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.uc-card { text-decoration: none; color: inherit; transition: border-color 0.15s, transform 0.15s; }
.uc-card:hover { border-color: var(--accent); transform: translateY(-2px); }
.uc-card .eyebrow { margin-bottom: 2px; }
</style>
