import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

async function officialStats(page: Page) {
  await page.goto('/#/login')
  await page.getByRole('button', { name: '관리자 대시보드', exact: true }).click()
  await page.getByLabel('데이터 출처', { exact: true }).selectOption('official')
}

test('official analytics shows sourced provisional arrivals and a separate monthly chart', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await officialStats(page)
  const card = page.locator('.arrival-card')
  const trend = page.locator('.arrival-trend')
  await expect(card.getByRole('heading')).toHaveText('일별 제주 입도 관광객')
  await expect(card).toContainText('32,632')
  await expect(card).toContainText('잠정치')
  await expect(card).toContainText('집계 기준일')
  await expect(card.locator('time').first()).toHaveAttribute('datetime', '2026-12-04')
  await expect(card.getByRole('link')).toHaveAttribute('href', /regSn=18/)
  await expect(trend).toContainText('확정치')
  await expect(trend.getByRole('listitem')).toHaveCount(10)
  await expect(trend.getByRole('link')).toHaveAttribute('href', /regSn=17/)
  for (const [locale, label] of [['en', 'Provisional'], ['ja', '暫定値']]) {
    await page.locator('header select').selectOption(locale)
    await expect(card).toContainText(label)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  const axe = await new AxeBuilder({ page }).include('.home-data').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(axe.violations.map(item => item.id)).toEqual([])
  const resetLocale = page.waitForResponse(response => response.url().endsWith('/api/account') && response.request().method() === 'PATCH')
  await page.locator('header select').selectOption('ko')
  expect((await resetLocale).ok()).toBe(true)
})

test('official analytics keeps the verified count visible when a refresh has failed', async ({ page, request }) => {
  const original = await (await request.get('/api/tourism/arrivals')).json()
  await page.route('**/api/tourism/arrivals', route => route.fulfill({ json: {
    ...original, data: { ...original.data, daily: { ...original.data.daily, state: 'failed', attemptedAt: '2026-12-05T03:00:00Z' } },
  } }))
  await officialStats(page)
  await expect(page.locator('.arrival-card')).toContainText('32,632')
  await expect(page.locator('.arrival-card').getByRole('status')).toContainText('갱신 실패')
})
