import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  use: { baseURL: 'http://localhost:4179', channel: 'chrome' },
  webServer: {
    command: 'pnpm build && pnpm preview --port 4179 --strictPort',
    url: 'http://localhost:4179',
    reuseExistingServer: false,
  },
})
