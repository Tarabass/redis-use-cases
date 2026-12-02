<script setup lang="ts">
// Page frame for one use case: title, building blocks, docs link, demo + explanation.
const props = defineProps<{ slug: string }>()
const uc = computed(() => USE_CASES.find((u) => u.slug === props.slug)!)
const docsUrl = computed(() => `${useRuntimeConfig().public.docsUrl}/${uc.value.doc}`)
useHead({ title: () => `${uc.value.n}. ${uc.value.title} — Redis` })
</script>

<template>
  <article class="usecase">
    <header class="uc-head">
      <p class="eyebrow">Use case {{ uc.n }} / 10</p>
      <h1>{{ uc.title }}</h1>
      <p class="tagline">{{ uc.tagline }}</p>
      <div class="chips">
        <span v-for="s in uc.structures" :key="s" class="chip">{{ s }}</span>
        <a class="chip docs" :href="docsUrl" target="_blank" rel="noopener">Full write-up ↗</a>
      </div>
    </header>
    <section class="how">
      <slot name="how" />
    </section>
    <slot />
  </article>
</template>
