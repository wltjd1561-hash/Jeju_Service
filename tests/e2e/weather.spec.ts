import { expect, test } from '@playwright/test'
import { defaultPrefs, type Place } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

test('weather and the indoor replacement are visible before the timeline in Korean, English and Japanese after reloading', async ({ page, request }) => {
  const response = await request.get('/api/places/catalog')
  const places = (await response.json()).data as Place[]
  const outside = places.find(place => place.state === 'verified' && place.setting === 'outdoor')!
  const inside = places.find(place => place.state === 'verified' && place.setting === 'indoor')!
  const prefs = { ...defaultPrefs(), catalog: 'verified' as const }
  const weatherDraft = blank(prefs, 'Weather verification draft', 'ai')
  const alternative = itemAt(inside, 9 * 60, 'place', ['weatherIndoor'])
  weatherDraft.days[0].items = [alternative]
  const issuedAt = new Date(prefs.start + 'T05:00:00+09:00').toISOString()
  const validAt = new Date(prefs.start + 'T09:00:00+09:00').toISOString()
  weatherDraft.weatherChecks = [{ date: weatherDraft.days[0].date, place: outside.id, time: '09:00', risk: 'rain',
    action: 'substituted', result: { id: alternative.id, place: inside.id, time: alternative.time, duration: alternative.duration },
    evidence: { from: 'https://www.data.go.kr/data/15084084/openapi.do', issuedAt,
      validAt, checkedAt: issuedAt, precipitation: '1', wind: 5, temperature: 13, sky: 'overcast' },
  }]
  await page.route('**/api/plans/generate', route => route.fulfill({ json: { mode: 'demo', data: { trip: weatherDraft, warnings: [] } } }))
  await page.goto('/#/plan?catalog=verified')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Weather verification draft')
  await page.reload()
  const weather = page.locator('.weather-panel')
  const notes = weather.locator('details')
  await expect(notes).not.toHaveAttribute('open', '')
  await expect(weather).toContainText(outside.names.ko)
  await expect(weather).toContainText(inside.names.ko)
  await expect(weather.getByText('13 °C', { exact: true })).toBeVisible()
  const timeline = page.getByRole('heading', { name: '일정 타임라인' })
  expect((await weather.boundingBox())!.y).toBeLessThan((await timeline.boundingBox())!.y)
  for (const [locale, reason, issuance, rain, width] of [
    ['ko', '예보에 따른 실내 대안', '예보 발표', '비 예보', 1440],
    ['en', 'Indoor alternative based on the forecast', 'Issued', 'Rain forecast', 390],
    ['ja', '予報に基づく屋内の代替案', '予報発表', '雨の予報', 360],
  ] as const) {
    await page.setViewportSize({ width, height: 840 })
    await page.locator('header select').selectOption(locale)
    await expect(weather).toContainText(reason)
    await expect(weather).toContainText(rain)
    await expect(weather.locator('.weather-reading time')).toHaveAttribute('datetime', validAt)
    await notes.locator('summary').click()
    await expect(notes).toContainText(issuance)
    await expect(notes.locator('time').first()).toHaveAttribute('datetime', issuedAt)
    await notes.locator('summary').click()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.getByRole('button', { name: '2日目', exact: true }).click()
  await expect(weather).toContainText('この日に反映できる予報がないため、基本の旅程を表示します。')
  await expect(weather.locator('.weather-reading')).toHaveCount(0)
})
