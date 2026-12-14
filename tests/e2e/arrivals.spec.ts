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

test('public source statuses distinguish enabled services from imported data and reference links', async ({ page }) => {
  let enabled = true
  await page.route('**/api/runtime', route => route.fulfill({ json: { data: {
    production: true, mapKey: enabled ? 'test-map' : null, directions: enabled,
    forecasts: enabled, anchorSearch: enabled ? 'kakao' : 'unavailable',
  }, mode: 'production' } }))
  await page.goto('/#/sources')
  const row = (name: string) => page.getByRole('row').filter({ hasText: name })
  await expect(row('Kakao Maps')).toContainText('사용 설정됨')
  await expect(row('Kakao Local API')).toContainText('사용 설정됨')
  await expect(row('Kakao Mobility')).toContainText('일부 구간 추정')
  await expect(row('KMA Forecast API')).toContainText('적용은 일정에서 확인')
  await expect(row('Korea Tourism Data Lab')).toContainText('참고 링크')
  await expect(row('Visit Jeju Open API')).toContainText('데이터 미연동')
  await expect(row('Visit Jeju Tourism Content CSV')).toContainText('CSV 일부 반영')
  await expect(row('Korea Tourism Open API')).toContainText('표본 검증')
  await expect(row('일별 제주 입도 관광객')).toContainText('2026-12-04')

  enabled = false
  await page.reload()
  await expect(row('Kakao Maps')).toContainText('데이터 미연동')
  await expect(row('KMA Forecast API')).toContainText('데이터 미연동')
})

test('matched place opens the Visit Jeju supplemental info only on request', async ({ page }) => {
  await page.route('**/api/runtime', route => route.fulfill({ json: { data: {
    production: true, mapKey: null, directions: false, forecasts: false, visitJeju: true,
  }, mode: 'production' } }))
  let requests = 0
  await page.route('**/api/places/osm-way-375168060/visit-jeju?*', route => {
    requests++
    return route.fulfill({ json: { mode: 'production', data: {
      data: { title: '오설록티뮤지엄 공식 안내', address: '제주특별자치도 서귀포시 안덕면 신화역사로 15', introduction: null },
      at: '2026-12-14T07:00:00Z', source: 'https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500457',
    } } })
  })
  await page.goto('/#/places/osm-way-375168060')
  const fetchOfficial = page.getByRole('button', { name: '공식 정보 조회', exact: true })
  await expect(fetchOfficial).toBeVisible()
  expect(requests).toBe(0)
  await fetchOfficial.click()
  await expect(page.getByText('오설록티뮤지엄 공식 안내', { exact: true })).toBeVisible()
  expect(requests).toBe(1)
  await expect(page.getByRole('heading', { name: '오설록티뮤지엄', exact: true, level: 1 })).toBeVisible()
})

test('TourAPI fee comparison shows conflicting adult fees without changing the existing admission', async ({ page }) => {
  await page.route('**/api/runtime', route => route.fulfill({ json: { data: {
    production: true, mapKey: null, directions: false, forecasts: false, tourApiFees: true,
  }, mode: 'production' } }))
  let requests = 0
  await page.route('**/api/places/museum-395c5e879b01c7a/tourapi-fee', route => {
    requests++
    return route.fulfill({ json: { mode: 'production', data: {
      state: 'conflict', current: 7500, candidate: 15000, checked: '2026-12-14T07:00:00Z',
      source: 'https://www.data.go.kr/data/15101578/openapi.do',
    } } })
  })
  await page.goto('/#/places/museum-395c5e879b01c7a')
  const compare = page.getByRole('region', { name: '한국관광공사 입장료 비교' })
  await expect(compare).toBeVisible()
  expect(requests).toBe(0)
  await compare.getByRole('button', { name: 'TourAPI 요금 조회' }).click()
  await expect(compare.getByRole('status')).toHaveText('두 자료의 금액이 다릅니다. 방문 전 운영기관 안내를 확인해 주세요.')
  await expect(compare).toContainText('7,500')
  await expect(compare).toContainText('15,000')
  expect(requests).toBe(1)
  await expect(page.getByRole('definition').filter({ hasText: '7,500' }).first()).toBeVisible()
})
