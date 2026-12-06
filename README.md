# Redis — 10 use cases

A Docker stack that demonstrates ten things Redis is great at, each as a working demo that shows the
exact Redis commands it executed. The list of use cases follows the YouTube video
[*10 Redis use cases*](https://www.youtube.com/watch?v=OuPQcN0q_tA).

![The Distributed Locks demo: 40 buyers hit web-a and web-b at once for 10 items. Without a lock 40 are sold; with a Redis lock exactly 10.](docs/images/locks-demo.png)

| # | Use case | Redis building blocks | Docs |
|---|---|---|---|
| 1 | API Response Caching | `GET` / `SET EX`, rebuild lock against stampedes | [docs](docs/01-api-response-caching.md) |
| 2 | Distributed Locks | `SET NX PX`, Lua compare-and-delete, fencing tokens | [docs](docs/02-distributed-locks.md) |
| 3 | Session Storage | Hash + sliding `EXPIRE`, Set index | [docs](docs/03-session-storage.md) |
| 4 | Job Queues | Streams, consumer groups, `XACK`, `XAUTOCLAIM`, dead letters | [docs](docs/04-job-queues.md) |
| 5 | Rate Limiting | fixed window, sliding log, token bucket (`MULTI` / Lua) | [docs](docs/05-rate-limiting.md) |
| 6 | Real-Time Analytics | counters, HyperLogLog, sorted sets, bitmaps | [docs](docs/06-real-time-analytics.md) |
| 7 | Real-Time Leaderboards | sorted sets: `ZINCRBY`, `ZREVRANGE`, `ZREVRANK` | [docs](docs/07-real-time-leaderboards.md) |
| 8 | Feature Flags | hashes + sets, local cache invalidated via `PUBLISH` | [docs](docs/08-feature-flags.md) |
| 9 | Pub/Sub Messaging | `PUBLISH` / `PSUBSCRIBE`, fan-out to SSE | [docs](docs/09-pub-sub-messaging.md) |
| 10 | AI Chat Memory | List as sliding window, `LTRIM`, TTL, token accounting | [docs](docs/10-ai-chat-memory.md) |

## The stack

```
                 ┌──────────── browser ────────────┐
                 │ :3200                     :3201 │
           ┌─────▼─────┐                   ┌─────▼─────┐        ┌──────────┐
           │   web-a   │                   │   web-b   │        │  worker  │ × 2
           │  Nuxt 4   │                   │  Nuxt 4   │        │  Node.js │
           └─────┬─────┘                   └─────┬─────┘        └────┬─────┘
                 └──────────────┬────────────────┴───────────────────┘
                     ┌──────────▼─────────┐        ┌──────────────────┐
                     │      Redis 8       │        │  PostgreSQL 18   │  ~8M rows
                     └──────────▲─────────┘        └────────▲─────────┘
                     Redis Insight :5542               pgAdmin :5051
```

| Service | Image | Purpose | URL |
|---|---|---|---|
| `web-a`, `web-b` | `redis-use-cases-web` (Nuxt 4) | UI + API routes; two instances of the same app | http://localhost:3200, http://localhost:3201 |
| `worker` | `redis-use-cases-worker` (Node 24) | Job-queue consumers (2 replicas) | `docker compose logs -f worker` |
| `redis` | `redis:8.8.4-alpine` | AOF persistence, 512 MB, `volatile-lru` | `redis-cli -p 6380` |
| `postgres` | `redis-use-cases-db` (PostgreSQL 18) | Source of truth, seeded on first start | via pgAdmin |
| `redisinsight` | `redis/redisinsight:3.10.1` | Redis GUI, database pre-registered | http://localhost:5542 |
| `pgadmin` | `redis-use-cases-pgadmin` (pgAdmin 9) | PostgreSQL GUI, server pre-registered | http://localhost:5051 |

All ports are bound to `127.0.0.1` only.

**Why two web instances?** Sessions, locks, rate limits, feature flags and pub/sub only become
interesting when several processes share state. Every page has an *open on web-a / web-b* switch in
the header, and several demos fire traffic at both instances at once.

## Run it

```bash
cp .env.example .env    # optional: change ports, dataset size, add ANTHROPIC_API_KEY
docker compose up -d --build
```

Open http://localhost:3200. On the very first start PostgreSQL seeds the dataset (about a minute);
the web containers wait until it is healthy. Follow it with `docker compose logs -f postgres`.

**AI Chat Memory:** set `ANTHROPIC_API_KEY` in `.env` for real Claude replies (default model
`claude-opus-5-5`, change with `AI_MODEL`). Without a key the demo uses a local mock reply that still
reads its memory from Redis.

### Dataset

Generated inside PostgreSQL with `generate_series` ([db/init/01-seed.sh](db/init/01-seed.sh)); sizes
are configurable in `.env` and only used on the first start of an empty volume.

| Table | Rows |
|---|---|
| `customers` | 300,000 |
| `products` | 10,000 (10 categories) |
| `orders` | 2,000,000 (skewed: some customers order a lot) |
| `order_items` | 6,000,000 |
| `flash_sales`, `flash_sale_orders` | the distributed-lock demo |

### Tools

- **Redis Insight** (http://localhost:5542): accept the licence screen on first visit; the stack's
  Redis is registered as *redis-use-cases*. Use *Browser* to inspect keys per use case (prefixes below),
  *Profiler* to watch commands live, *Pub/Sub* to listen on `chat:*`.
- **pgAdmin** (http://localhost:5051): no login (desktop mode, localhost only). The database is
  registered under *Demo → redisdemo (redis-use-cases)* with the password filled in.

### Portainer

* **Started from the CLI** (above): Portainer shows it under *Stacks* as `redis-use-cases` with
  limited control (containers, logs, console, start/stop).
* **Full control from Portainer**: run `docker compose build && docker compose push`
  (into the local registry on localhost:5000), then `docker compose down`
  (without `-v`), then paste [`portainer-stack.yml`](portainer-stack.yml) into
  *Stacks → Add stack → Web editor*. Name the stack exactly `redis-use-cases` so it keeps the
  existing volumes.
  Optionally add `ANTHROPIC_API_KEY` under *Environment variables*.
* After that, Portainer can't rebuild the images: after changing a Dockerfile or code that is
  baked into an image, run `docker compose build && docker compose push` and then
  *Update the stack* in Portainer.

## Key namespaces

| Prefix | Use case |
|---|---|
| `cache:*`, `lock:cache:*` | 1 caching |
| `lock:flash-sale:*` | 2 locks |
| `session:*`, `user:*:sessions` | 3 sessions |
| `queue:reports*`, `job:*`, `jobs:*`, `workers:heartbeat` | 4 job queues |
| `ratelimit:*` | 5 rate limiting |
| `analytics:*` | 6 analytics |
| `leaderboard:*` | 7 leaderboard |
| `flags:*`, `flag:*` | 8 feature flags |
| channels `chat:*`, `flags:changed` | 9 pub/sub (and 8) |
| `ai:*` | 10 AI chat memory |

## Project layout

```
docker-compose.yml        the stack
.env.example              ports, credentials, dataset size, optional API key
db/                       PostgreSQL image + seed script
pgadmin/                  pgAdmin image that pre-registers the database
worker/index.js           job-queue consumer (use case 4)
web/                      Nuxt 4 app
  app/pages/<use-case>.vue        one page per use case
  server/api/<use-case>/          the Redis logic, one folder per use case
  server/utils/                   shared helpers (clients, lock, rate limiter, flags, …)
  server/utils/trace.ts           records every Redis command for the "commands executed" panels
  server/plugins/redis-subscriber.ts  pub/sub subscriber (use cases 8 and 9)
docs/                     one write-up per use case
```

## Local development

```bash
docker compose up -d postgres redis
cd web && npm install
NUXT_DATABASE_URL=postgres://demo:change-me-demo@localhost:5432/redisdemo \
NUXT_REDIS_URL=redis://localhost:6380 npm run dev
```

(Expose Postgres on the host first, e.g. add `ports: ["127.0.0.1:5432:5432"]` to the `postgres` service.)

## Reset

```bash
docker compose down        # keep data
docker compose down -v     # also delete PostgreSQL, Redis, pgAdmin and Redis Insight volumes
```
