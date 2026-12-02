<script setup lang="ts">
const { other, name } = useInstance()
const route = useRoute()
const me = ref<any>(null)
const last = ref<any>(null)
const list = ref<any>(null)
const customerId = ref<number | null>(null)

async function refresh() {
  me.value = await $fetch('/api/session/me')
  list.value = await $fetch('/api/session/list')
}
async function login() {
  last.value = await $fetch('/api/session/login', { method: 'POST', body: { customerId: customerId.value || undefined } })
  await refresh()
}
async function addToCart() {
  last.value = await $fetch('/api/session/cart', { method: 'POST' })
  await refresh()
}
async function logout(everywhere = false) {
  last.value = await $fetch('/api/session/logout', { method: 'POST', query: everywhere ? { everywhere: '1' } : {} })
  await refresh()
}
onMounted(refresh)
const s = computed(() => me.value?.session)
</script>

<template>
  <UseCase slug="sessions">
    <template #how>
      <p>
        The browser only holds an opaque, random cookie (<code>sid</code>). Everything else lives in a Redis hash
        <code>session:&lt;sid&gt;</code> with a TTL of 30 minutes. Each request runs <code>HGETALL</code> and then
        <code>EXPIRE</code> again (sliding expiration), so active users stay logged in and idle sessions disappear on their own.
      </p>
      <p>
        Because no instance keeps sessions in memory, any instance can serve any user — no sticky sessions.
        Log in here, then open the same page on the other instance.
      </p>
    </template>

    <div class="grid two">
      <div class="card">
        <h2>Your session</h2>
        <template v-if="s">
          <div class="stats">
            <Stat label="logged in as" :value="s.name" />
            <Stat label="logged in on" :value="s.loginInstance" />
            <Stat label="this request on" :value="me.instance" tone="accent" />
            <Stat label="requests in session" :value="s.requests" />
            <Stat label="TTL (sliding)" :value="`${me.ttl} s`" />
            <Stat label="cart items" :value="s.cart.length" />
          </div>
          <p class="small muted">{{ s.email }} · {{ s.country }} · {{ s.segment }} · key <code>{{ me.sessionKey.slice(0, 22) }}…</code></p>
          <div class="row">
            <button @click="refresh">Reload session</button>
            <button @click="addToCart">Add random product to cart</button>
            <a v-if="other" class="btn primary" :href="other.url + route.fullPath">Continue on {{ other.name }} →</a>
          </div>
          <div class="row">
            <button @click="logout(false)">Log out</button>
            <button @click="logout(true)">Log out everywhere</button>
          </div>
          <ul v-if="s.cart.length" class="small">
            <li v-for="(p, i) in s.cart" :key="i">{{ p.name }} — €{{ p.price }}</li>
          </ul>
        </template>
        <template v-else>
          <p class="muted">{{ me?.expired ? 'Your session expired or was logged out elsewhere.' : `Not logged in on ${name}.` }}</p>
          <div class="row">
            <input v-model.number="customerId" type="number" placeholder="customer id (optional)" style="width: 210px" />
            <button class="primary" @click="login">Log in as a customer</button>
          </div>
          <p class="small muted">Demo login: no password. Picks a random customer from PostgreSQL if no id is given.</p>
        </template>
        <RedisTrace :trace="me?.trace" title="Redis commands (last session read)" />
      </div>

      <div class="card">
        <h2>Last action</h2>
        <RedisTrace v-if="last" :trace="last.trace" />
        <p v-else class="muted">Log in, add to cart or log out to see the commands.</p>
        <h2 style="margin-top: 18px">Active sessions ({{ list?.count ?? 0 }})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>key</th><th>user</th><th>login on</th><th class="num">req</th><th class="num">TTL</th></tr></thead>
            <tbody>
              <tr v-for="x in list?.sessions" :key="x.key"><td class="mono small">{{ x.key }}</td><td>{{ x.name }}</td><td>{{ x.loginInstance }}</td><td class="num">{{ x.requests }}</td><td class="num">{{ x.ttl }}s</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </UseCase>
</template>
