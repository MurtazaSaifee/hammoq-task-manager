import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // MongoMemoryReplSet startup and first-run binary handling are slow.
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
})
