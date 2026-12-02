// N simultaneous requests for ONE client, spread over web-a and web-b.
// The limit holds exactly, because the counter lives in Redis (not per process).
export default defineEventHandler(async (event) => {
  const body = await readBody<{ algo?: string; client?: string; requests?: number }>(event)
  const algo = ['fixed', 'sliding', 'token'].includes(String(body?.algo)) ? body.algo : 'fixed'
  const client = String(body?.client ?? 'burst-demo').slice(0, 64)
  const n = Math.min(Math.max(Number(body?.requests ?? 25), 1), 100)

  const { totalMs, results } = await fanOut<{ allowed: boolean; remaining: number }>(n, `/api/rate-limit/hit?algo=${algo}&client=${encodeURIComponent(client)}`)
  const rows = results.map((r) => ({ via: r.via, ms: r.ms, status: r.ok ? 200 : r.status }))
  return {
    algo,
    requests: n,
    allowed: rows.filter((r) => r.status === 200).length,
    blocked: rows.filter((r) => r.status === 429).length,
    totalMs,
    results: rows,
  }
})
