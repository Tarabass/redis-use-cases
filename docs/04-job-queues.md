# 4. Job Queues

> Reliable background jobs with Streams and consumer groups: at-least-once delivery, retries, a dead-letter queue.

**Demo:** http://localhost:3200/job-queues · **Code:** producer [`web/server/api/jobs/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/jobs/), consumer [`worker/index.js`](https://github.com/Tarabass/redis-use-cases/blob/main/worker/index.js)

## The problem

Some work shouldn't happen inside an HTTP request: generating a statement, sending email, resizing
images, calling slow APIs. You want to hand it off, return immediately, have N workers process it in
parallel, and **never lose a job** — not even when a worker crashes halfway.

## Why Streams (and not a List)

The classic `LPUSH` + `BRPOP` list queue is simple, but a job popped by a worker that then crashes is
gone. Redis **Streams** with a **consumer group** fix that:

- Each entry is delivered to exactly **one** consumer in the group.
- A delivered entry sits in the group's **Pending Entries List (PEL)** until the consumer `XACK`s it.
- Entries pending too long can be taken over by another consumer (`XAUTOCLAIM`).
- The stream is an append-only log: you can inspect it, replay it, and add more groups (e.g. an audit consumer).

## The pattern

**Producer** (web-a / web-b):

```text
XGROUP CREATE queue:reports report-workers 0 MKSTREAM    -- once (BUSYGROUP error = already exists)
HSET job:<id> status queued attempts 0 customerId 123 …
EXPIRE job:<id> 3600
XADD queue:reports MAXLEN ~ 10000 * jobId <id> customerId 123 failRate 0
```

**Consumer** (each `worker` replica, named `worker-<hostname>`):

```text
XAUTOCLAIM queue:reports report-workers worker-abc 5000 0-0 COUNT 5   -- adopt stuck jobs first
XREADGROUP GROUP report-workers worker-abc COUNT 1 BLOCK 2000 STREAMS queue:reports >
  … work …
MULTI
  HSET job:<id> status done result <json>
  XACK queue:reports report-workers <entry-id>                         -- done, remove from PEL
EXEC
```

On failure the worker does **not** ACK; the entry stays pending and is `XAUTOCLAIM`ed after 5 s for a
retry. After 3 attempts it is moved to `queue:reports:dead` (`XADD` + `XACK`).

| Key | Type | Purpose |
|---|---|---|
| `queue:reports` | Stream | the work items; group `report-workers` |
| `queue:reports:dead` | Stream | dead-letter queue (failed 3×) |
| `job:<id>` | Hash, 1 h TTL | job status, attempts, worker, result |
| `jobs:recent` | List | last 50 job ids, for the UI (`LPUSH` + `LTRIM`) |
| `jobs:stats` | Hash | counters: done / retried / dead |
| `workers:heartbeat` | Sorted Set | consumer → last-seen timestamp |

The blocking `XREADGROUP … BLOCK` runs on its **own connection**: a blocked connection can't run other commands.

## Try it

1. Click **Enqueue 50** and watch two workers share the work (`docker compose logs -f worker`).
2. Scale out: `docker compose up -d --scale worker=4` — more consumers appear, the queue drains faster.
3. Set **failure rate** to 50% and enqueue 20: jobs go *retrying* → *done*, some end up *dead*.
4. Crash test: `docker compose stop worker`, enqueue 10 (stream grows, nothing pending),
   `docker compose start worker` — all 10 get processed.
5. In Redis Insight open `queue:reports` → the *Stream* view shows entries, consumer groups, consumers and pending entries.
   Or: `redis-cli -p 6380 XINFO GROUPS queue:reports` and `XPENDING queue:reports report-workers`.

## Production notes

- **At-least-once:** a job can run twice (worker did the work but crashed before `XACK`). Make handlers
  **idempotent** (e.g. "set status done" rather than "add 1").
- **Choose the claim timeout > longest job**, or the job gets stolen while still running.
- **Trim** with `MAXLEN ~` or `MINID ~` so the stream doesn't grow forever. Trimming removes entries,
  not the PEL references; keep enough history for retries.
- **Delayed / scheduled jobs:** a sorted set with the run-at timestamp as score, moved into the stream by a scheduler.
- Higher-level libraries build on these primitives: BullMQ (Node), Celery / RQ (Python), Sidekiq (Ruby).
  Use one when you need priorities, rate-limited queues, cron, a dashboard.
- For very high throughput, cross-datacenter durability or long retention, look at Kafka, RabbitMQ or SQS.
