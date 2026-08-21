import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Set VITE_USE_POLLING=1 (dev:pc) when Linux hits ENOSPC on file watchers. */
const usePolling = process.env.VITE_USE_POLLING === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
    watch: {
      usePolling,
      interval: usePolling ? 1000 : undefined,
      // Don't watch native build output / deps — blows past inotify limits (ENOSPC).
      ignored: [
        '**/node_modules/**',
        '**/dist/**',
        '**/.git/**',
        '**/android/**',
        '**/.gradle/**',
        '**/.cursor/**',
        '**/agent-transcripts/**',
      ],
    },
  },
})
