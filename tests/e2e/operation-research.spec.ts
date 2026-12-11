import { expect, test } from '@playwright/test'

test('place details show review visits and scoped operation periods', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/places/osm-node-12803428461')
  const review = page.locator('section.place-hours').filter({ has: page.getByRole('heading', { name: '방문 후기 기준' }) })
  await expect(review.locator('time[datetime="2026-09-19"]')).toBeVisible()
  await expect(review).toContainText('09:00–18:00')
  await page.locator('header select').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Based on a visitor review' })).toBeVisible()

  // 23:59:59 on the final day in Jeju.
  await page.clock.setFixedTime(new Date('2027-01-31T14:59:59Z'))
  await page.goto('/#/places/osm-way-375049062')
  await expect(page.getByText('Applicable period')).toBeVisible()
  await expect(page.locator('time[datetime="2027-01-31"]')).toBeVisible()
  await expect(page.getByText('아카이브 전시 무료', { exact: true })).toBeVisible()

  // Midnight in Jeju while the UTC calendar still reads January 31.
  await page.clock.setFixedTime(new Date('2027-01-31T15:00:00Z'))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Lee Jung|이중섭미술관/i)
  await expect(page.getByText('Applicable period')).toHaveCount(0)
  await expect(page.getByText('아카이브 전시 무료', { exact: true })).toHaveCount(0)

  await page.goto('/#/places/jto-4138')
  const seasonal = page.locator('section.place-hours').filter({ has: page.getByRole('heading', { name: 'Seasonal opening hours' }) })
  await expect(seasonal.getByRole('listitem').filter({ hasText: '09:00–17:30' })).toContainText('Last entry 15:00')
  await expect(seasonal.getByRole('listitem').filter({ hasText: '09:00–18:00' })).toContainText('Last entry 16:30')
  await expect(page.getByRole('heading', { name: 'Hours by day' })).toHaveCount(0)

  await page.goto('/#/places/osm-way-1075451809')
  await expect(seasonal.getByRole('listitem').filter({ hasText: '09:00–18:00' })).toContainText('Last entry 17:00')
  await expect(seasonal.getByRole('listitem').filter({ hasText: '09:00–19:00' })).toContainText('Last entry 18:00')
  await expect(page.getByText('제주특별자치도 제주시 구좌읍 금백조로 930', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('admission details show the verified rate, source and free admission on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/places/osm-way-290489123')
  const admission = page.locator('dl.facts > div').filter({ has: page.getByText('입장·체험', { exact: true }) })
  await expect(admission).toContainText('18,000')
  await expect(admission).toContainText('개인 성인 1명 기준')
  const details = page.locator('section.place-hours').filter({ has: page.getByRole('heading', { name: '입장료 상세' }) })
  await expect(details).toContainText('14,000')
  await expect(details).toContainText('11,000')
  await expect(details.getByRole('link', { name: '입장료 출처' })).toHaveAttribute('href', 'https://kr.artemuseum.com/jeju')
  await expect(details.locator('time[datetime="2026-12-11"]')).toBeVisible()
  await page.locator('header select').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Admission details' })).toBeVisible()
  await page.goto('/#/places/osm-way-375190745')
  await expect(page.locator('dl.facts > div').filter({ has: page.getByText('Admission', { exact: true }) })).toContainText('Free')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
