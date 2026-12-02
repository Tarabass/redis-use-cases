<script setup lang="ts">
const route = useRoute()
const config = useRuntimeConfig()
const { name, links, refresh } = useInstance()
onMounted(refresh)
const menuOpen = ref(false)
watch(() => route.path, () => (menuOpen.value = false))
</script>

<template>
  <div class="shell" :class="{ 'menu-open': menuOpen }">
    <aside class="sidebar">
      <NuxtLink to="/" class="brand">
        <span class="logo" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="28" height="28"><path fill="currentColor" d="M16 3 3 9.5 16 16l13-6.5L16 3Zm-13 10.4L16 20l13-6.6v3.2L16 23.1 3 16.6v-3.2Zm0 6.9 13 6.5 13-6.5v3.2L16 30 3 23.5v-3.2Z"/></svg>
        </span>
        <span><strong>Redis</strong><br><small>10 use cases</small></span>
      </NuxtLink>
      <nav>
        <NuxtLink v-for="u in USE_CASES" :key="u.slug" :to="`/${u.slug}`" class="nav-item">
          <span class="num">{{ String(u.n).padStart(2, '0') }}</span>{{ u.title }}
        </NuxtLink>
      </nav>
      <div class="tools">
        <a :href="config.public.redisinsightUrl" target="_blank" rel="noopener">Redis Insight ↗</a>
        <a :href="config.public.pgadminUrl" target="_blank" rel="noopener">pgAdmin ↗</a>
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <button class="menu-btn" aria-label="Menu" @click="menuOpen = !menuOpen">☰</button>
        <span class="served">served by <b class="instance-badge" :data-instance="name">{{ name }}</b></span>
        <span class="switch">
          open on
          <a v-for="l in links" :key="l.name" :href="l.url + route.fullPath" :class="{ current: l.name === name }">{{ l.name }}</a>
        </span>
      </header>
      <main class="content">
        <NuxtPage />
      </main>
    </div>
  </div>
</template>
