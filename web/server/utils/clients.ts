import pg from 'pg'
import Redis from 'ioredis'

// Return NUMERIC / BIGINT as JS numbers.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v))
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v))

let pool: pg.Pool | undefined
let redis: Redis | undefined

export function usePg(): pg.Pool {
  if (!pool) {
    const { databaseUrl } = useRuntimeConfig()
    pool = new pg.Pool({ connectionString: databaseUrl, max: 20, idleTimeoutMillis: 60_000 })
  }
  return pool
}

/** The shared command connection. Never use it for SUBSCRIBE or blocking commands. */
export function useRedis(): Redis {
  if (!redis) {
    const { redisUrl } = useRuntimeConfig()
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 })
  }
  return redis
}

/** A new, dedicated connection (needed for SUBSCRIBE: a subscribed connection can't run other commands). */
export function newRedisConnection(name: string): Redis {
  const { redisUrl } = useRuntimeConfig()
  return new Redis(redisUrl, { connectionName: name })
}

export function instanceName(): string {
  return useRuntimeConfig().instanceName
}

/** Parses "a=http://x,b=http://y" into [{ name, url }]. */
export function parsePairs(value: string): { name: string; url: string }[] {
  return value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf('=')
      return { name: p.slice(0, i), url: p.slice(i + 1) }
    })
}

export function peers() {
  return parsePairs(useRuntimeConfig().peers)
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const ms = (t0: number) => Math.round((performance.now() - t0) * 100) / 100
