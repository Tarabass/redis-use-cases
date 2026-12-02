export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  // Client-rendered dashboard; all the Redis work happens in /server/api.
  ssr: false,
  app: {
    head: {
      title: 'Redis — 10 use cases',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
      link: [{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }],
    },
  },
  css: ['~/assets/main.css'],
  runtimeConfig: {
    // Overridden at runtime by NUXT_* environment variables (see docker-compose.yml).
    databaseUrl: 'postgres://demo:change-me-demo@localhost:5432/redisdemo',
    redisUrl: 'redis://localhost:6379',
    instanceName: 'local',
    peers: 'local=http://localhost:3000',
    anthropicApiKey: '',
    aiModel: 'claude-opus-5-5',
    public: {
      instanceLinks: 'local=http://localhost:3000',
      pgadminUrl: 'http://localhost:5051',
      redisinsightUrl: 'http://localhost:5542',
      docsUrl: 'https://github.com/Tarabass/redis-use-cases/blob/main/docs',
    },
  },
})
