import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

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
      // Don't watch native build output / deps — it blows past the OS file
      // watcher limit (ENOSPC) and isn't part of the web app.
      ignored: ['**/android/**', '**/dist/**', '**/node_modules/**'],
    },
  },
})
