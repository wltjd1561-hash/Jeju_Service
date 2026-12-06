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
