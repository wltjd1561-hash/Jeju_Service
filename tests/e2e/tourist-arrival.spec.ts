import { expect, test } from '@playwright/test'
import { defaultPrefs, type Place } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

const airport = 'anchor-jeju-airport'

test('a missed must-visit opens the original conditions and can be included after extending the deadline', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const catalog = (await (await request.get('/api/places/catalog')).json()).data as Place[]
  const snoopy = catalog.find(place => place.names.ko === '스누피가든' && place.state === 'verified')!
  const defaults = defaultPrefs()
  const prefs = { ...defaults, catalog: 'verified', end: defaults.start, dailyAnchors: true,
    mode: 'car', from: airport, to: airport, arrivalBy: '09:15', required: [snoopy.id] }
  await page.goto('/#/plan')
  await page.evaluate(value => localStorage.setItem('jeju.planPrefs', JSON.stringify(value)), prefs)
  await page.reload()
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  const warning = page.getByRole('region', { name: '이동·일정 시간 충돌' })
  await expect(warning).toContainText('일정에 넣지 못한 필수 방문지')
  await expect(warning).toContainText('스누피가든')
  await expect(warning).toContainText('마지막 날 도착 마감 전에')
  const originalDraft = page.url()
  await page.evaluate(value => localStorage.setItem('jeju.planPrefs', JSON.stringify(value)), defaults)
  await warning.getByRole('button', { name: '여행 조건 수정' }).click()
  await expect(page.getByText('이 일정의 여행 조건을 불러왔습니다.', { exact: false })).toBeFocused()
  await expect(page.getByRole('button', { name: '스누피가든 ×', exact: true })).toBeVisible()
  await page.getByText('상세 여행 조건', { exact: true }).click()
  await page.getByText('마지막 날 도착·반납 설정', { exact: true }).click()
  const deadline = page.getByLabel('도착 마감 시각 (선택)', { exact: true })
  await expect(deadline).toHaveValue('09:15')
  await deadline.fill('18:00')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.locator('.timeline').getByRole('link', { name: '스누피가든', exact: true })).toBeVisible()
  await expect(page.getByText('일정에 넣지 못한 필수 방문지', { exact: true })).toHaveCount(0)
  expect(page.url()).not.toBe(originalDraft)
  await page.goto(originalDraft)
  await expect(warning).toContainText('스누피가든')
})

test('the final bus lookup updates the arrival time and deadline warning and falls back on failure', async ({ page, request, baseURL }) => {
  const defaults = defaultPrefs()
  const catalog = (await (await request.get('/api/places/catalog')).json()).data as Place[]
  const start = catalog.find(place => place.id === 'jto-1188')!
  const trip = blank({ ...defaults, catalog: 'verified', mode: 'transit', dailyAnchors: true, to: airport, arrivalBy: '12:00' }, '공항행 버스', 'ai')
  trip.days[2].items = [{ ...itemAt(start, 9 * 60 + 16), duration: 50 }]
  await page.addInitScript(draft => localStorage.setItem('jeju.tripDraft.' + draft.id, JSON.stringify(draft)), trip)
  await page.route('**/api/runtime', async route => {
    const json = await (await route.fetch()).json()
    json.data.odsay = { origin: baseURL, key: 'test-browser-key' }
    await route.fulfill({ json })
  })
  let duration = 72
  await page.route('https://api.odsay.com/**', async route => {
    const headers = { 'access-control-allow-origin': baseURL! }
    if (duration === 0) return route.fulfill({ status: 429, headers })
    await route.fulfill({ headers, json: { result: { path: [{ pathType: 2, info: { totalTime: duration },
      subPath: [{ trafficType: 2, startName: '중문', endName: '제주국제공항', lane: [{ busNo: '600' }] }] }] } } })
  })
  await page.goto('/#/trips/new?draft=1&id=' + trip.id + '&day=3')
  const button = page.getByRole('button', { name: /버스 경로 조회.*중문관광단지.*제주국제공항/ })
  const expected = page.getByText(/예상 도착.*마감까지 여유/)
  await expect(expected).toContainText('11:43')
  await button.click()
  await expect(expected).toContainText(/11:18.*42.*ODsay/)
  await expect(page.getByText(/예상 소요.*72/)).toBeVisible()
  await page.getByRole('button', { name: '2일차', exact: true }).click()
  await expect(page.getByText(/ODsay 버스 조회 기준/)).toHaveCount(0)
  await page.getByRole('button', { name: '3일차', exact: true }).click()
  await expect(expected).toContainText(/11:18.*42.*ODsay/)
  duration = 124
  await button.click()
  await expect(page.getByRole('alert').filter({ hasText: '마지막 이동 시간이 부족합니다' })).toContainText(/12:10.*ODsay/)
  duration = 0
  await button.click()
  await expect(expected).toContainText(/11:43.*17.*추정/)
  await expect(page.getByText(/ODsay 버스 조회 기준/)).toHaveCount(0)
})
