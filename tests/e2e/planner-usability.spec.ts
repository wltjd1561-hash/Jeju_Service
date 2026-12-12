import { expect, test } from '@playwright/test'
import { defaultPrefs, type Place } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

test('new AI draft fits verified road times and keeps the whole-trip estimate stable', async ({ page, request }) => {
  const places = (await (await request.get('/api/places/catalog')).json()).data as Place[]
  const [first, second] = places.filter(place => place.state === 'verified' && !place.island)
  const prefs = { ...defaultPrefs(), catalog: 'verified' as const, from: null, to: null, stay: null, required: [second.id], budget: null }
  const trip = blank(prefs, '도로 시간 검증', 'ai')
  trip.days[0].items = [{ ...itemAt(first, 600), duration: 60 }, { ...itemAt(second, 679), duration: 30, locked: true }]
  for (const place of [first, second]) Object.assign(place, { hours: undefined, hoursWeek: undefined, activityMonths: undefined, visitInfo: undefined, operationEvidence: undefined })
  await page.route('**/api/places/catalog', route => route.fulfill({ json: { mode: 'demo', data: places } }))
  await page.route('**/api/runtime', async route => {
    const response = await route.fetch()
    const payload = await response.json()
    await route.fulfill({ response, json: { ...payload, data: { ...payload.data, directions: true } } })
  })
  await page.route('**/api/plans/generate', route => route.fulfill({ json: { mode: 'demo', data: { trip, warnings: [] } } }))
  await page.route('**/api/routes/day', route => route.fulfill({ json: { mode: 'demo', data: [
    { from: first.id, to: second.id, km: 80, minutes: 24, state: 'live', source: '', at: null },
  ] } }))
  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 A', exact: true }).click()
  await expect(page).toHaveURL(/#\/trips$/)
  await page.goto('/#/plan')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.getByText('도로 이동시간에 맞춰 이날의 방문 시간을 조정했습니다.')).toBeVisible()
  await expect(page.getByText('11:24–11:54', { exact: false })).toBeVisible()
  await expect(page.getByRole('region', { name: '이동·일정 시간 충돌' })).toHaveCount(0)
  await expect(page.getByText('80.0 km', { exact: true })).toBeVisible()
  const total = page.getByText('여행 전체 예상 비용', { exact: false }).locator('..').locator('strong')
  const observed = await total.innerText()
  await page.getByRole('button', { name: '2일차', exact: true }).click()
  await expect(total).toHaveText(observed)
  await page.reload()
  await expect(page.getByText('11:24–11:54', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '빈 시간에 장소 추천', exact: true }).click()
  await expect(page.getByText('현재 예산·운영시간·이동 조건에 맞춰 추가할 장소를 찾지 못했습니다.', { exact: false })).toBeVisible()
  await expect(page.getByText('11:24–11:54', { exact: false })).toBeVisible()
})

test('mobile planner preserves trip length and shows the applied party and cutoff', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/plan')
  await page.getByLabel('시작일', { exact: true }).fill('2028-02-28')
  await expect(page.getByLabel('종료일', { exact: true })).toHaveValue('2028-03-01')
  await page.getByLabel('인원', { exact: true }).fill('4')
  await page.getByText('상세 여행 조건', { exact: true }).click()
  await page.getByLabel('도착 마감 시각 (선택)', { exact: true }).fill('12:00')
  await page.getByText('상세 여행 조건', { exact: true }).click()
  const summary = page.locator('.planner-condition-summary')
  await expect(summary).toContainText('인원 4')
  await expect(summary).toContainText('도착 마감 12:00')
  await page.getByRole('combobox', { name: '언어' }).selectOption('en')
  await expect(page.getByLabel('End date', { exact: true })).toHaveValue('2028-03-01')
  await expect(summary).toContainText('Arrival deadline 12:00')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ja')
  await expect(summary).toContainText('到着期限 12:00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
