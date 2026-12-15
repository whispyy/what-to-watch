import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { serviceWorkerPlugin } from './pwa/plugin.ts'

export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  server: {
    host: true, // reachable from a phone on the LAN during development
    // scripts/dev.mjs passes the API port, so several dev stacks can coexist.
    proxy: { '/api': `http://localhost:${process.env.WTW_API_PORT ?? 8097}` },
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
})
