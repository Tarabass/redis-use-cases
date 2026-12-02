import type Redis from 'ioredis'
import { randomUUID } from 'node:crypto'

// Release only if we still own the lock. GET + DEL must be atomic, otherwise we
// could delete a lock that expired and was taken by someone else in between.
const RELEASE_SCRIPT = `-- release-lock
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`

// Extend the TTL only if we still own the lock (for long critical sections).
const EXTEND_SCRIPT = `-- extend-lock
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0`

export interface LockOptions {
  /** Lock expiry. Protects against a crashed holder keeping the lock forever. */
  ttlMs: number
  /** How long to keep retrying before giving up (0 = try once). */
  waitMs?: number
  /** Base delay between retries; jitter is added to avoid thundering herds. */
  retryMs?: number
}

/**
 * Acquire a lock with SET key token NX PX ttl. Returns the token (needed to
 * release) or null when the lock could not be acquired in time.
 */
export async function acquireLock(redis: Redis, key: string, opts: LockOptions): Promise<{ token: string; attempts: number } | null> {
  const token = randomUUID()
  const deadline = Date.now() + (opts.waitMs ?? 0)
  let attempts = 0
  while (true) {
    attempts++
    const ok = await redis.set(key, token, 'PX', opts.ttlMs, 'NX')
    if (ok === 'OK') return { token, attempts }
    if (Date.now() >= deadline) return null
    const base = opts.retryMs ?? 25
    await sleep(base + Math.random() * base)
  }
}

export async function releaseLock(redis: Redis, key: string, token: string): Promise<boolean> {
  return (await redis.eval(RELEASE_SCRIPT, 1, key, token)) === 1
}

export async function extendLock(redis: Redis, key: string, token: string, ttlMs: number): Promise<boolean> {
  return (await redis.eval(EXTEND_SCRIPT, 1, key, token, ttlMs)) === 1
}
