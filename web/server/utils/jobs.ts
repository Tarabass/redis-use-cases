// Use case 4 — Job Queues. Key names are shared with ../../worker/index.js.
export const JOB_STREAM = 'queue:reports'
export const JOB_GROUP = 'report-workers'
export const DEAD_STREAM = 'queue:reports:dead'
export const RECENT_JOBS = 'jobs:recent'
export const JOB_STATS = 'jobs:stats'
export const WORKER_HEARTBEATS = 'workers:heartbeat'
export const jobKey = (id: string) => `job:${id}`
