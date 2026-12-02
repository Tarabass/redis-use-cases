import type Redis from 'ioredis'
import { exists as isRedisCommand } from '@ioredis/commands'

/**
 * Every API response in this demo carries a `trace`: the Redis commands the
 * handler ran, with their duration. The UI shows it under each use case so you
 * can see exactly which commands implement the pattern.
 */
export interface TraceEntry {
  cmd: string
  ms: number
  note?: string
}

const MAX_ARG = 80

function fmtArg(a: unknown): string {
  let s = typeof a === 'string' ? a : Buffer.isBuffer(a) ? '<buffer>' : JSON.stringify(a)
  s = s.replace(/\s+/g, ' ')
  if (s.length > MAX_ARG) s = s.slice(0, MAX_ARG - 1) + '…'
  return /\s/.test(s) || s === '' ? `"${s}"` : s
}

function fmt(cmd: string, args: unknown[]): string {
  const flat = args.flat()
  // EVAL: show the script by its leading comment instead of the full source.
  if (cmd === 'eval' && typeof flat[0] === 'string') {
    const name = /--\s*(\S+)/.exec(flat[0])?.[1] ?? 'script'
    return ['EVAL', `<${name}.lua>`, ...flat.slice(1).map(fmtArg)].join(' ')
  }
  return [cmd.toUpperCase(), ...flat.map(fmtArg)].join(' ')
}

function wrapPipeline(pipeline: any, trace: TraceEntry[], kind: string) {
  const queued: string[] = []
  const proxy: any = new Proxy(pipeline, {
    get(target, prop) {
      const val = Reflect.get(target, prop, target)
      if (typeof prop !== 'string' || typeof val !== 'function') return val
      if (prop === 'exec') {
        return async (...args: unknown[]) => {
          const t0 = performance.now()
          try {
            return await val.apply(target, args)
          } finally {
            const total = Math.round((performance.now() - t0) * 100) / 100
            const label = kind === 'multi' ? 'MULTI … EXEC' : 'PIPELINE'
            trace.push({ cmd: `${label} (${queued.length} commands, 1 round trip)`, ms: total })
            const shown = queued.slice(0, 8)
            for (const q of shown) trace.push({ cmd: `  ${q}`, ms: 0, note: 'queued' })
            if (queued.length > shown.length) trace.push({ cmd: `  … ${queued.length - shown.length} more`, ms: 0, note: 'queued' })
          }
        }
      }
      if (!isRedisCommand(prop)) return val.bind(target)
      return (...args: unknown[]) => {
        queued.push(fmt(prop, args))
        val.apply(target, args)
        return proxy
      }
    },
  })
  return proxy
}

/** Wraps a Redis client so that every command is recorded in `trace`. */
export function traced(client: Redis, trace: TraceEntry[]): Redis {
  return new Proxy(client, {
    get(target, prop) {
      const val = Reflect.get(target, prop, target)
      if (typeof prop !== 'string' || typeof val !== 'function') return val
      if (prop === 'multi' || prop === 'pipeline') {
        return (...args: unknown[]) => wrapPipeline(val.apply(target, args), trace, prop)
      }
      if (!isRedisCommand(prop)) return val.bind(target)
      return async (...args: unknown[]) => {
        const t0 = performance.now()
        try {
          return await val.apply(target, args)
        } finally {
          trace.push({ cmd: fmt(prop, args), ms: Math.round((performance.now() - t0) * 100) / 100 })
        }
      }
    },
  }) as Redis
}

/** Convenience for handlers: a traced client plus its trace array. */
export function useTracedRedis() {
  const trace: TraceEntry[] = []
  return { redis: traced(useRedis(), trace), trace }
}
