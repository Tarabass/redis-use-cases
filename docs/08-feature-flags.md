# 8. Feature Flags

> Turn features on, off or to 25% of users at runtime — and every instance knows within milliseconds.

**Demo:** http://localhost:3200/feature-flags · **Code:** [`web/server/utils/flags.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/flags.ts), [`web/server/api/flags/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/flags/), [`web/server/plugins/redis-subscriber.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/plugins/redis-subscriber.ts)

## The problem

Flags let you deploy code dark, roll out gradually, run A/B tests and switch off a broken feature
without a redeploy. Requirements:

1. A change must reach **all** instances quickly.
2. Evaluating a flag must be **almost free** — it happens on every request, often several times.
3. A user must get a **stable** answer (not flip between old and new checkout on every page).

## The pattern

**Storage** — one hash per flag plus an allow-list set:

```text
SADD flags:index new-checkout
HSET flag:new-checkout enabled 1 rollout 25 description "…" updatedAt … updatedBy web-a
SADD flag:new-checkout:allow 1 2
```

**Evaluation** — deterministic bucketing, no Redis call per evaluation:

```text
enabled? no                       -> off
user in allow-list?               -> on
fnv1a("new-checkout:" + userId) % 100 < rollout  -> on, else off
```

Because the bucket depends only on flag + user, raising the rollout from 25% to 50% keeps the first 25%
in and *adds* users; nobody flips back.

**Local cache + pub/sub invalidation** — each instance loads all flags once into memory. An update writes
to Redis and then publishes:

```text
MULTI
  HSET flag:new-checkout rollout 60 updatedAt … updatedBy web-a
EXEC
PUBLISH flags:changed new-checkout      -> 2   (receivers: web-a and web-b)
```

Every instance's subscriber connection (`SUBSCRIBE flags:changed`) drops the local cache; the next
evaluation reloads from Redis (`SMEMBERS` + pipelined `HGETALL`/`SMEMBERS`). So: no polling, no stale
flags for minutes, and normal requests never wait for Redis.

| Key | Type | Purpose |
|---|---|---|
| `flags:index` | Set | all flag names |
| `flag:<name>` | Hash | `enabled`, `rollout`, `description`, `updatedAt`, `updatedBy` |
| `flag:<name>:allow` | Set | customer ids that always get the flag |
| `flags:changed` | Pub/Sub channel | invalidation messages |

## Try it

1. Drag the **new-checkout** rollout from 25% to 60%: the receivers count shows 2 (one per instance),
   *Local cache per instance* flips to "invalidated" on **both** web-a and web-b.
2. **Evaluate again**: first call says "loaded from Redis", the next "local cache" (trace is empty: no Redis call).
3. Type `5, 7` in an allow-list and press Enter: those users turn on regardless of rollout.
4. Change a flag directly in Redis Insight or `redis-cli -p 6380 HSET flag:dark-mode enabled 0` — the
   instances won't notice until something publishes: `redis-cli -p 6380 PUBLISH flags:changed dark-mode`.
   That's why all writes should go through one code path.

## Production notes

- **Pub/Sub is fire-and-forget.** An instance that is reconnecting at that moment misses the message.
  Protect against that with a short cache TTL as a backstop (e.g. reload every 30–60 s) or a version
  counter (`INCR flags:version`) checked periodically.
- **Default when Redis is unreachable:** keep serving the last known flags; fall back to code defaults on cold start.
- **Audit trail:** `updatedBy`/`updatedAt` is the minimum; append changes to a Stream for history.
- Dedicated flag services (Unleash, Flagsmith, LaunchDarkly, OpenFeature providers) add targeting rules,
  UIs and analytics; several of them use Redis internally for exactly this.
