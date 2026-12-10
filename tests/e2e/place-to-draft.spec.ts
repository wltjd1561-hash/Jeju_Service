import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addDays, defaultPrefs, type Place, type RoadLeg, type Trip } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

const summit = 'osm-node-330006952'
const coast = 'osm-node-2501640367'
const headers = { 'X-Jeju-Request': '1' }
const sizes = [{ name: 'desktop', width: 1440, height: 940 }, { name: 'mobile', width: 390, height: 844 }]

async function capture(page: Page, filename: string) {
  const directory = process.env.JEJU_REVIEW_SCREENSHOTS
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const fullPage = filename.startsWith('place-mixed-travel-')
  await page.screenshot({
    path: join(directory, filename + '.jpg'), type: 'jpeg', quality: 87, animations: 'disabled', fullPage,
    style: fullPage ? 'body { position: relative; } .mobile-nav { position: absolute !important; }' : undefined,
  })
}
async function catalog(page: Page): Promise<Place[]> {
  return (await (await page.request.get('/api/places/catalog')).json()).data
}
async function fixtures(page: Page, drafts: Trip[]) {
  await page.addInitScript(items => {
    if (sessionStorage.getItem('draftFixtures')) return
    items.forEach((item, index) => localStorage.setItem(index === 0 ? 'jeju.tripDraft' : 'jeju.tripDraft.' + item.id, JSON.stringify(item)))
    sessionStorage.setItem('draftFixtures', '1')
  }, drafts)
}

for (const { name, width, height } of sizes) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, isMobile: name === 'mobile', hasTouch: name === 'mobile' })

    test('anonymous place detail targets a selected day in a legacy AI draft', async ({ page }) => {
      const places = await catalog(page)
      const farm = places.find(place => place.state === 'verified' && place.names.ko === '아침미소목장')!
      const prefs = { ...defaultPrefs(), catalog: 'verified' as const }
      const ai = blank(prefs, '같은 제주 여행', 'ai')
      const manual = blank({ ...prefs, end: prefs.start }, ai.title)
      const stops = [summit, coast].map(id => places.find(place => place.id === id)!)
      ai.days[0].items = [itemAt(stops[1], 600)]
      ai.days[1].items = [{ ...itemAt(stops[0], 600), locked: true }, itemAt(stops[1], 810)]
      ai.days[2].items = [itemAt(stops[0], 600)]
      manual.days[0].items = [itemAt(stops[1], 600)]
      await fixtures(page, [ai, manual])
      await page.goto('/#/explore?catalog=verified&q=' + encodeURIComponent('아침미소목장'))
      await page.locator('main').locator('a[href="#/places/' + farm.id + '"]').first().click()
      await page.getByRole('button', { name: '여행에 추가', exact: true }).click()
      const modal = page.getByRole('dialog')
      await expect(modal.getByRole('radio', { name: /직접 만든 초안 · 1일/ })).toBeVisible()
      await modal.getByRole('radio', { name: /AI 초안 · 3일/ }).check()
      const date = modal.getByLabel('추가할 날짜')
      await date.selectOption(ai.days[1].date)
      await capture(page, 'place-add-draft-' + name)
      await modal.getByRole('link', { name: '로그인하고 저장된 일정 보기' }).click()
      await expect(page).toHaveURL(/#\/login$/)
      await page.goBack()
      await expect(date).toHaveValue(ai.days[1].date)
      await modal.getByRole('button', { name: 'AI 초안 2일차에 추가' }).click()
      await expect(page).toHaveURL(new RegExp('id=' + ai.id + '&day=2$'))
      const timeline = page.locator('.timeline-item')
      await expect(page.getByRole('button', { name: '2일차', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(timeline.getByRole('link', { name: '아침미소목장', exact: true })).toBeVisible()
      await expect(timeline.first()).toContainText('고정')
      const stored = await page.evaluate(ids => ids.map(id => JSON.parse(localStorage.getItem('jeju.tripDraft.' + id)!)), [ai.id, manual.id])
      expect(stored[0].days[0]).toEqual(ai.days[0])
      expect(stored[0].days[2]).toEqual(ai.days[2])
      expect(stored[0].days[1].items.slice(0, 2)).toEqual(ai.days[1].items)
      expect(stored[1]).toEqual(manual)
      await page.reload()
      await timeline.getByRole('link', { name: '아침미소목장', exact: true }).click()
      await page.getByRole('button', { name: '여행에 추가', exact: true }).click()
      await modal.getByRole('radio', { name: /AI 초안 · 3일/ }).check()
      await date.selectOption(ai.days[1].date)
      await expect(modal.getByRole('alert')).toContainText('이미 같은 장소')
      await expect(modal.getByRole('button', { name: 'AI 초안 2일차에 추가' })).toBeDisabled()
      await modal.getByRole('checkbox', { name: '이 날짜에 한 번 더 추가' }).check()
      await expect(modal.getByRole('button', { name: 'AI 초안 2일차에 추가' })).toBeEnabled()
      await date.selectOption(ai.days[2].date)
      await expect(modal.getByRole('checkbox')).toHaveCount(0)
      await modal.getByRole('radio', { name: /직접 만든 초안 · 1일/ }).check()
      await modal.getByRole('button', { name: '직접 만든 초안 1일차에 추가' }).click()
      await expect(page).toHaveURL(new RegExp('id=' + manual.id + '&day=1$'))
      await expect(timeline.getByRole('link', { name: '아침미소목장', exact: true })).toBeVisible()
    })

    test('new and saved trip destinations, with retry retaining the chosen day', async ({ page }) => {
      const places = await catalog(page)
      const farm = places.find(place => place.state === 'verified' && place.names.ko === '아침미소목장')!
      const detail = '/#/places/' + farm.id
      await page.goto(detail)
      await page.getByRole('button', { name: '여행에 추가', exact: true }).click()
      const modal = page.getByRole('dialog')
      await expect(modal.getByText('이 브라우저에 작성 중인 초안이 없습니다.')).toBeVisible()
      await modal.getByRole('button', { name: '이 장소로 새 일정 시작' }).click()
      await expect(page.locator('.timeline-item').getByRole('link', { name: '아침미소목장' })).toBeVisible()
      await page.goto(detail)
      await page.getByRole('button', { name: '여행에 추가', exact: true }).click()
      await modal.getByRole('link', { name: '로그인하고 저장된 일정 보기' }).click()
      await page.locator('main').getByRole('link', { name: '회원가입', exact: true }).click()
      await page.getByLabel('닉네임', { exact: true }).fill('일정 검증 ' + name)
      await page.getByLabel('이메일', { exact: true }).fill('trip-' + crypto.randomUUID() + '@example.test')
      await page.getByLabel('비밀번호', { exact: true }).fill('Browser-QA-test-2026!')
      await page.getByRole('button', { name: '회원가입', exact: true }).click()
      await expect(page).toHaveURL(/\?add=saved$/)
      await expect(modal.getByText('계정에 저장된 일정이 없습니다.')).toBeVisible()
      const trip = blank({ ...defaultPrefs(), catalog: 'verified' }, '저장된 일정 검증 ' + name)
      expect((await page.request.post('/api/trips', { data: trip, headers })).ok()).toBe(true)
      await page.reload()
      await modal.getByRole('radio', { name: new RegExp(trip.title) }).check()
      const date = modal.getByLabel('추가할 날짜')
      await date.selectOption(trip.days[1].date)
      const pattern = '**/api/trips/' + trip.id
      await page.route(pattern, route => route.request().method() === 'PATCH'
        ? route.fulfill({ status: 503, json: { error: { code: 'offline' } } }) : route.continue())
      await modal.getByRole('button', { name: '저장된 일정에 추가' }).click()
      await expect(modal.getByRole('alert')).toBeVisible()
      await expect(date).toHaveValue(trip.days[1].date)
      await expect(modal.getByRole('radio', { name: new RegExp(trip.title) })).toBeChecked()
      await page.unroute(pattern)
      await modal.getByRole('button', { name: '저장된 일정에 추가' }).click()
      await expect(page).toHaveURL(new RegExp(trip.id + '\\?day=2$'))
      await expect(page.locator('.timeline-item').getByRole('link', { name: '아침미소목장' })).toBeVisible()
      const saved = (await (await page.request.get('/api/trips/' + trip.id)).json()).data as Trip
      expect(saved.days.map(day => day.items.map(item => item.place))).toEqual([[], [farm.id], []])
    })

    test('past dates and one-step departure search keep other preferences', async ({ page }) => {
      const prefs = { ...defaultPrefs(), start: '2026-01-01', end: '2026-01-03', catalog: 'verified', required: [coast], budget: 250000 }
      await page.addInitScript(value => {
        if (!localStorage.getItem('jeju.planPrefs')) localStorage.setItem('jeju.planPrefs', JSON.stringify(value))
      }, prefs)
      await page.goto('/#/plan?catalog=verified')
      await expect(page.getByText('이전에 선택한 시작일이 지났습니다.')).toBeVisible()
      await page.getByRole('button', { name: '날짜 다시 선택' }).click()
      const start = page.getByLabel('시작일', { exact: true })
      await expect(start).toBeFocused()
      await expect(start).toHaveValue(prefs.start)
      const current = defaultPrefs()
      await start.fill(current.start)
      await page.getByLabel('종료일', { exact: true }).fill(current.end)
      await expect(page.getByText('이전에 선택한 시작일이 지났습니다.')).toHaveCount(0)
      const departure = page.getByRole('group', { name: '첫날 출발지 (선택)', exact: true })
      const query = departure.getByRole('searchbox')
      await query.fill('아침미소목쟝')
      await expect(departure.getByText('조건에 맞는 결과가 없습니다.')).toBeVisible()
      await departure.getByRole('button', { name: '검색어 지우기' }).click()
      await expect(query).toBeFocused()
      await query.fill('성산일출봉')
      await expect(departure.getByRole('button', { name: '성산일출봉', exact: true })).toBeVisible()
      await capture(page, 'place-departure-search-' + name)
      await departure.getByRole('button', { name: '성산일출봉', exact: true }).click()
      await expect(departure.getByRole('status')).toHaveText('성산일출봉')
      const response = page.waitForResponse(result => result.url().endsWith('/api/plans/generate'))
      await page.getByRole('button', { name: '일정 생성', exact: true }).click()
      const result = await response
      expect(result.request().postDataJSON().prefs).toMatchObject({ from: summit, required: [coast], budget: prefs.budget })
      expect(result.ok()).toBe(true)
      await expect(page.locator('.timeline-edge').first()).toContainText('성산일출봉')
      await expect(page.locator('.timeline-item').getByRole('link', { name: '섭지코지', exact: true })).toBeVisible()
    })

    test('road lookup moves from estimated to all-road, mixed and failed by day', async ({ page }) => {
      const places = await catalog(page)
      const ids = [summit, coast, places.find(place => place.state === 'verified' && place.names.ko === '혼인지')!.id,
        places.find(place => place.state === 'verified' && place.names.ko === '아침미소목장')!.id]
      const prefs = { ...defaultPrefs(), catalog: 'verified' as const, mode: 'car' as const, from: summit }
      const trip = blank(prefs, '렌터카 이동 안내 검증', 'ai')
      trip.days.forEach((day, index) => {
        day.items = (index === 0 ? ids.slice(0, 3) : index === 1 ? [ids[0], ids[1], ids[3]] : [ids[0], ids[2], ids[1]])
          .map((id, stop) => ({ ...itemAt(places.find(place => place.id === id)!, 600 + stop * 150), duration: 60 }))
      })
      await fixtures(page, [trip])
      await page.route('**/api/runtime', route => route.fulfill({ json: { data: { production: false, mapKey: null, directions: true, forecasts: false }, mode: 'demo' } }))
      let release!: () => void
      const loading = new Promise<void>(resolve => { release = resolve })
      await page.route('**/api/routes/day', async route => {
        const stops = route.request().postDataJSON().stops as string[]
        expect(stops).toHaveLength(3)
        if (stops[1] === ids[2]) return route.fulfill({ status: 503, json: { error: { code: 'offline' } } })
        if (stops[2] === ids[2]) await loading
        const roads: RoadLeg[] = stops.slice(1).map((id, index) => ({
          from: stops[index], to: id, km: index ? 5.2 : 3.4, minutes: index ? 10 : 6,
          state: 'live', at: '2026-12-06T00:00:00Z', source: 'https://developers.kakaomobility.com/'
        }))
        return route.fulfill({ json: { data: stops[2] === ids[3] ? roads.slice(0, 1) : roads, mode: 'demo' } })
      })
      await page.goto('/#/login')
      await page.getByRole('button', { name: '여행자 A', exact: true }).click()
      await expect(page).toHaveURL(/#\/trips$/)
      await page.goto('/#/trips/new?draft=1&id=' + trip.id)
      const total = page.locator('.day-travel-total')
      const timeline = page.locator('.timeline')
      const map = page.locator('.map-caption')
      await expect(page.getByText('도로 구간 조회 중 · 현재는 추정값을 표시합니다.')).toBeVisible()
      await expect(total).toContainText('추정')
      await expect(timeline.locator('.timeline-edge').first().locator('.leg')).toHaveCount(0)
      await expect(timeline.locator('.timeline-item').first()).toContainText('10:00–11:00')
      release()
      await expect(total).toContainText('실제 도로 조회')
      await expect(total).toContainText('16 분')
      await expect(timeline.locator('.leg').filter({ hasText: '실제 도로 조회' })).toHaveCount(2)
      const showMap = page.locator('.mobile-map-switch').getByRole('button', { name: '지도', exact: true })
      const showList = page.locator('.mobile-map-switch').getByRole('button', { name: '목록', exact: true })
      if (name === 'mobile') await showMap.tap()
      await expect(map).toHaveText(/실제 도로 조회/)
      if (name === 'mobile') await showList.tap()
      await page.getByRole('button', { name: '2일차', exact: true }).click()
      await expect(total).toContainText('일부 구간 추정')
      await expect(timeline.locator('.leg').filter({ hasText: '실제 도로 조회' })).toHaveCount(1)
      await expect(timeline.locator('.leg').filter({ hasText: '추정' })).toHaveCount(1)
      await expect(timeline).toContainText(/3\.4 km · 6 분 · 실제 도로 조회/)
      await timeline.locator('.leg').first().scrollIntoViewIfNeeded()
      await capture(page, 'place-mixed-travel-' + name)
      if (name === 'mobile') await showMap.tap()
      await expect(map).toContainText('일부 구간 추정')
      if (name === 'mobile') await showList.tap()
      await page.getByRole('button', { name: '3일차', exact: true }).click()
      await expect(page.getByText('도로 조회 결과를 확보하지 못해 추정값을 표시합니다.')).toBeVisible()
      await expect(total).toContainText('추정')
      await expect(total).not.toContainText('일부 구간 추정')
      await expect(timeline.locator('.leg').filter({ hasText: '추정' })).toHaveCount(2)
      const basis = page.getByText('이동 시간 산정 근거', { exact: true })
      await basis.click()
      await expect(page.getByText(/자동차 37, 대중교통 22/)).toBeVisible()
    })
  })
}

test('explore distinguishes zero results and service failure; search and filters clear independently', async ({ page }) => {
  await page.goto('/#/explore?catalog=verified&region=north&q=' + encodeURIComponent('아침미소목쟝'))
  const search = page.getByRole('searchbox', { name: '검색' })
  await expect(page.getByText('조건에 맞는 결과가 없습니다.')).toBeVisible()
  await page.getByRole('button', { name: '필터 해제', exact: true }).click()
  await expect(search).toHaveValue('아침미소목쟝')
  await expect(page.getByLabel('권역', { exact: true })).toHaveValue('')
  await page.getByLabel('권역', { exact: true }).selectOption('north')
  await page.getByRole('button', { name: '검색어 지우기', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByLabel('권역', { exact: true })).toHaveValue('north')
  await page.route('**/api/places?**', route => route.fulfill({ status: 503, json: { error: { code: 'offline' } } }))
  await search.fill('아침미소목쟝')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('조건에 맞는 결과가 없습니다.')).toHaveCount(0)
})

test('a missing route segment makes the selected-day total partial and old trip dates remain intact', async ({ page }) => {
  const places = await catalog(page)
  const departure = places.find(place => place.id === summit)!
  const place = places.find(place => place.id === coast)!
  const prefs = { ...defaultPrefs(), catalog: 'verified' as const, start: '2026-01-01', end: addDays('2026-01-01', 2), from: departure.id }
  const trip = blank(prefs, '날짜와 일부 합계 확인', 'ai')
  trip.days[0].items = [itemAt(place, 600), { ...itemAt(place, 810), place: 'removed-catalog-id' }]
  await fixtures(page, [trip])
  await page.goto('/#/trips/new?draft=1&id=' + trip.id)
  await expect(page.locator('.results-bar time')).toHaveAttribute('datetime', prefs.start)
  await expect(page.locator('.timeline-item .leg')).toContainText('확인 필요')
  await expect(page.locator('.day-travel-total')).toContainText('확인된 구간만 합산')
  await expect(page.locator('.map-caption')).toContainText('확인된 구간만 합산')
})

for (const kind of ['draft', 'saved'] as const) {
  test('late visit preserves the ' + kind + ' and lets the traveler pick another date', async ({ page }) => {
    const places = await catalog(page)
    const farm = places.find(place => place.state === 'verified' && place.names.ko === '아침미소목장')!
    const place = places.find(place => place.id === summit)!
    const prefs = { ...defaultPrefs(), catalog: 'verified' as const }
    const trip = blank({ ...prefs, end: addDays(prefs.start, 1) }, '23시 50분 일정', 'ai')
    trip.days[0].items = [{ ...itemAt(place, 23 * 60), duration: 50, locked: true }]
    if (kind === 'draft') await fixtures(page, [trip])
    else {
      await page.goto('/#/login')
      await page.getByRole('button', { name: '여행자 A', exact: true }).click()
      await expect(page).toHaveURL(/#\/trips$/)
      expect((await page.request.post('/api/trips', { data: trip, headers })).ok()).toBe(true)
    }
    const readTrip = async (): Promise<Trip> => kind === 'draft'
      ? page.evaluate(id => JSON.parse(localStorage.getItem('jeju.tripDraft.' + id) ?? localStorage.getItem('jeju.tripDraft')!), trip.id)
      : (await (await page.request.get('/api/trips/' + trip.id)).json()).data
    await page.goto('/#/places/' + farm.id)
    const original = await readTrip()
    await page.getByRole('button', { name: '여행에 추가', exact: true }).click()
    const modal = page.getByRole('dialog')
    await modal.getByRole('radio', { name: /23시 50분 일정/ }).check()
    const add = modal.getByRole('button', { name: kind === 'draft' ? /AI 초안 \d일차에 추가/ : '저장된 일정에 추가' })
    await add.click()
    await expect(modal.getByRole('alert')).toContainText('추가할 시간이 부족합니다')
    expect(await readTrip()).toEqual(original)
    const date = modal.getByLabel('추가할 날짜')
    await expect(date).toHaveValue(trip.days[0].date)
    await date.selectOption(trip.days[1].date)
    await expect(modal.getByRole('alert')).toHaveCount(0)
    await add.click()
    await expect(page).toHaveURL(/day=2$/)
    await expect(page.locator('.timeline-item')).toContainText('아침미소목장')
    const result = await readTrip()
    expect(result.days[0]).toEqual(original.days[0])
    expect(result.days[1].items).toMatchObject([{ place: farm.id, time: '09:00' }])
  })
}
