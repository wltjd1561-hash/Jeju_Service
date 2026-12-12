import { expect, test } from '@playwright/test'
import { haversine } from '../../src/domain/planning'
import type { AnchorResult, Trip } from '../../src/domain/model'

const live = process.env.JEJU_LIVE_ANCHOR_CHECK === '1'
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test.skip(!live, 'Opt-in requires a test Kakao Local REST key and a public lodging fixture')

test('live Kakao Local lookup of a public hotel, private trip restore and sharing', async ({ page, browser }) => {
  const name = process.env.JEJU_LIVE_LODGING_NAME
  const road = process.env.JEJU_LIVE_LODGING_ROAD
  const lot = process.env.JEJU_LIVE_LODGING_LOT
  if (!name || !road || !lot) throw Error('Configure JEJU_LIVE_LODGING_NAME, JEJU_LIVE_LODGING_ROAD, and JEJU_LIVE_LODGING_LOT for a public hotel.')
  const headers = { 'X-Jeju-Request': '1' }
  const runtime = await (await page.request.get('/api/runtime')).json()
  expect(runtime.data.anchorSearch).toBe('kakao')
  expect(runtime.data.production).toBe(false)

  async function search(query: string, method: 'address' | 'keyword'): Promise<AnchorResult[]> {
    const response = await page.request.post('/api/anchors/search', { headers, data: { query, method, scope: 'lodging' } })
    expect(response.ok(), 'Kakao Local returned HTTP ' + response.status()).toBe(true)
    const results = (await response.json()).data as AnchorResult[]
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(result => result.source === 'kakao' && result.method === method)).toBe(true)
    return results
  }
  const hotels = await search(name, 'keyword')
  const roads = await search(road, 'address')
  const lots = await search(lot, 'address')
  expect(roads.length).toBe(1)
  expect(lots.length).toBe(1)
  const point = roads[0]
  expect(haversine(point, lots[0])).toBeLessThan(0.25)
  expect(hotels.some(result => haversine(point, result) < 0.35)).toBe(true)

  await page.goto('/#/plan')
  await page.getByRole('group', { name: '첫날 출발지 (선택)', exact: true }).getByRole('button', { name: /제주국제공항/ }).click()
  const lodging = page.locator('.private-anchor-picker').filter({ has: page.getByRole('heading', { name: '숙소 위치 (선택)' }) })
  await lodging.getByRole('searchbox').fill(road)
  await lodging.getByRole('button', { name: '검색', exact: true }).click()
  await lodging.locator('.anchor-search-results button').first().click()
  await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
  await page.getByText('상세 여행 조건', { exact: true }).click()
  await page.getByText('마지막 날 도착·반납 설정', { exact: true }).click()
  await page.getByRole('button', { name: /제주항 연안여객터미널.*111/ }).click()
  const generation = page.waitForResponse(response => response.url().endsWith('/api/plans/generate'))
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  const response = await generation
  expect(response.ok()).toBe(true)
  const trip = (await response.json()).data.trip as Trip
  expect(trip.days.length).toBe(3)
  expect(trip.prefs.lodging).toEqual({ query: road, method: 'address' })

  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 B', exact: true }).click()
  await expect(page).toHaveURL(/#\/trips$/)
  expect((await page.request.post('/api/trips', { headers, data: trip })).ok()).toBe(true)
  const restored = page.waitForResponse(value => value.url().endsWith('/api/anchors/resolve'))
  await page.goto('/#/trips/' + trip.id + '?day=2')
  const restoredResponse = await restored
  expect(restoredResponse.ok()).toBe(true)
  const restoredPoint = (await restoredResponse.json()).data as AnchorResult
  expect(restoredPoint.source).toBe('kakao')
  expect(haversine(restoredPoint, point)).toBeLessThan(0.001)
  const edges = page.locator('.timeline-edge')
  await expect(edges.first()).toContainText(restoredPoint.address)
  await page.getByRole('button', { name: '3일차', exact: true }).click()
  await expect(edges.last()).toContainText('제주항 연안여객터미널')

  const share = await page.request.post('/api/trips/' + trip.id + '/share', { headers })
  expect(share.ok()).toBe(true)
  const { data: { token } } = await share.json()
  const guest = await browser.newPage()
  try {
    const publicResponse = await guest.request.get(new URL('/api/share/' + token, page.url()).href)
    expect(publicResponse.ok()).toBe(true)
    const body = await publicResponse.text()
    expect([road, point.address, String(point.lat), String(point.lng), '"lodging"', '"points"'].every(value => !body.includes(value))).toBe(true)
    await guest.goto(new URL('/#/share/' + token, page.url()).href)
    await expect(guest.locator('.snapshot-list')).toBeVisible()
    await expect(guest.locator('main')).not.toContainText(point.address)
  } finally { await guest.close() }
})
