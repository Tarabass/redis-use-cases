# 2. Distributed Locks

> Two app instances, one flash sale with 10 items. Without a lock you sell 40.

**Demo:** http://localhost:3200/locks · **Code:** [`web/server/utils/lock.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/lock.ts), [`web/server/api/locks/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/locks/)

## The problem

Buying is a read-modify-write:

```text
stock = SELECT stock …        -- both instances read 1
… check payment (40 ms) …
UPDATE … SET stock = stock-1  -- both write 0, both sell
```

A mutex inside one Node process doesn't help: web-a and web-b are separate processes (in production,
separate machines). They need a lock that lives somewhere they can both see — Redis.

## The Redis pattern

**Acquire** — one atomic command:

```text
SET lock:flash-sale:1 <random-token> NX PX 5000
```

- `NX` — only set it if it doesn't exist (only one holder).
- `PX 5000` — expire after 5 s, so a crashed holder can't block everyone forever.
- `<random-token>` — proves ownership when releasing.

If the answer is `nil`, someone else holds it: retry after a short random delay (jitter), up to a deadline.

**Release** — only if we still own it, atomically (Lua):

```lua
-- release-lock
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
```

A plain `DEL` is a bug: if our work took longer than the TTL, the lock already expired and someone else
took it — `DEL` would remove *their* lock.

**Fencing token** — `INCR lock:flash-sale:1:fence` on every grant gives a strictly increasing number.
A downstream system that remembers the highest token it has seen can reject writes from a holder whose
lock expired while it was paused (GC pause, network hiccup). The demo shows the token in the trace.

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `lock:flash-sale:1` | String | 5 s | the lock, value = owner token |
| `lock:flash-sale:1:fence` | String (counter) | — | fencing tokens |

## How the demo works

`POST /api/locks/simulate` resets the sale (stock = 10) and sends N buyers *simultaneously* to web-a
and web-b (server-side fan-out, alternating instances). Each buyer calls `POST /api/locks/buy?mode=…`.

- **Without lock:** typically 30–40 orders for 10 items. The final stock in the database even looks
  plausible (8!), which is exactly why this bug is nasty in real life.
- **With Redis lock:** exactly 10 orders. Wall time goes up (~1.8 s instead of ~0.2 s): the critical
  section is now serialised. Locks trade throughput for correctness — keep the critical section small.

## Try it

1. Click **Run without lock**, then **Run with Redis lock**; compare *items sold* and *oversold*.
2. Click **Buy one (with lock)** to see the exact commands: `SET … NX PX`, `INCR …:fence`, `EVAL <release-lock.lua>`.
3. In pgAdmin: `SELECT instance, mode, count(*) FROM flash_sale_orders GROUP BY 1, 2;`
4. In Redis Insight, open *Profiler* and run the locked simulation to watch the `SET NX` retries.

## Production notes

- **Pick the TTL > worst-case critical section**, or extend it while working (`extendLock` in `lock.ts`
  — a Lua `PEXPIRE` that checks ownership).
- **Single Redis = single point of truth.** If Redis fails over (replica promotion), a lock can be lost.
  For efficiency locks ("don't do this job twice") that's fine. For correctness locks, combine with
  fencing tokens or database constraints. Redlock (majority of 5 independent Redis nodes) exists, but is
  debated; read Martin Kleppmann's *How to do distributed locking* before relying on it.
- **Inside one database, prefer the database:** `SELECT … FOR UPDATE`, an atomic
  `UPDATE flash_sales SET stock = stock - 1 WHERE stock > 0`, or advisory locks. Redis locks shine when
  the critical section spans systems: a payment provider, a file, an external API, a cron job that must
  run on exactly one of N instances.
- Typical uses: run a scheduled job on one instance only, prevent double payment submission, serialise
  rebuilds of an expensive cache entry (use case 1).
