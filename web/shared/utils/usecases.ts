export interface UseCase {
  n: number
  slug: string
  title: string
  tagline: string
  structures: string[]
  doc: string
}

export const USE_CASES: UseCase[] = [
  { n: 1, slug: 'caching', title: 'API Response Caching', tagline: 'Serve a 500 ms PostgreSQL report in ~1 ms, and stop a cache stampede.', structures: ['String', 'GET / SET EX', 'SET NX lock', 'TTL'], doc: '01-api-response-caching.md' },
  { n: 2, slug: 'locks', title: 'Distributed Locks', tagline: 'Two app instances, one flash sale with 10 items. Who oversells?', structures: ['SET NX PX', 'Lua compare-and-delete', 'INCR fencing token'], doc: '02-distributed-locks.md' },
  { n: 3, slug: 'sessions', title: 'Session Storage', tagline: 'Log in on web-a, stay logged in on web-b. Sliding expiry.', structures: ['Hash', 'EXPIRE', 'Set (index)', 'MULTI'], doc: '03-session-storage.md' },
  { n: 4, slug: 'job-queues', title: 'Job Queues', tagline: 'Reliable background jobs with Streams, consumer groups, retries and a dead-letter queue.', structures: ['Stream', 'XADD', 'XREADGROUP', 'XACK', 'XAUTOCLAIM'], doc: '04-job-queues.md' },
  { n: 5, slug: 'rate-limiting', title: 'Rate Limiting', tagline: 'Fixed window, sliding log and token bucket — exact across instances.', structures: ['INCR + PEXPIRE', 'Sorted Set', 'Hash', 'Lua'], doc: '05-rate-limiting.md' },
  { n: 6, slug: 'analytics', title: 'Real-Time Analytics', tagline: 'Count views, unique visitors and top products as events arrive.', structures: ['INCRBY', 'HyperLogLog', 'Sorted Set', 'Bitmap', 'Hash'], doc: '06-real-time-analytics.md' },
  { n: 7, slug: 'leaderboard', title: 'Real-Time Leaderboards', tagline: 'Rank 300k customers by spend; rank lookups in O(log n).', structures: ['Sorted Set', 'ZINCRBY', 'ZREVRANGE', 'ZREVRANK'], doc: '07-real-time-leaderboards.md' },
  { n: 8, slug: 'feature-flags', title: 'Feature Flags', tagline: 'Toggle and roll out features at runtime; every instance updates instantly.', structures: ['Hash', 'Set', 'PUBLISH invalidation'], doc: '08-feature-flags.md' },
  { n: 9, slug: 'pubsub', title: 'Pub/Sub Messaging', tagline: 'Chat across instances: publish on one, receive on all.', structures: ['PUBLISH', 'PSUBSCRIBE', 'SSE fan-out'], doc: '09-pub-sub-messaging.md' },
  { n: 10, slug: 'ai-chat-memory', title: 'AI Chat Memory', tagline: 'Give a stateless LLM a memory: a sliding window of the conversation in Redis.', structures: ['List', 'RPUSH / LRANGE / LTRIM', 'Hash', 'Sorted Set', 'TTL'], doc: '10-ai-chat-memory.md' },
]
