import { expect, test } from '@playwright/test'
import { defaultPrefs, type Place } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

test('transit itinerary shows both identified routes and estimates the missing segment across desktop and mobile', async ({ page }) => {
  const names = ['jeju-airport-terminal', 'osm-way-1071173810', 'osm-node-330006952', 'osm-node-2501640367']
  const { data: catalog } = await (await page.request.get('/api/places/catalog')).json() as { data: Place[] }
  const [airport, market, summit, coast] = names.map(id => catalog.find(place => place.id === id)!)
  expect(airport.names.ko).toBe('제주국제공항')
  await page.route('**/api/runtime', context => context.fulfill({ json: {
    mode: 'demo', data: { production: false, mapKey: null, directions: false, forecasts: false, transit: true },
  } }))
  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 A', exact: true }).click()
  await expect(page.locator('header a[href$=account]')).toBeVisible()
  const prefs = defaultPrefs()
  const trip = blank({ ...prefs, end: prefs.start, mode: 'transit', catalog: 'verified', from: airport.id, to: coast.id }, '제주 버스 검증')
  trip.days[0].items = [itemAt(market, 10 * 60), itemAt(summit, 14 * 60)]
  const leg = (from: Place, to: Place, bus: string, board: string, alight: string, minutes: number, walkingMinutes: number, transfers: number) => ({
    from: from.id, to: to.id, minutes, km: 4, state: 'live', source: 'https://lab.odsay.com/guide/releaseReference', at: new Date().toISOString(),
    transit: { walkingMinutes, transfers, walkingMeters: 200, steps: [
      { type: 'walk', minutes: walkingMinutes, meters: 200 },
      { type: 'bus', minutes: minutes - walkingMinutes, buses: [bus], board, alight },
    ] },
  })
  await page.route('**/api/routes/day', context => {
    expect(context.request().postDataJSON()).toEqual({ stops: names, mode: 'transit' })
    return context.fulfill({ json: { mode: 'demo', data: [
      leg(airport, market, '325', '제주국제공항3', '동문로터리·동문시장', 20, 3, 0),
      { from: market.id, to: summit.id, minutes: null, km: null, state: 'unknown', source: '', at: null },
      leg(summit, coast, '295', '성산리입구', '섭지코지', 58, 42, 0),
    ] } })
  })
  await page.evaluate(trip => localStorage.setItem('jeju.tripDraft.' + trip.id, JSON.stringify(trip)), trip)
  await page.goto('/#/trips/new?draft=1&id=' + trip.id)
  const legs = page.locator('details.bus-leg')
  await expect(legs).toHaveCount(2)
  await expect(page.locator('.bus-leg:not(details)')).toHaveCount(1)
  await expect(page.locator('.bus-leg:not(details)')).toContainText(/추정.*≈ [0-9]+/)
  for (const [i, expected] of [[0, ['20', '325', '제주국제공항3', '동문로터리·동문시장', '3']],
    [1, ['58', '295', '성산리입구', '섭지코지', '42']]] as const) {
    const detail = legs.nth(i)
    await expect(detail.locator('summary')).toContainText('예상 소요 ' + expected[0])
    await detail.locator('summary').click()
    for (const value of ['버스 ' + expected[1], '승차 ' + expected[2], '하차 ' + expected[3], '도보 ' + expected[4], '환승 횟수 0'])
      await expect(detail).toContainText(value)
    await expect(detail.getByRole('link', { name: '제주버스정보 공식 시간표' })).toHaveAttribute('href', 'https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('header select').selectOption('en')
  await expect(legs.first()).toContainText('Estimated duration')
  await page.locator('header select').selectOption('ja')
  await expect(legs.first()).toContainText('所要時間の目安')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('54-minute bus journey fits the new itinerary and warns instead of moving a locked 26-minute gap', async ({ page }) => {
  const { applyTransitTiming, byPlace } = await import('../../src/domain/planning')
  const { data: catalog } = await (await page.request.get('/api/places/catalog')).json() as { data: Place[] }
  const from = catalog.find(place => place.id === 'osm-node-330006952')!
  const to = catalog.find(place => place.id === 'osm-node-2501640367')!
  const preferences = { ...defaultPrefs(), start: '2026-12-06', end: '2026-12-06', mode: 'transit' as const, catalog: 'verified' as const, breaks: false }
  const original = blank(preferences, '성산 대중교통 검증', 'ai')
  original.days[0].items = [
    { ...itemAt(from, 9 * 60), duration: 60, locked: true },
    { ...itemAt(to, 10 * 60 + 26), duration: 45 },
  ]
  const roads = [{ from: from.id, to: to.id, km: 6.9, minutes: 54, state: 'live' as const,
    source: 'https://lab.odsay.com/guide/releaseReference', at: new Date().toISOString(),
    transit: { walkingMinutes: 42, walkingMeters: 1900, transfers: 0,
      steps: [{ type: 'bus' as const, minutes: 12, buses: ['295'], board: '성산리입구', alight: '섭지코지' }] },
  }]
  const locked = structuredClone(original)
  locked.id = crypto.randomUUID()
  locked.title = '성산 고정 일정 검증'
  locked.days[0].items[1].locked = true
  await page.route('**/api/runtime', context => context.fulfill({ json: { mode: 'demo',
    data: { production: false, mapKey: null, directions: false, forecasts: false, transit: true },
  } }))
  await page.route('**/api/routes/day', context => context.fulfill({ json: { mode: 'demo', data: roads } }))
  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 A', exact: true }).click()
  await expect(page.locator('header a[href$=account]')).toBeVisible()

  await page.locator('header select').selectOption('ko')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')

  const map = byPlace(catalog)
  const results = [original, locked].map(trip => applyTransitTiming(trip, map, roads).trip)
  await page.evaluate(trips => {
    for (const trip of trips) localStorage.setItem('jeju.tripDraft.' + trip.id, JSON.stringify(trip))
  }, results)
  const openDraft = (id: string) => page.goto('/#/trips/new?draft=1&id=' + id)
  await openDraft(original.id)
  await expect(page.getByText('10:54–11:39')).toBeVisible()
  await expect(page.locator('summary').filter({ hasText: '예상 소요 54 분' })).toBeVisible()
  await expect(page.getByText(/버스 이동 시간이 부족합니다/)).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('10:54–11:39')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await openDraft(locked.id)
  await expect(page.getByText('10:26–11:11')).toBeVisible()
  await expect(page.getByText(/고정 일정과 버스 이동이 충돌합니다.*이동에 필요한 시간 54 분.*일정에 잡힌 시간 26 분/)).toBeVisible()
  await expect(page.getByText('10:54–11:39')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
