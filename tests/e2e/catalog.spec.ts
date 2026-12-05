import { expect, test } from '@playwright/test'

test('official catalog displays sourced hours, closures and facility flags on desktop and mobile', async ({ page, request }) => {
  const response = await request.get('/api/places?catalog=verified&q=' + encodeURIComponent('소암기념관'))
  const { data } = await response.json()
  const museum = data.items.find((place: { names: { ko: string } }) => place.names.ko === '소암기념관')
  expect(museum).toBeTruthy()
  await page.goto('/#/places/' + museum.id)
  await expect(page.getByRole('heading', { name: '소암기념관' })).toBeVisible()
  await expect(page.getByText('무료 · 개인 성인 1명 기준', { exact: true })).toBeVisible()
  const hours = page.locator('details').filter({ has: page.locator('summary', { hasText: '요일별 운영시간' }) })
  await hours.locator('summary').click()
  await expect(hours.locator('dl > div').filter({ hasText: '월요일' })).toContainText('휴무')
  await expect(hours.locator('dl > div').filter({ hasText: '화요일' })).toContainText('09:00–18:00')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/places/jto-3221')
  await expect(page.getByRole('heading', { name: '제주목관아' })).toBeVisible()
  const evidence = page.locator('details').filter({ has: page.locator('summary', { hasText: '추가 운영·편의 정보' }) })
  await evidence.locator('summary').click()
  await expect(evidence.getByRole('link', { name: '제주관광공사 관광콘텐츠' })).toHaveAttribute('href', /15041982/)
  await expect(evidence.locator('dl > div').filter({ hasText: '장애인용 엘리베이터' })).toContainText('없음')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
