// Simulates new orders: each one bumps the customer's score with ZINCRBY.
// In a real system this happens in the same code path that stores the order.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ orders?: number }>(event)
  const n = Math.min(Math.max(Number(body?.orders ?? 10), 1), 500)
  const { redis, trace } = useTracedRedis()

  // Pick customers around the top 30 so the movement is visible on the board.
  const pool = await redis.zrevrange(BOARD, 0, 29)
  if (!pool.length) throw createError({ statusCode: 409, message: 'Build the leaderboard first' })
  const pipe = redis.pipeline()
  const bumps: { id: number; amount: number }[] = []
  for (let i = 0; i < n; i++) {
    const id = pool[Math.floor(Math.random() * pool.length)]!
    const amount = Math.round(500 + Math.random() * 20_000)
    bumps.push({ id: Number(id), amount })
    pipe.zincrby(BOARD, amount, id)
  }
  await pipe.exec()
  return { bumps, trace }
})
