import { readFileSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { createMockJellyfin } from './app.ts'

/**
 * `npm run dev:mock` starts this on :8096 (Jellyfin's default port). Users: alice/alice (history), bob/bob (new).
 * Set MOCK_VIDEO_FILE to a small H.264/AAC MP4 to make clips and trailers actually play in the browser, and
 * MOCK_HLS_DIR to an ffmpeg fMP4 HLS folder (main.m3u8 + init + segments) to make in-app transcodes play.
 */
const port = Number(process.env.MOCK_JELLYFIN_PORT ?? 8096)
const videoFile = process.env.MOCK_VIDEO_FILE
const videoBytes = videoFile ? new Uint8Array(readFileSync(videoFile)) : undefined
const hlsDir = process.env.MOCK_HLS_DIR || undefined

serve(
  { fetch: createMockJellyfin({ videoBytes, hlsDir }).fetch, port, hostname: '127.0.0.1' },
  (info) => {
    console.log(
      `[mock-jellyfin] Jellyfin 10.11.11 (fake) on http://127.0.0.1:${info.port}  ·  users: alice/alice, bob/bob` +
        (videoBytes ? `  ·  video: ${videoFile}` : '') +
        (hlsDir ? `  ·  HLS: ${hlsDir}` : ''),
    )
  },
)
