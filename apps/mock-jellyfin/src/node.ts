import { readFileSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createMockJellyfin } from './app.ts'
import { createMockTrakt } from './trakt.ts'

/**
 * `npm run dev:mock` starts this on :8096 (Jellyfin's default port). Users: alice/alice (sci-fi history), bob/bob
 * (new), carol/carol (comedy and animation). A fake Trakt API answers under /trakt (client ID `mock`).
 * Set MOCK_VIDEO_FILE to a small H.264/AAC MP4 to make clips and trailers actually play in the browser, and
 * MOCK_HLS_DIR to an ffmpeg fMP4 HLS folder (main.m3u8 + init + segments) to make in-app transcodes play.
 */
const port = Number(process.env.MOCK_JELLYFIN_PORT ?? 8096)
const videoFile = process.env.MOCK_VIDEO_FILE
const videoBytes = videoFile ? new Uint8Array(readFileSync(videoFile)) : undefined
const hlsDir = process.env.MOCK_HLS_DIR || undefined

const app = new Hono()
  .route('/trakt', createMockTrakt())
  .route('/', createMockJellyfin({ videoBytes, hlsDir }))

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(
    `[mock-jellyfin] Jellyfin 10.11.11 (fake) on http://127.0.0.1:${info.port}  ·  users: alice, bob, carol (password = name)  ·  Trakt: /trakt` +
      (videoBytes ? `  ·  video: ${videoFile}` : '') +
      (hlsDir ? `  ·  HLS: ${hlsDir}` : ''),
  )
})
