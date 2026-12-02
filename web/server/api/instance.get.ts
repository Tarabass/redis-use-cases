// Which instance served this request, plus stack-wide stats for the overview page.
export default defineEventHandler(async () => {
  const redis = useRedis()
  const [info, dbsize] = await Promise.all([redis.info(), redis.dbsize()])
  const field = (name: string) => new RegExp(`^${name}:(.*)$`, 'm').exec(info)?.[1]?.trim()

  let pgStats: Record<string, number> | null = null
  try {
    const { rows } = await usePg().query(`
      SELECT relname AS table, reltuples::bigint AS rows
      FROM pg_class
      WHERE relname IN ('customers','products','orders','order_items') AND relkind = 'r'`)
    pgStats = Object.fromEntries(rows.map((r) => [r.table, r.rows]))
  } catch {
    pgStats = null
  }

  return {
    instance: instanceName(),
    redis: {
      version: field('redis_version'),
      usedMemory: field('used_memory_human'),
      maxMemory: field('maxmemory_human'),
      evictionPolicy: field('maxmemory_policy'),
      connectedClients: Number(field('connected_clients')),
      opsPerSec: Number(field('instantaneous_ops_per_sec')),
      keys: dbsize,
    },
    postgres: pgStats,
  }
})
