---
title: Ten things Redis is great at
---

A Docker stack with a working demo for each of ten Redis use cases. Each demo shows the exact Redis
commands it executed. Two copies of the same Nuxt 4 app share one Redis 8 and a PostgreSQL 18 database
with about 8 million rows, so you can watch state move between processes. Redis Insight and pgAdmin are
included for looking inside.

The list of use cases follows the YouTube video
[*10 Redis use cases*](https://www.youtube.com/watch?v=OuPQcN0q_tA).
Source code: [github.com/Tarabass/redis-use-cases](https://github.com/Tarabass/redis-use-cases).

![The Distributed Locks demo: 40 buyers hit web-a and web-b at once for 10 items. Without a lock 40 are sold; with a Redis lock exactly 10.](images/locks-demo.png)

## The use cases

| # | Use case | Redis building blocks |
|---|---|---|
| 1 | [API Response Caching](01-api-response-caching.md) | `GET` / `SET EX`, a rebuild lock against cache stampedes |
| 2 | [Distributed Locks](02-distributed-locks.md) | `SET NX PX`, Lua compare-and-delete, fencing tokens |
| 3 | [Session Storage](03-session-storage.md) | Hash with sliding `EXPIRE`, Set index |
| 4 | [Job Queues](04-job-queues.md) | Streams, consumer groups, `XACK`, `XAUTOCLAIM`, dead letters |
| 5 | [Rate Limiting](05-rate-limiting.md) | fixed window, sliding log, token bucket (`MULTI` / Lua) |
| 6 | [Real-Time Analytics](06-real-time-analytics.md) | counters, HyperLogLog, sorted sets, bitmaps |
| 7 | [Real-Time Leaderboards](07-real-time-leaderboards.md) | sorted sets: `ZINCRBY`, `ZREVRANGE`, `ZREVRANK` |
| 8 | [Feature Flags](08-feature-flags.md) | hashes and sets, local cache invalidated with `PUBLISH` |
| 9 | [Pub/Sub Messaging](09-pub-sub-messaging.md) | `PUBLISH` / `PSUBSCRIBE`, fan-out to Server-Sent Events |
| 10 | [AI Chat Memory](10-ai-chat-memory.md) | List as a sliding window, `LTRIM`, TTL, token accounting |

## Run the demos

The demos run on your own machine. You need Docker with Compose.

```bash
git clone https://github.com/Tarabass/redis-use-cases.git
cd redis-use-cases
docker compose up -d --build
```

Then open:

| What | URL |
|---|---|
| Demo app, instance A | http://localhost:3200 |
| Demo app, instance B | http://localhost:3201 |
| Redis Insight | http://localhost:5542 |
| pgAdmin | http://localhost:5051 |

On the first start PostgreSQL generates its dataset, which takes about a minute. The `localhost`
links in each write-up only work while the stack is running.
See the [README](https://github.com/Tarabass/redis-use-cases#readme) for configuration, the dataset
and the key layout.
