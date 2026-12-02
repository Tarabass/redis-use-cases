# 7. Real-Time Leaderboards

> Rank 300,000 customers by total spend. Top-15 in ~2 ms, "what's my rank?" in O(log n).

**Demo:** http://localhost:3200/leaderboard · **Code:** [`web/server/api/leaderboard/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/leaderboard/), [`web/server/utils/leaderboard.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/leaderboard.ts)

## The problem

In SQL, a leaderboard is an aggregate plus a sort over everything:

```sql
SELECT customer_id, sum(total) FROM orders GROUP BY customer_id ORDER BY 2 DESC LIMIT 15;   -- ~1–2.5 s
SELECT rank FROM (SELECT customer_id, rank() OVER (ORDER BY sum(total) DESC) …) WHERE customer_id = $1; -- ~1 s
```

Fine once a night, not on every page view or after every order.

## The pattern: a sorted set

A **sorted set** stores unique members, each with a score, kept in order at all times (a skip list +
hash table). Updates, rank lookups and range reads are O(log n).

```text
ZINCRBY leaderboard:spend 2499.95 12345        -- an order came in
ZREVRANGE leaderboard:spend 0 14 WITHSCORES    -- top 15
ZREVRANK  leaderboard:spend 12345              -- my position (0-based)
ZSCORE    leaderboard:spend 12345              -- my score
ZREVRANGE leaderboard:spend 7854 7858 WITHSCORES   -- the people around me
ZCARD     leaderboard:spend                    -- how many on the board
HMGET     leaderboard:names 1 2 3 …            -- display names
```

| Key | Type | Content |
|---|---|---|
| `leaderboard:spend` | Sorted Set | member = customer id, score = total spent |
| `leaderboard:names` | Hash | customer id → name (so a read needs no SQL) |

### Building it from the source of truth

PostgreSQL remains the system of record. **Rebuild** runs the aggregate once, loads ~300k members with
pipelined `ZADD`s (5,000 per batch) into `leaderboard:spend:building`, then swaps it in atomically:

```text
MULTI
  RENAME leaderboard:spend:building leaderboard:spend
  RENAME leaderboard:names:building leaderboard:names
EXEC
```

Readers never see a half-filled board. The same approach repairs the board if it ever drifts.

## Try it

1. Click **Simulate live orders**: scores jump, rows move (▲/▼), refreshed every second.
2. Click **Compare top 15 with SQL**: Redis ~2 ms vs PostgreSQL ~1–2.5 s.
3. Look up customer `12345`: Redis rank vs the SQL `rank()` window function, and the neighbours above and below.
   (After simulated orders the two can differ: those orders only went to Redis.)
4. In Redis Insight open `leaderboard:spend` — the sorted set view lets you sort and search by score.
   `redis-cli -p 6380 ZREVRANGE leaderboard:spend 0 4 WITHSCORES`

## Production notes

- **Write path:** update the sorted set in the same code path that stores the order (or from an
  event/Stream consumer). Rebuild periodically as a safety net.
- **Ties:** equal scores are ordered lexicographically by member. For "first to reach the score wins",
  encode time into the score (e.g. `score + (1 - ts/1e13)`).
- **Time-boxed boards** (daily, weekly): one key per period with a TTL; `ZUNIONSTORE` combines periods.
- **Size:** each member costs ~50–100 bytes; 300k members ≈ 30 MB with names. Millions are fine.
- Sorted sets are also the go-to for priority queues, scheduling (score = run-at), time-ordered feeds and
  sliding windows (use case 5).
