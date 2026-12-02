<script setup lang="ts">
defineProps<{ label: string; value: string | number | null | undefined; hint?: string; tone?: 'good' | 'bad' | 'accent' }>()
</script>

<template>
  <div class="stat" :class="tone">
    <div class="stat-value">{{ value ?? '—' }}</div>
    <div class="stat-label">{{ label }}</div>
    <div v-if="hint" class="stat-hint">{{ hint }}</div>
  </div>
</template>
