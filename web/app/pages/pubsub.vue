<script setup lang="ts">
const { name, other } = useInstance()
const route = useRoute()
const room = ref('lobby')
const user = ref(['Ada', 'Linus', 'Grace', 'Ken', 'Barbara'][Math.floor(Math.random() * 5)]!)
const text = ref('')
const messages = ref<any[]>([])
const lastPublish = ref<any>(null)
const stats = ref<any>(null)
const connected = ref(false)
let es: EventSource | null = null

function connect() {
  es?.close()
  messages.value = []
  es = new EventSource(`/api/pubsub/stream?room=${encodeURIComponent(room.value)}`)
  es.addEventListener('hello', () => (connected.value = true))
  es.onmessage = (e) => {
    messages.value = [...messages.value, JSON.parse(e.data)].slice(-100)
  }
  es.onerror = () => (connected.value = false)
}
async function send() {
  if (!text.value.trim()) return
  lastPublish.value = await $fetch('/api/pubsub/publish', { method: 'POST', body: { room: room.value, user: user.value, text: text.value } })
  text.value = ''
  stats.value = await $fetch('/api/pubsub/stats')
}
async function sendBot() {
  lastPublish.value = await $fetch('/api/pubsub/publish', { method: 'POST', body: { room: room.value, user: 'bot', text: `ping at ${new Date().toLocaleTimeString()}` } })
}
watch(room, connect)
onMounted(async () => {
  connect()
  stats.value = await $fetch('/api/pubsub/stats')
})
onBeforeUnmount(() => es?.close())
</script>

<template>
  <UseCase slug="pubsub">
    <template #how>
      <p>
        <code>PUBLISH chat:&lt;room&gt; &lt;json&gt;</code> delivers a message to every connection subscribed to that channel.
        Each web instance holds <b>one</b> subscriber connection (<code>PSUBSCRIBE chat:*</code>) and forwards messages to its
        own browsers over Server-Sent Events. So a message posted on web-a reaches users connected to web-b.
      </p>
      <p>
        Pub/Sub is <b>fire-and-forget</b>: no history, no acknowledgements. A subscriber that is offline misses the message.
        Need durability or replay? Use a Stream (use case 4).
      </p>
    </template>

    <div class="grid two">
      <div class="card">
        <div class="row">
          <label>room <select v-model="room"><option>lobby</option><option>support</option><option>random</option></select></label>
          <label>name <input v-model="user" style="width: 110px" /></label>
          <span class="pill" :class="connected ? 'good' : 'bad'">{{ connected ? `SSE connected to ${name}` : 'disconnected' }}</span>
        </div>
        <div class="chat">
          <p v-if="!messages.length" class="muted small">No messages yet. Open this page on the other instance too, and chat between them.</p>
          <div v-for="m in messages" :key="m.id" class="msg" :class="{ mine: m.user === user }">
            <div class="meta"><b>{{ m.user }}</b> · published by <span class="instance-badge" :data-instance="m.publishedBy">{{ m.publishedBy }}</span> → delivered by <span class="instance-badge" :data-instance="m.deliveredBy">{{ m.deliveredBy }}</span> · {{ m.receivedAt - m.at }} ms</div>
            <div>{{ m.text }}</div>
          </div>
        </div>
        <form class="row" @submit.prevent="send">
          <input v-model="text" placeholder="Type a message…" style="flex: 1" />
          <button class="primary" type="submit">Publish</button>
        </form>
        <div class="row" style="margin-top: 8px">
          <a v-if="other" class="btn" :href="other.url + route.fullPath" target="_blank">Open on {{ other.name }} in a new tab ↗</a>
          <button @click="sendBot">Send a bot ping</button>
        </div>
      </div>
      <div class="card">
        <h2>Channels with subscribers</h2>
        <p class="small muted">Distinct subscribed patterns (PUBSUB NUMPAT): <b>{{ stats?.patternSubscriptions }}</b> — every web instance subscribes to <code>chat:*</code>; the receiver count of each PUBLISH shows how many connections got it.</p>
        <ul class="small"><li v-for="(n, ch) in stats?.channels" :key="ch"><code>{{ ch }}</code>: {{ n }} subscriber(s)</li></ul>
        <template v-if="lastPublish">
          <p class="small">Last PUBLISH reached <b>{{ lastPublish.receivers }}</b> subscriber connection(s).</p>
          <RedisTrace :trace="lastPublish.trace" />
        </template>
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.chat { height: 360px; overflow-y: auto; background: var(--panel-2); border-radius: 8px; padding: 10px; margin: 12px 0; display: flex; flex-direction: column; gap: 8px; }
.msg { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; max-width: 85%; }
.msg.mine { align-self: flex-end; border-color: var(--accent); }
.meta { font-size: 11.5px; color: var(--muted); margin-bottom: 2px; }
.meta .instance-badge { font-size: 11px; padding: 0 5px; }
</style>
