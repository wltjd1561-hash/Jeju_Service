import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const liveAnchors = process.env.JEJU_LIVE_ANCHOR_CHECK === '1'
const localKey = process.env.KAKAO_LOCAL_REST_API_KEY
if (liveAnchors && !localKey?.trim()) throw Error('Set KAKAO_LOCAL_REST_API_KEY in the test server environment.')
const port = 3137
const url = 'http://127.0.0.1:' + port
const chromium = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45000,
  expect: { timeout: 6500 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: url, browserName: 'chromium', launchOptions: { executablePath: chromium, args: ['--no-sandbox'] },
    viewport: { width: 1440, height: 950 }, trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  webServer: {
    url: url + '/api/health', command: 'npm run dev -- --port ' + port,
    env: { DEMO_DB: ':memory:', DEMO_ANCHOR_SEARCH: liveAnchors ? '0' : '1', KAKAO_LOCAL_REST_API_KEY: liveAnchors ? localKey! : '' }, timeout: 25000, reuseExistingServer: false,
  },
})
