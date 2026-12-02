export interface InstanceInfo {
  instance: string
  redis: { version?: string; usedMemory?: string; maxMemory?: string; evictionPolicy?: string; connectedClients: number; opsPerSec: number; keys: number }
  postgres: Record<string, number> | null
}

/** Which web instance served this page, and the browser URLs of all instances. */
export function useInstance() {
  const config = useRuntimeConfig()
  const info = useState<InstanceInfo | null>('instance', () => null)
  const links = (config.public.instanceLinks as string)
    .split(',')
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf('=')
      return { name: p.slice(0, i), url: p.slice(i + 1) }
    })
  async function refresh() {
    info.value = await $fetch<InstanceInfo>('/api/instance')
  }
  const name = computed(() => info.value?.instance ?? '…')
  const other = computed(() => links.find((l) => l.name !== info.value?.instance))
  return { info, links, name, other, refresh }
}
