import { expect, test } from '@playwright/test'

test('place details show review visits and scoped operation periods', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/places/osm-node-12803428461')
  const review = page.locator('section.place-hours').filter({ has: page.getByRole('heading', { name: '방문 후기 기준' }) })
  await expect(review.locator('time[datetime="2026-09-19"]')).toBeVisible()
  await expect(review).toContainText('09:00–18:00')
  await page.locator('header select').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Based on a visitor review' })).toBeVisible()

  await page.goto('/#/places/osm-way-375049062')
  await expect(page.getByText('Applicable period')).toBeVisible()
  await expect(page.locator('time[datetime="2027-01-31"]')).toBeVisible()
  await expect(page.getByText('아카이브 전시 무료', { exact: true })).toBeVisible()

  await page.goto('/#/places/jto-4138')
  await expect(page.getByText('3–10월 09:00–16:30 / 11–2월 09:00–15:00')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
