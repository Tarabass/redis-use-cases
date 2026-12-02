// Use case 7 — Real-Time Leaderboards.
export const BOARD = 'leaderboard:spend' // ZSET member = customerId, score = total spent
export const BOARD_NAMES = 'leaderboard:names' // HASH customerId -> name

export const TOP_SQL = `
  SELECT o.customer_id AS id, c.name, round(sum(o.total), 2) AS score
  FROM orders o JOIN customers c ON c.id = o.customer_id
  WHERE o.status NOT IN ('cancelled', 'refunded')
  GROUP BY o.customer_id, c.name
  ORDER BY score DESC
  LIMIT $1`

export const RANK_SQL = `
  SELECT rank, score FROM (
    SELECT customer_id, sum(total) AS score, rank() OVER (ORDER BY sum(total) DESC) AS rank
    FROM orders WHERE status NOT IN ('cancelled', 'refunded')
    GROUP BY customer_id
  ) x WHERE customer_id = $1`

/** Turns [member, score, member, score, …] into objects with 1-based ranks. */
export function withScores(flat: string[], firstRank: number) {
  const out: { rank: number; id: number; score: number }[] = []
  for (let i = 0; i < flat.length; i += 2) out.push({ rank: firstRank + i / 2, id: Number(flat[i]), score: Number(flat[i + 1]) })
  return out
}
