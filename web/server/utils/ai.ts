import Anthropic from '@anthropic-ai/sdk'

// Use case 10 — AI Chat Memory.
//
//   ai:conv:<id>:messages   LIST  of JSON {role, content, ts}  (full history, capped)
//   ai:conv:<id>:meta       HASH  createdAt, turns, inputTokens, outputTokens, model
//   ai:convs                ZSET  conversation id, score = last activity (ms)
//
// LLM APIs are stateless: every request must carry the conversation so far.
// Redis is the fast, shared, expiring store for that history. We send only a
// sliding window of the most recent messages to bound cost and latency.

export const WINDOW = 20 // messages sent to the model per request
export const MAX_STORED = 200 // messages kept per conversation (LTRIM)
export const CONV_TTL = 24 * 3600 // conversations expire after a day of inactivity

export const convMessagesKey = (id: string) => `ai:conv:${id}:messages`
export const convMetaKey = (id: string) => `ai:conv:${id}:meta`
export const CONVS_INDEX = 'ai:convs'

export interface StoredMessage {
  role: 'user' | 'assistant'
  content: string
  ts: number
}

const SYSTEM = `You are a friendly shop assistant in a demo web shop. Keep answers short (at most 3 sentences).
The conversation history you receive is loaded from Redis; if the user asks what you remember, answer from that history.`

let client: Anthropic | null = null
function anthropic(): Anthropic | null {
  const { anthropicApiKey } = useRuntimeConfig()
  if (!anthropicApiKey) return null
  client ??= new Anthropic({ apiKey: anthropicApiKey })
  return client
}

export interface Reply {
  text: string
  mode: 'claude' | 'mock'
  model: string
  inputTokens: number
  outputTokens: number
}

export async function generateReply(window: StoredMessage[]): Promise<Reply> {
  const api = anthropic()
  if (!api) return mockReply(window)

  const model = useRuntimeConfig().aiModel
  // We replay only the text of earlier turns (no thinking blocks), which keeps the
  // stored history a plain, model-independent list that is safe to trim.
  const messages: Anthropic.Beta.BetaMessageParam[] = window.map((m) => ({ role: m.role, content: m.content }))
  const response = await api.beta.messages.create({
    model,
    max_tokens: 16000,
    system: SYSTEM,
    messages,
    output_config: { effort: 'low' }, // short chat replies don't need deep reasoning
    // If the model declines, the API retries the request on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  })

  if (response.stop_reason === 'refusal') {
    return { text: '(The model declined to answer this message.)', mode: 'claude', model: response.model, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
  }
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
  return { text, mode: 'claude', model: response.model, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
}

/** Offline fallback: proves the memory works without calling an LLM. */
function mockReply(window: StoredMessage[]): Reply {
  const last = window[window.length - 1]?.content ?? ''
  const earlierUser = window.slice(0, -1).filter((m) => m.role === 'user')
  let name: string | undefined
  for (const m of earlierUser) {
    const match = /(?:my name is|i am|i'm|ik ben|mijn naam is)\s+([A-Z][\p{L}-]+)/iu.exec(m.content)
    if (match) name = match[1]
  }
  let text: string
  if (/what.*(my name|remember)|wat.*(mijn naam|onthoud)/i.test(last)) {
    text = name
      ? `You told me your name is ${name}. I can see ${window.length - 1} earlier messages in my Redis memory.`
      : `I have ${window.length - 1} earlier messages in memory, but you haven't told me your name yet.`
    if (earlierUser.length) text += ` Your first message in this window was: "${earlierUser[0]!.content.slice(0, 80)}".`
  } else {
    text = `${name ? `Thanks, ${name}! ` : ''}(Mock reply — set ANTHROPIC_API_KEY for real answers.) I received your message and ${window.length - 1} earlier messages from Redis.`
  }
  return { text, mode: 'mock', model: 'mock', inputTokens: 0, outputTokens: 0 }
}
