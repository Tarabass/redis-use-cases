// Local cache state of every web instance — shows the pub/sub invalidation at work.
export default defineEventHandler(async () => {
  const list = peers()
  const states = await Promise.all(
    list.map(async (p) => {
      try {
        return await $fetch<ReturnType<typeof localFlagState>>(`${p.url}/api/flags/local`)
      } catch {
        return { instance: p.name, unreachable: true }
      }
    }),
  )
  return { states }
})
