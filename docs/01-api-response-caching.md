# 1. API Response Caching

> Serve a 500 ms PostgreSQL report in ~1 ms, and make sure a cache miss never turns into a stampede.

**Demo:** http://localhost:3200/caching · **Code:** [`web/server/api/caching/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/caching/)

## The problem

The *monthly revenue per category* report joins 6M order lines with products and orders. It takes
0.5–1 s in PostgreSQL, the data only changes a little per minute, and many users ask for the same
report. Running that query for every request wastes database capacity and makes the page slow.

## The Redis pattern: cache-aside

The application owns the logic; Redis is a fast key-value store next to it.

1. `GET cache:report:category:Electronics`
2. **Hit** → return the cached JSON.
3. **Miss** → run the SQL, `SET cache:report:category:Electronics <json> EX 60`, return it.

| Key | Type | TTL | Content |
|---|---|---|---|
| `cache:report:category:<name>` | String | 60 s | JSON array of `{month, lines, revenue}` |
| `lock:cache:report:category:<name>` | String | 15 s | rebuild lock (token) |
| `cache:stats:hits` / `misses` / `db_queries` | String (counter) | — | demo statistics |

```text
GET cache:report:category:Books                 -> (nil)          miss
SET lock:cache:report:category:Books <uuid> PX 15000 NX -> OK      we rebuild
… SQL …
SET cache:report:category:Books "[…]" EX 60     -> OK
EVAL <release-lock.lua> 1 lock:cache:report:category:Books <uuid>
```

### Stampede (dog-pile) protection

When a popular key expires, every request in that instant misses at the same time and they all run
the same heavy query. The demo prevents that with a short **rebuild lock** (see use case 2):
only the request that wins `SET lock:… NX PX 15000` queries PostgreSQL; the others poll the cache
every 50 ms and return the value as soon as it appears.

The *Run stampede* button deletes the key and fires 30 simultaneous requests at web-a and web-b.
The result shows **1** PostgreSQL query instead of 30.

## Try it

1. Open the page, click **Fetch via Redis** twice: the first is red (PostgreSQL, ~500+ ms), the second green (~2 ms).
2. Watch the TTL count down in *Keys and TTLs*; after 60 s the next request is a miss again.
3. Click **Invalidate** — that's what you'd call after writing new orders.
4. Run the **stampede test** and compare *requests* with *PostgreSQL queries*.
5. In Redis Insight, open the key `cache:report:category:Books`: you'll see the JSON and its TTL.
   Or from the host: `redis-cli -p 6380 --scan --pattern 'cache:*'`.

## Production notes

- **TTL is your staleness budget.** Pick it per endpoint. Add a little random jitter (e.g. 60 ± 6 s) so
  keys created together don't all expire together.
- **Invalidate on write** (`DEL`) when correctness matters; use the TTL as a safety net, not as the only mechanism.
- **Version your keys** (`cache:v2:report:…`) when the response shape changes, so a deploy never reads old JSON.
- **Never use `KEYS`** in production to find keys to delete — it blocks Redis. The demo uses `SCAN`.
- **Memory policy.** The stack runs `maxmemory-policy volatile-lru`: under memory pressure Redis evicts
  keys *that have a TTL* (cache entries) and never touches queues or leaderboards. A dedicated cache instance
  would typically use `allkeys-lru`.
- **Don't cache errors or empty results** by accident, or cache them with a much shorter TTL.
- Alternatives to the rebuild lock: *stale-while-revalidate* (serve the old value while one worker
  refreshes) or *probabilistic early expiration* (XFetch).

## When not to use it

When the data must always be exactly current (balances, stock levels used for decisions), or when the
query is already fast (a primary-key lookup is ~1 ms in PostgreSQL too — caching it only adds a second
system that can be stale).
