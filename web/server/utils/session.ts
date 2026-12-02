import type { H3Event } from 'h3'

// Use case 3 — Session Storage.
export const SESSION_COOKIE = 'sid'
/** Idle timeout: every request pushes the expiry forward (sliding expiration). */
export const SESSION_TTL = 30 * 60

export const sessionKey = (id: string) => `session:${id}`
export const userSessionsKey = (customerId: string | number) => `user:${customerId}:sessions`

export function getSessionId(event: H3Event): string | undefined {
  return getCookie(event, SESSION_COOKIE)
}
