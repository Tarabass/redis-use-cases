<script setup lang="ts">
const { other } = useInstance()
const route = useRoute()
const conversationId = useState('ai-conv', () => '')
const history = ref<any>(null)
const last = ref<any>(null)
const text = ref('')
const busy = ref(false)
const error = ref('')

function newConversation() {
  conversationId.value = `conv-${Math.random().toString(36).slice(2, 10)}`
  history.value = null
  last.value = null
  if (import.meta.client) localStorage.setItem('ai-conv', conversationId.value)
}
async function load() {
  history.value = await $fetch('/api/ai/history', { query: { conversationId: conversationId.value } })
}
async function send() {
  if (!text.value.trim() || busy.value) return
  busy.value = true
  error.value = ''
  const message = text.value
  text.value = ''
  try {
    last.value = await $fetch('/api/ai/chat', { method: 'POST', body: { conversationId: conversationId.value, message } })
  } catch (e: any) {
    error.value = e?.data?.message ?? e.message
    text.value = message
  } finally {
    busy.value = false
    await load()
  }
}
async function forget() {
  last.value = await $fetch('/api/ai/history', { method: 'DELETE', query: { conversationId: conversationId.value } })
  await load()
}
function pick(id: string) {
  conversationId.value = id
  localStorage.setItem('ai-conv', id)
  load()
}
onMounted(() => {
  const saved = localStorage.getItem('ai-conv')
  if (saved) conversationId.value = saved
  else newConversation()
  load()
})
// Which stored messages fall inside the window that is sent to the model.
const windowStart = computed(() => Math.max(0, (history.value?.messages.length ?? 0) - (history.value?.window ?? 20)))
</script>

<template>
  <UseCase slug="ai-chat-memory">
    <template #how>
      <p>
        LLM APIs are stateless: each request must include the conversation so far. The history lives in a Redis <b>list</b>
        <code>ai:conv:&lt;id&gt;:messages</code>: <code>RPUSH</code> each message, <code>LRANGE key -20 -1</code> to load the last 20 as the
        model's context (the <b>sliding window</b> bounds cost and latency), <code>LTRIM</code> to cap storage and <code>EXPIRE</code> so
        abandoned conversations clean themselves up.
      </p>
      <p>
        Any instance can continue any conversation. Token usage is tracked in a hash; recent conversations in a sorted set.
        <template v-if="history && !history.aiEnabled"><b>No <code>ANTHROPIC_API_KEY</code> set</b> — replies come from a local mock that still reads its memory from Redis.</template>
        <template v-else-if="history?.aiEnabled">Replies come from Claude.</template>
      </p>
    </template>

    <div class="grid two">
      <div class="card">
        <div class="row">
          <span class="small muted">conversation</span><code>{{ conversationId }}</code>
          <span class="spacer" />
          <button @click="newConversation">New</button>
          <button @click="forget">Forget (DEL)</button>
        </div>
        <div class="chat">
          <p v-if="!history?.messages.length" class="muted small">Try: “Hi, my name is Sam and I'm looking for a lamp.” … then a few messages later: “What's my name?”</p>
          <div v-for="(m, i) in history?.messages" :key="i" class="msg" :class="[m.role, { outside: Number(i) < windowStart }]">
            <div class="meta">{{ m.role }} · #{{ i }} <span v-if="Number(i) < windowStart">· outside the window (not sent)</span></div>
            <div>{{ m.content }}</div>
          </div>
        </div>
        <p v-if="error" class="error">{{ error }}</p>
        <form class="row" @submit.prevent="send">
          <input v-model="text" placeholder="Message…" style="flex: 1" :disabled="busy" />
          <button class="primary" type="submit" :disabled="busy">{{ busy ? 'Thinking…' : 'Send' }}</button>
        </form>
        <div class="row" style="margin-top: 8px">
          <a v-if="other" class="btn" :href="other.url + route.fullPath">Continue this chat on {{ other.name }} →</a>
        </div>
      </div>

      <div class="card">
        <h2>Memory in Redis</h2>
        <div class="stats">
          <Stat label="stored messages (LLEN)" :value="history?.messages.length" />
          <Stat label="sent to model (window)" :value="last?.windowSent ?? Math.min(history?.messages.length ?? 0, history?.window ?? 20)" tone="accent" :hint="`max ${history?.window}`" />
          <Stat label="TTL" :value="history?.ttl > 0 ? `${Math.round(history.ttl / 3600)} h` : '—'" />
          <Stat label="turns" :value="history?.meta?.turns ?? 0" />
          <Stat label="tokens in / out" :value="`${history?.meta?.inputTokens ?? 0} / ${history?.meta?.outputTokens ?? 0}`" />
          <Stat label="model" :value="history?.meta?.model ?? (history?.aiEnabled ? '—' : 'mock')" />
        </div>
        <p v-if="last?.instance" class="small">Last turn served by <b>{{ last.instance }}</b>.</p>
        <RedisTrace :trace="last?.trace" title="Redis commands (last turn)" />
        <h3 style="margin-top: 14px">Recent conversations (ZREVRANGE ai:convs)</h3>
        <div class="row small">
          <button v-for="c in history?.conversations" :key="c.id" :class="{ primary: c.id === conversationId }" @click="pick(c.id)">{{ c.id }}</button>
        </div>
      </div>
    </div>
  </UseCase>
</template>

<style scoped>
.chat { height: 380px; overflow-y: auto; background: var(--panel-2); border-radius: 8px; padding: 10px; margin: 12px 0; display: flex; flex-direction: column; gap: 8px; }
.msg { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; max-width: 88%; white-space: pre-wrap; }
.msg.user { align-self: flex-end; border-color: var(--accent); }
.msg.outside { opacity: 0.45; }
.meta { font-size: 11.5px; color: var(--muted); margin-bottom: 2px; }
</style>
