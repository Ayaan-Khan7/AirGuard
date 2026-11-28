/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // VITE_API_URL is baked into the JavaScript at BUILD time. A production build
  // without it would silently call http://127.0.0.1:8000 from every visitor's
  // browser, so fail the build loudly instead.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (command === 'build' && mode === 'production' && !env.VITE_API_URL) {
    throw new Error('VITE_API_URL is not set. Set it in Vercel (Project Settings -> Environment Variables) or .env.production.local.')
  }
  return {
    plugins: [react(), tailwindcss()],
    test: {
      environment: 'jsdom',
    },
  }
})
