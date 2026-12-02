# 10. AI Chat Memory

> LLM APIs are stateless. Give the chatbot a memory: a sliding window of the conversation in a Redis list.

**Demo:** http://localhost:3200/ai-chat-memory · **Code:** [`web/server/utils/ai.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/utils/ai.ts), [`web/server/api/ai/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/ai/)

## The problem

A model API like Claude's Messages API remembers nothing between requests: every request must contain
the conversation so far. That history has to live somewhere that is:

- **fast** (it's read on every turn, before the model call),
- **shared** (the next message may hit another app instance),
- **bounded** (sending 500 old messages costs tokens, money and latency),
- **self-cleaning** (abandoned conversations shouldn't pile up forever).

## The pattern

A **List** per conversation, in chronological order:

```text
RPUSH  ai:conv:<id>:messages '{"role":"user","content":"Hi, I am Sam…","ts":…}'
LRANGE ai:conv:<id>:messages -20 -1           -- the last 20 = the window sent to the model
  … call the model …
MULTI
  RPUSH   ai:conv:<id>:messages '{"role":"assistant","content":"…"}'
  LTRIM   ai:conv:<id>:messages -200 -1        -- cap stored history
  HINCRBY ai:conv:<id>:meta inputTokens 812    -- usage accounting
  EXPIRE  ai:conv:<id>:messages 86400          -- forget after a day of inactivity
  ZADD    ai:convs <now> <id>                  -- recent conversations
  LLEN    ai:conv:<id>:messages
EXEC
```

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `ai:conv:<id>:messages` | List of JSON | 24 h | full history (max 200) |
| `ai:conv:<id>:meta` | Hash | 24 h | createdAt, turns, token usage, model, last instance |
| `ai:convs` | Sorted Set | — | conversation id by last activity |

- **Short-term memory = the window.** Negative indexes make "last N" a single O(N) command.
  The UI greys out stored messages that fall outside the window: the model no longer sees them.
- The window must start with a `user` message (an API requirement), so leading assistant messages are dropped.
- If the model call fails, the user message is removed again (`RPOP`) so history matches what the model saw.
- **"Forget me"** is `DEL` — useful for privacy requests.

### The model call

With `ANTHROPIC_API_KEY` set, replies come from Claude via the official TypeScript SDK
(`@anthropic-ai/sdk`), model `claude-opus-5-5` by default (`AI_MODEL` in `.env`), with low effort for
short chat replies and server-side refusal fallbacks enabled. Only the *text* of earlier turns is
replayed, which keeps the stored history a plain, model-independent list that is safe to trim.

Without a key, a small local mock answers instead. It still reads its context from Redis, so the memory
demo works offline: tell it your name, chat a bit, then ask *"What's my name?"*.

## Try it

1. Say *"Hi, my name is Sam and I'm looking for a lamp."*, send a few more messages, then ask *"What's my name?"*.
2. Click **Continue this chat on web-b** — the conversation continues on the other instance.
3. Send more than 20 messages: the oldest ones turn grey ("outside the window") and the model can't see them anymore.
4. `docker compose restart web-a web-b` — the conversation is still there (it's in Redis, persisted with AOF).
5. In Redis Insight, open `ai:conv:<id>:messages` (List view) and `ai:conv:<id>:meta` (Hash).

## Beyond a sliding window

- **Summary memory:** when messages fall out of the window, ask the model to summarise them and keep the
  summary in the meta hash; send *summary + window*.
- **Long-term / semantic memory:** store embeddings of facts or past messages in Redis 8's vector search
  (`FT.CREATE … VECTOR`, `FT.SEARCH … KNN`) and retrieve the relevant ones per turn (RAG).
- **Semantic caching:** cache answers keyed by embedding similarity of the question (Redis LangCache, RedisVL).
- **Token budgets** instead of message counts: trim by estimated tokens, not by N messages.
