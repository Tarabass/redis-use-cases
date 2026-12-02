<script setup lang="ts">
// Shows the Redis commands a request executed (recorded server-side, see server/utils/trace.ts).
defineProps<{ trace?: { cmd: string; ms: number; note?: string }[] | null; title?: string }>()
</script>

<template>
  <div v-if="trace?.length" class="trace">
    <div class="trace-title">{{ title ?? 'Redis commands executed' }}</div>
    <ol>
      <li v-for="(t, i) in trace" :key="i" :class="{ queued: t.note === 'queued', comment: t.cmd.startsWith('(') }">
        <code>{{ t.cmd }}</code>
        <span v-if="t.ms" class="ms">{{ t.ms.toFixed(2) }} ms</span>
      </li>
    </ol>
  </div>
</template>
