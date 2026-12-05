import { expect, test } from '@playwright/test'
import { defaultPrefs, type Place } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

test('weather proposal displays its reason and issue time in Korean, English and Japanese after reloading', async ({ page, request }) => {
  const response = await request.get('/api/places/catalog')
  const places = (await response.json()).data as Place[]
  const outside = places.find(place => place.state === 'verified' && place.setting === 'outdoor')!
  const inside = places.find(place => place.state === 'verified' && place.setting === 'indoor')!
  const prefs = { ...defaultPrefs(), catalog: 'verified' as const }
  const weatherDraft = blank(prefs, 'Weather verification draft', 'ai')
  const alternative = itemAt(inside, 9 * 60, 'place', ['weatherIndoor'])
  weatherDraft.days[0].items = [alternative]
  weatherDraft.weatherChecks = [{ date: weatherDraft.days[0].date, place: outside.id, time: '09:00', risk: 'rain',
    action: 'substituted', result: { id: alternative.id, place: inside.id, time: alternative.time, duration: alternative.duration },
    evidence: { from: 'https://www.data.go.kr/data/15084084/openapi.do', issuedAt: '2026-12-05T02:00:00Z',
      validAt: '2026-12-05T04:00:00Z', checkedAt: '2026-12-05T03:00:00Z', precipitation: '1', wind: 5 },
  }]
  await page.route('**/api/plans/generate', route => route.fulfill({ json: { mode: 'demo', data: { trip: weatherDraft, warnings: [] } } }))
  await page.goto('/#/plan?catalog=verified')
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: '다음', exact: true }).click()
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Weather verification draft')
  await page.reload()
  const notes = page.locator('details').filter({ has: page.locator('a[href$="15084084/openapi.do"]') })
  for (const [locale, reason, issuance, width] of [
    ['ko', '예보에 따른 실내 대안', '예보 발표', 1440],
    ['en', 'Indoor alternative based on the forecast', 'Issued', 390],
    ['ja', '予報に基づく屋内の代替案', '予報発表', 360],
  ] as const) {
    await page.setViewportSize({ width, height: 840 })
    await page.locator('header select').selectOption(locale)
    await expect(notes).toContainText(reason)
    await expect(notes).toContainText(issuance)
    await expect(notes.locator('time').first()).toHaveAttribute('datetime', '2026-12-05T02:00:00Z')
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.getByRole('button', { name: '2日目', exact: true }).click()
  await expect(page.getByText('この日に反映できる予報がないため、基本の旅程を表示します。')).toBeVisible()
})
