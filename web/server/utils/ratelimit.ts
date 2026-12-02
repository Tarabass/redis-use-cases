import type Redis from 'ioredis'

// Use case 5 — Rate Limiting. Three classic algorithms, all with the same
// budget: 10 requests per 10 seconds per client. Each check is ONE atomic
// round trip (MULTI or a Lua script), so concurrent requests on different
// instances can never both take the "last" slot.

export const LIMIT = 10
export const WINDOW_MS = 10_000

export type Algo = 'fixed' | 'sliding' | 'token'
export interface Decision {
  allowed: boolean
  remaining: number
  retryAfterMs: number
}

// Sliding window log: a sorted set of request timestamps (score = ms).
const SLIDING_SCRIPT = `-- sliding-window
local key, now, window, limit = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count < limit then
  redis.call('ZADD', key, now, ARGV[4])
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, 0, tonumber(oldest[2]) + window - now}`

// Token bucket: a hash {tokens, ts}; refills continuously at rate tokens/ms.
const TOKEN_SCRIPT = `-- token-bucket
local key, now, capacity, rate = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local b = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(b[1]) or capacity
local ts = tonumber(b[2]) or now
tokens = math.min(capacity, tokens + (now - ts) * rate)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', key, 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', key, math.ceil(capacity / rate))
local wait = 0
if allowed == 0 then wait = math.ceil((1 - tokens) / rate) end
return {allowed, math.floor(tokens), wait}`

export async function checkRateLimit(redis: Redis, algo: Algo, client: string): Promise<Decision & { key: string }> {
  const now = Date.now()
  if (algo === 'fixed') {
    // Fixed window: one counter per (client, window). Simple, but allows 2× the
    // limit across a window boundary (10 at 9.9 s + 10 at 10.1 s).
    const windowStart = Math.floor(now / WINDOW_MS) * WINDOW_MS
    const key = `ratelimit:fixed:${client}:${windowStart}`
    const res = await redis.multi().incr(key).pexpire(key, WINDOW_MS).exec()
    const count = res![0]![1] as number
    return {
      key,
      allowed: count <= LIMIT,
      remaining: Math.max(0, LIMIT - count),
      retryAfterMs: count <= LIMIT ? 0 : windowStart + WINDOW_MS - now,
    }
  }
  if (algo === 'sliding') {
    const key = `ratelimit:sliding:${client}`
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`
    const [allowed, remaining, retry] = (await redis.eval(SLIDING_SCRIPT, 1, key, now, WINDOW_MS, LIMIT, member)) as number[]
    return { key, allowed: allowed === 1, remaining: remaining!, retryAfterMs: Math.max(0, retry!) }
  }
  const key = `ratelimit:token:${client}`
  const rate = LIMIT / WINDOW_MS // 1 token per second
  const [allowed, remaining, retry] = (await redis.eval(TOKEN_SCRIPT, 1, key, now, LIMIT, rate)) as number[]
  return { key, allowed: allowed === 1, remaining: remaining!, retryAfterMs: retry! }
}
