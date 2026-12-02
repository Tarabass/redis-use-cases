# 5. Rate Limiting

> 10 requests per 10 seconds per client — exact, across every instance, in one round trip.

**Demo:** http://localhost:3200/rate-limiting · **Code:** [`web/server/utils/ratelimit.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/ratelimit.ts), [`web/server/api/rate-limit/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/rate-limit/)

## The problem

You want to protect an API from abuse, scrapers or a buggy client in a retry loop. A counter in the
app's memory doesn't work with more than one instance: each instance would allow the full budget. The
counter has to be shared and it must be updated **atomically**, or two concurrent requests both see
"9 used" and both take the 10th slot.

## Three algorithms

All three use the same budget and are implemented as **one atomic operation** (a `MULTI` transaction
or a Lua script, which Redis runs without interleaving other commands).

### Fixed window — `INCR` + `PEXPIRE`

```text
MULTI
  INCR    ratelimit:fixed:<client>:<window-start-ms>
  PEXPIRE ratelimit:fixed:<client>:<window-start-ms> 10000
EXEC          -> count; allowed if count <= 10
```

Cheapest: one small key per client per window. Weakness: a client can send 10 at 9.9 s and 10 at
10.1 s — 20 requests in 0.2 s.

### Sliding window log — sorted set + Lua

```lua
-- sliding-window
ZREMRANGEBYSCORE key 0 (now - window)    -- forget old requests
count = ZCARD key
if count < limit then ZADD key now <unique-member>; PEXPIRE key window; allow
else deny, retry after (oldest + window - now)
```

Exact at every moment. Costs one sorted-set entry per request in the window (fine for 10/10 s,
expensive for 10,000/hour).

### Token bucket — hash + Lua

```lua
-- token-bucket
tokens, ts = HMGET key tokens ts
tokens = min(capacity, tokens + (now - ts) * rate)   -- refill
if tokens >= 1 then tokens = tokens - 1; allow else deny end
HSET key tokens <tokens> ts <now>; PEXPIRE key …
```

Two numbers per client. Allows a burst up to the bucket size, then a steady 1 request/second. This is
what most API gateways use.

| Key | Type | Algorithm |
|---|---|---|
| `ratelimit:fixed:<client>:<window>` | String (counter) | fixed window |
| `ratelimit:sliding:<client>` | Sorted Set (score = ms) | sliding window log |
| `ratelimit:token:<client>` | Hash `{tokens, ts}` | token bucket |

The endpoint answers like a real API: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and on rejection
`429 Too Many Requests` with `Retry-After`.

## Try it

1. Pick an algorithm and click **Send 4 req/s**: watch the timeline turn red once the budget is gone,
   and (token bucket) settle into 1 green per second.
2. Click **Burst 25 at once (web-a + web-b)**: 25 simultaneous requests for one client, spread over both
   instances. Every algorithm lets exactly **10** through — the shared, atomic counter at work.
3. From a terminal: `for i in $(seq 12); do curl -s -o /dev/null -w '%{http_code} ' 'localhost:3200/api/rate-limit/hit?client=me'; done`
4. In Redis Insight, look at `ratelimit:sliding:*` (a sorted set of timestamps) and `ratelimit:token:*` (a hash).

## Production notes

- **Use the server's clock or Redis' clock consistently.** The demo passes the app's `Date.now()`; with
  many app servers and clock drift, use `redis.call('TIME')` inside the script.
- **Key the limit on something meaningful:** API key or user id first, IP address as a fallback
  (many users can share one IP behind a NAT).
- **Fail open or closed?** If Redis is down, decide whether to allow (availability) or deny (protection).
- **Sliding window counter** (two fixed windows weighted by overlap) is a cheap approximation of the
  sliding log, used by e.g. Cloudflare.
- Redis also helps with *concurrency* limits (max N in-flight requests: `INCR` on start, `DECR` on finish, with a safety TTL).
