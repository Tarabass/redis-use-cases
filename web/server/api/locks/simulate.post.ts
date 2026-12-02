// Resets the flash sale, then sends N simultaneous buyers to web-a and web-b.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ buyers?: number; stock?: number; mode?: string }>(event)
  const buyers = Math.min(Math.max(Number(body?.buyers ?? 40), 1), 200)
  const stock = Math.min(Math.max(Number(body?.stock ?? 10), 1), 100)
  const mode = body?.mode === 'redis' ? 'redis' : 'none'

  const db = usePg()
  await db.query('UPDATE flash_sales SET stock = $1, initial = $1 WHERE id = 1', [stock])
  await db.query('DELETE FROM flash_sale_orders WHERE sale_id = 1')
  await useRedis().del('lock:flash-sale:1')

  const { totalMs, results } = await fanOut<{ bought: boolean; stockSeen: number; ms: number }>(buyers, `/api/locks/buy?mode=${mode}`, { method: 'POST' })

  const { rows } = await db.query(
    `SELECT s.stock, s.initial, (SELECT count(*)::int FROM flash_sale_orders o WHERE o.sale_id = s.id) AS sold
     FROM flash_sales s WHERE s.id = 1`,
  )
  const { stock: finalStock, initial, sold } = rows[0]
  return {
    mode,
    buyers,
    initial,
    finalStock,
    sold,
    oversold: Math.max(0, sold - initial),
    totalMs,
    results: results.map((r) => ({ via: r.via, ok: r.ok, ms: r.ms, bought: r.ok ? r.data.bought : false, stockSeen: r.ok ? r.data.stockSeen : null })),
  }
})
