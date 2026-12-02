<script setup lang="ts">
// Minimal bar chart (inline SVG, no chart library).
const props = withDefaults(defineProps<{ values: number[]; height?: number; labels?: string[]; colors?: string[] }>(), { height: 120 })
const max = computed(() => Math.max(1, ...props.values))
const w = computed(() => 100 / Math.max(1, props.values.length))
</script>

<template>
  <svg class="bars" :viewBox="`0 0 100 ${height}`" preserveAspectRatio="none" :style="{ height: height + 'px' }" role="img">
    <rect
      v-for="(v, i) in values"
      :key="i"
      :x="i * w + w * 0.12"
      :width="w * 0.76"
      :y="height - (v / max) * (height - 4)"
      :height="(v / max) * (height - 4)"
      :fill="colors?.[i] ?? 'var(--accent)'"
      rx="0.4"
    >
      <title>{{ labels?.[i] ?? '' }} {{ v }}</title>
    </rect>
  </svg>
</template>
