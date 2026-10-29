import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// The strict CSP meta in index.html is for the built app. In dev, React Fast Refresh injects an
// inline script into index.html, which that policy would block, so the dev server drops the tag.
const cspOnlyInBuild = (): Plugin => ({
  name: 'csp-only-in-build',
  apply: 'serve',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replace(/\s*<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, ''),
  },
})

// In dev, the browser talks to Vite on :5173 and Vite forwards /api to the local API on :3001
// (see server/src/dev.ts). In production, CloudFront serves both on one origin (ADR-0001).
export default defineConfig({
  plugins: [react(), tailwindcss(), cspOnlyInBuild()],
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
})
