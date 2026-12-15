import { serve } from '@hono/node-server'
import { createMockJellyfin } from './app.ts'

/** `npm run dev -- --mock` starts this on :8096 (Jellyfin's default port). Users: alice/alice (history), bob/bob (new). */
const port = Number(process.env.MOCK_JELLYFIN_PORT ?? 8096)
serve({ fetch: createMockJellyfin().fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(
    `[mock-jellyfin] Jellyfin 10.11.11 (fake) on http://127.0.0.1:${info.port}  ·  users: alice/alice, bob/bob`,
  )
})
