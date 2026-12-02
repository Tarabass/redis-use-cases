// Use case 6 — key layout for real-time analytics (time-bucketed keys with TTLs).
export function analyticsKeys(now = Date.now()) {
  const d = new Date(now)
  const day = d.toISOString().slice(0, 10) // 2026-12-02
  const hour = d.toISOString().slice(0, 13) // 2026-12-02T14
  return {
    views: (sec: number) => `analytics:views:${sec}`,
    uniques: (sec: number) => `analytics:uv:${sec}`,
    uniquesDay: `analytics:uv:day:${day}`,
    uniquesDayExact: `analytics:uv:day:${day}:exact`,
    topProducts: `analytics:top-products:${hour}`,
    countries: `analytics:countries:${hour}`,
    dau: `analytics:dau:${day}`,
    total: 'analytics:total',
  }
}
