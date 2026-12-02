# 9. Pub/Sub Messaging

> Chat across instances: publish on web-a, receive on every browser connected to web-a *or* web-b.

**Demo:** http://localhost:3200/pubsub · **Code:** [`web/server/plugins/redis-subscriber.ts`](https://github.com/Tarabass/redis-use-cases/blob/main/web/server/plugins/redis-subscriber.ts), [`web/server/api/pubsub/`](https://github.com/Tarabass/redis-use-cases/tree/main/web/server/api/pubsub/)

## The problem

Real-time features (chat, notifications, live updates) keep a connection open between a browser and
*one* server instance (WebSocket or Server-Sent Events). When user A, connected to web-a, sends a
message, user B, connected to web-b, must receive it. The instances need a way to broadcast to each other.

## The pattern

```text
PUBLISH chat:lobby '{"user":"Ada","text":"hi","publishedBy":"web-a",…}'   -> 2 (receivers)
```

Each web instance opens **one dedicated subscriber connection** at startup (a connection in subscribe
mode can't run other commands):

```text
PSUBSCRIBE chat:*        -- pattern: every room
SUBSCRIBE  flags:changed -- use case 8 shares this connection
```

When a message arrives, the instance re-emits it on an in-process event bus; every open SSE connection
for that room writes it to its browser. One Redis subscription per instance, any number of browsers.

```text
browser ──POST /api/pubsub/publish──▶ web-a ──PUBLISH chat:lobby──▶ Redis
                                                                     │
                       ┌─────────────────────────────────────────────┴──────────┐
                       ▼                                                        ▼
              web-a subscriber                                         web-b subscriber
                       │ SSE                                                    │ SSE
                 browsers on web-a                                       browsers on web-b
```

Each message shows *published by* and *delivered by*, plus the delivery latency (typically a few ms).

| Name | Kind | Purpose |
|---|---|---|
| `chat:<room>` | channel | chat messages, JSON |
| `chat:*` | pattern subscription | one per web instance |

Introspection: `PUBSUB CHANNELS`, `PUBSUB NUMSUB <channel>`, `PUBSUB NUMPAT`.

## Fire-and-forget: know the semantics

- **No storage.** Redis forwards the message to whoever is subscribed *right now* and forgets it.
  Nobody listening → message gone. A browser that reconnects doesn't get what it missed.
- **At-most-once.** No acknowledgements, no retries.
- **Fast and cheap.** That's the upside: no memory used, sub-millisecond fan-out.

Need history, replay or guaranteed processing? Use a **Stream** (`XADD` + `XREAD`/`XREADGROUP`,
see use case 4). A common hybrid: store messages in a Stream (or capped List) for history and PUBLISH
for live delivery.

## Try it

1. Open http://localhost:3200/pubsub and http://localhost:3201/pubsub side by side and chat between them.
2. Check the *published by → delivered by* labels: a message sent on web-a is delivered to the web-b tab by web-b.
3. Publish from the terminal: `redis-cli -p 6380 PUBLISH chat:lobby '{"id":"x","user":"cli","text":"hello","publishedBy":"redis-cli","at":0}'`
4. Listen from the terminal: `redis-cli -p 6380 PSUBSCRIBE 'chat:*'` while chatting in the browser.
5. In Redis Insight, the *Pub/Sub* tab can subscribe and publish too.

## Production notes

- **Sharded Pub/Sub** (`SPUBLISH`/`SSUBSCRIBE`, Redis 7+) scales pub/sub in a Redis Cluster by keeping
  a channel on one shard instead of broadcasting to all nodes.
- **Keep messages small**; send ids and let clients fetch details if needed.
- **Socket.IO's Redis adapter**, Laravel broadcasting, ActionCable and others implement exactly this pattern.
- The subscriber must **reconnect and resubscribe** after a network blip (ioredis does this automatically).
