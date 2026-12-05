import { defineConfig } from 'vitest/config'

// Database tests: RLS and the SQL functions, against the local Supabase stack.
export default defineConfig({
  test: { include: ['tests/db/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false },
})
