# 3. Session Storage

> Log in on web-a, stay logged in on web-b. Idle sessions expire on their own.

**Demo:** http://localhost:3200/sessions · **Code:** [`web/server/api/session/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/session/), [`web/server/utils/session.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/session.ts)

## The problem

In-memory sessions break as soon as you run more than one instance: the user logs in on instance A and
the load balancer sends the next request to instance B, which has never heard of them. Sticky sessions
patch this but make scaling, deploys and failover harder. Storing sessions in the main SQL database
works, but adds a write on every request to your busiest table.

## The Redis pattern

The browser holds only an opaque random id in an `httpOnly` cookie. The data lives in a hash:

```text
HSET session:<sid> customerId 42 name "Emma Bakker" loginInstance web-a requests 0 cart "[]" …
EXPIRE session:<sid> 1800
SADD user:42:sessions <sid>
```

Every request:

```text
HGETALL session:<sid>             -- empty => expired or logged out
MULTI
  HINCRBY session:<sid> requests 1
  EXPIRE  session:<sid> 1800      -- sliding expiration: reset the idle timer
  TTL     session:<sid>
EXEC
```

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `session:<sid>` | Hash | 30 min, sliding | session fields (user, cart, counters) |
| `user:<customerId>:sessions` | Set | 30 min | index for "log out everywhere" |

Why a **hash** and not one JSON string: you can read or update a single field (`HGET session:… cart`,
`HINCRBY … requests 1`) without rewriting the whole session, and fields are visible in Redis Insight.

**Log out** = `DEL session:<sid>`. **Log out everywhere** = `SMEMBERS user:42:sessions` → `DEL` each.
That's instant revocation, something stateless JWTs can't do without a deny-list (which you'd keep… in Redis).

## Try it

1. Click **Log in as a customer** (a random customer from PostgreSQL, no password — it's a demo).
2. Click **Continue on web-b**: *logged in on* says web-a, *this request on* says web-b. Same session.
   (Cookies are per host, not per port, so `localhost:3200` and `localhost:3201` share the cookie.)
3. Reload a few times: *requests* goes up and the TTL jumps back to 1800 s each time.
4. Add products to the cart on both instances; it's one cart.
5. In Redis Insight, open `session:…` — a hash with a TTL. Try `redis-cli -p 6380 TTL session:<id>`.
6. Set the TTL low to see expiry: `redis-cli -p 6380 EXPIRE session:<id> 5`, wait, reload → logged out.

## Production notes

- **Session id:** at least 128 bits from a CSPRNG (the demo uses 192). Regenerate it on login and on
  privilege changes (prevents session fixation). Cookie: `HttpOnly`, `Secure`, `SameSite=Lax` or `Strict`.
- **Persistence:** with AOF enabled (as in this stack) sessions survive a Redis restart. Without it a
  restart logs everyone out — sometimes acceptable.
- **Memory policy:** sessions have a TTL, so under `volatile-lru` they *can* be evicted under memory
  pressure. Size Redis so that never happens, or use `noeviction` on a dedicated session instance.
- **Absolute timeout:** sliding expiry alone lets an active session live forever. Store `loginAt` (as
  the demo does) and reject sessions older than e.g. 12 hours.
- Frameworks have ready-made Redis session stores (`connect-redis`, Spring Session, Django, Rails,
  `nuxt-auth-utils` with an unstorage Redis driver) — this demo does it by hand to show the commands.
