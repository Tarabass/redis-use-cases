// Reads the live dashboard: all aggregates are already computed at write time,
// so reading is a handful of O(1)/O(log n) commands — no scans, no GROUP BY.
export default defineEventHandler(async () => {
  const { redis, trace } = useTracedRedis()
  const now = Date.now()
  const sec = Math.floor(now / 1000)
  const k = analyticsKeys(now)
  const seconds = Array.from({ length: 60 }, (_, i) => sec - 59 + i)

  const pipe = redis.pipeline()
  pipe.mget(...seconds.map(k.views))
  pipe.pfcount(...seconds.map(k.uniques)) // PFCOUNT over many HLLs = estimated union
  pipe.pfcount(k.uniquesDay)
  pipe.scard(k.uniquesDayExact)
  pipe.memory('USAGE', k.uniquesDay)
  pipe.memory('USAGE', k.uniquesDayExact)
  pipe.zrevrange(k.topProducts, 0, 9, 'WITHSCORES')
  pipe.hgetall(k.countries)
  pipe.bitcount(k.dau)
  pipe.get(k.total)
  const out = (await pipe.exec())!.map(([err, v]) => (err ? null : v))
  const [views, uv60, uvDay, uvDayExact, hllBytes, setBytes, top, countries, dau, total] = out as any[]

  const topPairs: { productId: number; views: number }[] = []
  for (let i = 0; i < (top?.length ?? 0); i += 2) topPairs.push({ productId: Number(top[i]), views: Number(top[i + 1]) })
  // Names come from PostgreSQL (primary-key lookup of 10 rows — cheap).
  let names: Record<number, string> = {}
  if (topPairs.length) {
    const { rows } = await usePg().query('SELECT id, name, category FROM products WHERE id = ANY($1::int[])', [topPairs.map((p) => p.productId)])
    names = Object.fromEntries(rows.map((r) => [r.id, `${r.name} · ${r.category}`]))
  }

  return {
    perSecond: seconds.map((s, i) => ({ t: s, views: Number(views?.[i] ?? 0) })),
    uniquesLastMinute: uv60 ?? 0,
    uniquesToday: { hyperloglog: uvDay ?? 0, exact: uvDayExact ?? 0, hllBytes, setBytes },
    topProducts: topPairs.map((p) => ({ ...p, name: names[p.productId] ?? `#${p.productId}` })),
    countries: Object.entries((countries ?? {}) as Record<string, string>).map(([c, v]) => ({ country: c, views: Number(v) })).sort((a, b) => b.views - a.views),
    dailyActiveCustomers: dau ?? 0,
    totalEvents: Number(total ?? 0),
    trace,
  }
})
