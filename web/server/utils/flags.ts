import type Redis from 'ioredis'

// Use case 8 — Feature Flags.
//
//   flags:index           SET   of flag names
//   flag:<name>           HASH  enabled, rollout (0-100), description, updatedAt, updatedBy
//   flag:<name>:allow     SET   customer ids that always get the flag
//   flags:changed         pub/sub channel, message = flag name
//
// Every instance keeps flags in a local in-memory cache (evaluating a flag must
// be free: it happens on every request). A change is written to Redis and then
// PUBLISHed, so every instance drops its cache within milliseconds — no polling,
// no redeploy.

export const FLAGS_INDEX = 'flags:index'
export const FLAGS_CHANNEL = 'flags:changed'
export const flagKey = (name: string) => `flag:${name}`
export const allowKey = (name: string) => `flag:${name}:allow`

export interface Flag {
  name: string
  enabled: boolean
  rollout: number
  description: string
  allow: string[]
  updatedAt?: string
  updatedBy?: string
}

const DEFAULTS: Flag[] = [
  { name: 'new-checkout', enabled: true, rollout: 25, description: 'Redesigned one-page checkout', allow: ['1', '2'] },
  { name: 'dark-mode', enabled: true, rollout: 100, description: 'Dark theme for everyone', allow: [] },
  { name: 'ai-recommendations', enabled: false, rollout: 10, description: 'Claude-powered product suggestions', allow: ['1'] },
  { name: 'free-shipping', enabled: true, rollout: 50, description: 'Free shipping experiment (A/B)', allow: [] },
]

// ---- local, per-instance cache -------------------------------------------
const local = {
  flags: null as Flag[] | null,
  loadedAt: 0,
  loads: 0,
  invalidations: 0,
  lastInvalidation: null as null | { flag: string; at: number },
}

export function invalidateLocalFlags(flag: string) {
  local.flags = null
  local.invalidations++
  local.lastInvalidation = { flag, at: Date.now() }
}

export function localFlagState() {
  return {
    instance: instanceName(),
    cached: local.flags !== null,
    loadedAt: local.loadedAt,
    loads: local.loads,
    invalidations: local.invalidations,
    lastInvalidation: local.lastInvalidation,
    flags: local.flags?.map((f) => ({ name: f.name, enabled: f.enabled, rollout: f.rollout })) ?? null,
  }
}

export async function seedFlags(redis: Redis) {
  if ((await redis.scard(FLAGS_INDEX)) > 0) return
  const pipe = redis.multi()
  for (const f of DEFAULTS) {
    pipe.sadd(FLAGS_INDEX, f.name)
    pipe.hset(flagKey(f.name), { enabled: f.enabled ? 1 : 0, rollout: f.rollout, description: f.description, updatedAt: new Date().toISOString(), updatedBy: 'seed' })
    if (f.allow.length) pipe.sadd(allowKey(f.name), ...f.allow)
  }
  await pipe.exec()
}

export async function loadFlags(redis: Redis): Promise<Flag[]> {
  await seedFlags(redis)
  const names = (await redis.smembers(FLAGS_INDEX)).sort()
  const pipe = redis.pipeline()
  for (const n of names) pipe.hgetall(flagKey(n)).smembers(allowKey(n))
  const out = (await pipe.exec()) ?? []
  return names.map((name, i) => {
    const h = out[i * 2]![1] as Record<string, string>
    return {
      name,
      enabled: h.enabled === '1',
      rollout: Number(h.rollout ?? 0),
      description: h.description ?? '',
      updatedAt: h.updatedAt,
      updatedBy: h.updatedBy,
      allow: (out[i * 2 + 1]![1] as string[]).sort((a, b) => Number(a) - Number(b)),
    }
  })
}

/** Flags from the local cache; only goes to Redis after an invalidation. */
export async function getFlagsCached(redis: Redis): Promise<{ flags: Flag[]; fromCache: boolean }> {
  if (local.flags) return { flags: local.flags, fromCache: true }
  const flags = await loadFlags(redis)
  local.flags = flags
  local.loadedAt = Date.now()
  local.loads++
  return { flags, fromCache: false }
}

/** Deterministic 0-99 bucket per (flag, user): a user stays in or out as rollout grows. */
export function bucket(flag: string, userId: string): number {
  let h = 0x811c9dc5 // FNV-1a
  const s = `${flag}:${userId}`
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % 100
}

export function evaluate(flag: Flag, userId: string): { on: boolean; reason: string } {
  if (!flag.enabled) return { on: false, reason: 'disabled' }
  if (flag.allow.includes(userId)) return { on: true, reason: 'allow-list' }
  const b = bucket(flag.name, userId)
  return b < flag.rollout ? { on: true, reason: `bucket ${b} < ${flag.rollout}%` } : { on: false, reason: `bucket ${b} ≥ ${flag.rollout}%` }
}
