# 6. Real-Time Analytics

> Count views, unique visitors and trending products as events arrive — and read the dashboard in a few milliseconds.

**Demo:** http://localhost:3200/analytics · **Code:** [`web/server/api/analytics/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/analytics/), [`web/server/utils/analytics.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/analytics.ts)

## The problem

"How many views in the last minute? How many unique visitors today? What's trending right now?"
Answering that from raw events means `COUNT(DISTINCT …) … GROUP BY` over millions of rows on every
dashboard refresh. Real-time dashboards need the answer to be *already computed*.

## The pattern: aggregate on write

Every incoming event updates a handful of small, purpose-built structures — all in **one pipeline**
(one network round trip for hundreds of commands). Keys are **time-bucketed** and expire on their own.

| Question | Structure | Write | Read |
|---|---|---|---|
| views per second | String counter `analytics:views:<epoch-second>` | `INCRBY` | `MGET` of the last 60 keys |
| unique visitors | **HyperLogLog** `analytics:uv:<second>`, `analytics:uv:day:<date>` | `PFADD` | `PFCOUNT` (over many keys = union) |
| top products this hour | Sorted Set `analytics:top-products:<hour>` | `ZINCRBY` | `ZREVRANGE 0 9 WITHSCORES` |
| views per country | Hash `analytics:countries:<hour>` | `HINCRBY` | `HGETALL` |
| daily active customers | **Bitmap** `analytics:dau:<date>` (bit = customer id) | `SETBIT` | `BITCOUNT` |

```text
PIPELINE (one round trip)
  INCRBY  analytics:views:1796245262 183
  PFADD   analytics:uv:1796245262 1734 88211 …
  PFADD   analytics:uv:day:2026-12-02 1734 88211 …
  ZINCRBY analytics:top-products:2026-12-02T21 4 17
  HINCRBY analytics:countries:2026-12-02T21 NL 61
  SETBIT  analytics:dau:2026-12-02 1734 1
  EXPIRE  …
```

### HyperLogLog: counting uniques in 12 KB

A Set of visitor ids gives the exact count, but grows with every visitor (the demo shows ~120 KB for a
few thousand ids, and it keeps growing). A HyperLogLog estimates the count with a standard error of
**0.81%** using **at most 12 KB** — for 10 thousand or 10 billion uniques. `PFCOUNT` over several HLLs
returns the size of the *union*, so "unique visitors in the last 60 seconds" is one command over 60
per-second HLLs. The demo stores the day's visitors in both an HLL and a Set to compare accuracy and memory.

### Bitmaps: one bit per user

`SETBIT analytics:dau:2026-12-02 <customerId> 1` marks a customer as active. 300k customers = 37 KB.
`BITCOUNT` gives DAU; `BITOP AND` of seven daily bitmaps gives "active every day this week".

## Try it

1. Click **Start live traffic** and move the events/s slider. The chart, uniques and top products update every second.
2. Compare *HLL estimate* with *exact (SCARD)* and their memory use.
3. Look at the ingest trace: one `PIPELINE (… commands, 1 round trip)`.
4. In Redis Insight, browse `analytics:*`; note the TTLs on the per-second keys.
   `redis-cli -p 6380 PFCOUNT analytics:uv:day:$(date -u +%F)`

## Production notes

- **Pick bucket sizes per retention**: seconds for the last hour, minutes for the day, hours for the
  month. Roll up older buckets or let them expire.
- **Redis Stack / Redis 8 TimeSeries** (`TS.ADD`, `TS.RANGE … AGGREGATION`) does bucketing,
  downsampling and retention for you; this demo uses core types to show the mechanics.
- **Top-K / Count-Min Sketch** (Redis 8 probabilistic types) estimate heavy hitters with fixed memory
  when the set of items is huge.
- Keep the raw events elsewhere (PostgreSQL, a data warehouse, a Stream) if you need ad-hoc queries
  later; Redis holds the live aggregates.
