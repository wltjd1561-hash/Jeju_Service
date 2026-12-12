import { test, expect } from '@playwright/test'
import { defaultPrefs, type Place, type Preferences, type Trip } from '../../src/domain/model'
import { blank, itemAt } from '../../src/domain/planning'

test('P0 — independent drafts survive a blank editor, reload, login cancellation and save failure', async ({ page }) => {
  await page.goto('/#/plan')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.getByRole('button', { name: '3일차', exact: true })).toBeVisible()
  const aiPath = page.url()
  const aiTitle = await page.getByRole('heading', { level: 1 }).innerText()
  // Reproduce an older browser with its AI trip in the former single-draft slot.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('jeju.tripDraft.'))!
    localStorage.setItem('jeju.tripDraft', localStorage.getItem(key)!)
    localStorage.removeItem(key)
  })
  await page.goto('/#/trips/new')
  await expect(page.getByLabel('제목', { exact: true })).toBeVisible()
  await page.reload()
  await page.goto('/#/trips')
  await expect(page.getByRole('link', { name: '이어서 편집 · ' + aiTitle, exact: false })).toHaveCount(1)
  await page.getByRole('link', { name: '이어서 편집 · ' + aiTitle, exact: false }).click()
  await expect(page).toHaveURL(aiPath)
  await expect(page.getByRole('button', { name: '3일차', exact: true })).toBeVisible()

  await page.goto('/#/trips/new')
  await page.getByLabel('제목', { exact: true }).fill('직접 만든 별도 초안')
  const manualPath = page.url()
  await page.reload()
  await expect(page.getByLabel('제목', { exact: true })).toHaveValue('직접 만든 별도 초안')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page).toHaveURL(/#\/login$/)
  await page.goBack()
  await expect(page).toHaveURL(manualPath)
  await expect(page.getByLabel('제목', { exact: true })).toHaveValue('직접 만든 별도 초안')

  await page.goto('/#/trips')
  await expect(page.getByRole('link', { name: '이어서 편집 · ' + aiTitle, exact: false })).toBeVisible()
  await page.getByRole('link', { name: /이어서 편집 · 직접 만든 별도 초안/ }).click()
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await page.getByRole('button', { name: '여행자 A', exact: true }).click()
  await expect(page).toHaveURL(manualPath)
  const rejectSave = async (route: import('@playwright/test').Route) => route.fulfill({ status: 503, json: { error: { code: 'serverError' } } })
  await page.route('**/api/trips', rejectSave)
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('제목', { exact: true })).toHaveValue('직접 만든 별도 초안')
  await page.unroute('**/api/trips', rejectSave)
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page).toHaveURL(/trips\/[\w-]{36}$/)
  await page.goto('/#/trips')
  await expect(page.getByRole('heading', { name: '이어서 편집할 초안' }).locator('..').getByRole('link')).toHaveAccessibleName(new RegExp(aiTitle))
})

test('mobile planner distinguishes both searches, keeps generation reachable and validates collapsed fields', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await page.goto('/#/plan?catalog=verified')
    const submit = page.getByRole('button', { name: '일정 생성', exact: true })
    const advanced = page.locator('.planner-extra')
    const disclosure = advanced.locator('summary').first()
    const budget = page.getByLabel('예산 (KRW)', { exact: true })
    const start = page.getByLabel('시작일', { exact: true })
    const end = page.getByLabel('종료일', { exact: true })
    await expect(start).toBeVisible()
    await expect(end).toBeVisible()
    await expect(page.getByLabel('이동 수단', { exact: true })).toBeVisible()
    const mustVisit = page.getByRole('group', { name: '꼭 가고 싶은 곳', exact: true })
    const departure = page.getByRole('group', { name: '첫날 출발지 (선택)', exact: true })
    const mustSearch = mustVisit.getByRole('searchbox', { name: '필수 방문지 검색' })
    const fromSearch = departure.getByRole('searchbox', { name: '출발 장소 검색' })
    await expect(departure.getByRole('combobox')).toHaveCount(0)
    for (const [group, search] of [[mustVisit, mustSearch], [departure, fromSearch]]) {
      await expect(search).toBeInViewport()
      expect((await group.getByRole('heading').boundingBox())!.y).toBeLessThan((await search.boundingBox())!.y)
    }
    await expect(budget).toBeHidden()
    await expect(submit).toBeInViewport()
    const [button, nav] = await Promise.all([submit.boundingBox(), page.locator('.mobile-nav').boundingBox()])
    expect(button!.height).toBeGreaterThanOrEqual(44)
    expect(button!.y + button!.height).toBeLessThanOrEqual(nav!.y)

    const originalEnd = await end.inputValue()
    await end.fill('2000-01-01')
    await submit.tap()
    await expect(page.getByRole('alert')).toContainText('일정은 1~14일입니다')
    await end.fill(originalEnd)
    await disclosure.tap()
    const additional = page.getByText('예산·기타 설정', { exact: true })
    await expect(budget).toBeHidden()
    await additional.tap()
    await budget.fill('-1')
    await additional.tap()
    await disclosure.tap()
    await expect(budget).toBeHidden()
    await submit.tap()
    await expect(budget).toBeVisible()
    await expect(budget).toBeFocused()
    await expect(page.getByRole('alert')).toContainText('입력 범위')
    await budget.fill('250000')
    await mustSearch.fill('섭지코지')
    await expect(fromSearch).toHaveValue('')
    await mustVisit.getByRole('button', { name: '섭지코지 +', exact: true }).tap()
    await expect(mustVisit.getByRole('button', { name: '섭지코지 ×', exact: true })).toBeVisible()
    await fromSearch.fill('성산일출봉')
    await expect(departure.getByRole('button', { name: '섭지코지', exact: true })).toHaveCount(0)
    const summit = departure.getByRole('button', { name: '성산일출봉', exact: true })
    await summit.tap()
    await departure.getByRole('button', { name: '출발 장소 해제', exact: true }).tap()
    await expect(departure.getByRole('status')).toHaveCount(0)
    await fromSearch.fill('성산일출봉')
    await summit.tap()
    await page.reload()
    await expect(budget).toBeHidden()
    await expect(departure.getByRole('status')).toHaveText('성산일출봉')
    await expect(mustVisit.getByRole('button', { name: '섭지코지 ×', exact: true })).toBeVisible()
    const response = page.waitForResponse(result => result.url().endsWith('/api/plans/generate'))
    await submit.tap()
    const result = await response
    const prefs = { budget: 250000, from: 'osm-node-330006952', required: ['osm-node-2501640367'] }
    expect(result.request().postDataJSON().prefs).toMatchObject(prefs)
    expect(result.ok()).toBe(true)
    expect((await result.json()).data.trip.prefs).toMatchObject(prefs)
    await expect(page.getByRole('button', { name: '1일차', exact: true })).toBeInViewport()
    await expect(page.getByRole('heading', { name: '일정 타임라인' })).toBeInViewport()
    await expect(page.locator('.timeline-edge').first()).toContainText('성산일출봉')
    const requiredStop = page.locator('.timeline-item').filter({ has: page.getByRole('link', { name: '섭지코지', exact: true }) })
    await expect(requiredStop).toContainText('고정')
  } finally {
    await page.close()
  }
})

test('result keeps time conflicts above days and missing hours beside the affected stop', async ({ page, request }) => {
  const places = (await (await request.get('/api/places/catalog')).json()).data as Place[]
  const summit = places.find(place => place.id === 'seongsan')!
  const coast = places.find(place => place.id === 'seopji')!
  const prefs = defaultPrefs()
  const trip = blank({ ...prefs, end: prefs.start, from: summit.id }, '시간 충돌 검증 일정', 'ai')
  trip.days[0].items = [itemAt(summit, 600), itemAt(coast, 610)]
  await page.addInitScript(draft => localStorage.setItem('jeju.tripDraft.' + draft.id, JSON.stringify(draft)), trip)
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/#/trips/new?draft=1&id=' + trip.id)
    const conflict = page.getByRole('region', { name: '이동·일정 시간 충돌' })
    await expect(conflict).toContainText('이동 시간이 부족합니다')
    const day = page.getByRole('button', { name: '1일차', exact: true })
    const timeline = page.getByRole('heading', { name: '일정 타임라인' })
    const cost = page.locator('.cost-panel')
    await expect(timeline).toBeVisible()
    const positions = await Promise.all([conflict, day, timeline, cost].map(locator => locator.boundingBox()))
    expect(positions[0]!.y).toBeLessThan(positions[1]!.y)
    expect(positions[1]!.y).toBeLessThan(positions[2]!.y)
    expect(positions[2]!.y).toBeLessThan(positions[3]!.y)
    const stop = page.locator('.stop-place').filter({ has: page.getByRole('link', { name: '섭지코지', exact: true }) })
    await expect(stop.getByText('운영시간 확인 필요')).toBeVisible()
    await expect(page.locator('.trip-summary')).not.toContainText('운영시간 확인 필요')
  }
})

for (const path of ['/plan', '/plan?catalog=verified']) for (const stale of [false, true]) {
  test('P0 — production planner preserves references (' + path + ', stale=' + stale + ')', async ({ page, request }) => {
    const places = (await (await request.get('/api/places/catalog')).json()).data as Place[]
    const [from, to, required, excluded, visited] = places.filter(place => place.state === 'verified' && place.region === 'east' && !place.island)
    const old = places.find(place => place.state === 'demo')!
    if (stale) await page.addInitScript(prefs => localStorage.setItem('jeju.planPrefs', JSON.stringify(prefs)),
      { ...defaultPrefs(), catalog: 'demo', from: from.id, to: to.id, required: [required.id], exclude: [old.id], visited: [visited.id] })
    await page.route('**/api/runtime', route => route.fulfill({ json: { data: { production: true, mapKey: null, directions: false, forecasts: false }, mode: 'production' } }))
    await page.goto('/#' + path)
    const departure = page.getByRole('group', { name: '첫날 출발지 (선택)', exact: true })
    const departureSearch = departure.getByRole('searchbox')
    await expect(departureSearch).toBeVisible()
    const options = page.locator('.planner-extra')
    await expect(options).not.toHaveAttribute('open', '')
    await options.locator('summary').first().click()
    await expect(page.getByLabel('장소 데이터')).toHaveCount(0)
    if (stale) await expect(page.getByRole('alert')).toContainText(old.names.ko)
    const exclusions = page.getByRole('group', { name: '이번 여행에서 뺄 장소', exact: true })
    await exclusions.getByRole('searchbox').fill(excluded.names.ko)
    await exclusions.getByRole('button', { name: excluded.names.ko + ' +', exact: true }).click()
    await page.getByText('마지막 날 도착·반납 설정', { exact: true }).click()
    if (stale) {
      await expect(departure.getByRole('status')).toHaveText(from.names.ko)
      await expect(page.getByRole('group', { name: '마지막 날 도착지 (선택)', exact: true }).getByRole('status')).toHaveText(to.names.ko)
    } else {
      await departureSearch.fill(from.names.ko)
      await departure.getByRole('button', { name: from.names.ko, exact: true }).first().click()
      const arrival = page.getByRole('group', { name: '마지막 날 도착지 (선택)', exact: true })
      await arrival.getByRole('searchbox').fill(to.names.ko)
      await arrival.getByRole('button', { name: to.names.ko, exact: true }).first().click()
    }
    if (!stale) {
      const mustVisit = page.getByRole('group', { name: '꼭 가고 싶은 곳' })
      await mustVisit.getByRole('searchbox').fill(required.names.ko)
      await mustVisit.getByRole('button', { name: required.names.ko + ' +', exact: true }).click()
    }
    const received = page.waitForResponse(response => response.url().endsWith('/api/plans/generate'))
    await page.getByRole('button', { name: '일정 생성', exact: true }).click()
    const result = await received
    const expected: Partial<Preferences> = { catalog: 'verified', from: from.id, to: to.id, required: [required.id], exclude: [excluded.id], visited: stale ? [visited.id] : [] }
    expect(result.request().postDataJSON().prefs).toMatchObject(expected)
    expect(result.ok()).toBe(true)
    const trip = (await result.json()).data.trip as Trip
    expect(trip.prefs).toMatchObject(expected)
    const visits = trip.days.flatMap(day => day.items)
    expect(visits).toContainEqual(expect.objectContaining({ place: required.id, locked: true }))
    expect(visits.map(item => item.place)).not.toContain(excluded.id)
    await expect(page.getByText('출발 장소', { exact: false }).filter({ hasText: from.names.ko }).first()).toBeVisible()
    await page.getByRole('button', { name: '3일차', exact: true }).click()
    await expect(page.getByText('도착 장소', { exact: false }).filter({ hasText: to.names.ko }).first()).toBeVisible()
  })
}

test('P1 — detail returns to the same map, search, applied bounds and selection', async ({ page }) => {
  await page.goto('/#/explore?catalog=verified&view=map&q=' + encodeURIComponent('아침미소목장') + '&region=north&sort=name&filters=1')
  const row = page.locator('.map-list-row').filter({ hasText: '아침미소목장' })
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: '확대', exact: true }).click()
  await page.getByRole('button', { name: '이 지역 검색', exact: true }).click()
  await expect(row).toBeVisible()
  await row.getByRole('button').click()
  await expect(row.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  const original = page.url()
  expect(original).toContain('viewport=')
  expect(original).toContain('area=')
  await row.getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('아침미소목장')
  await page.locator('main').getByRole('link', { name: '제주 탐색', exact: true }).click()
  await expect(page).toHaveURL(original)
  await expect(page.getByRole('searchbox')).toHaveValue('아침미소목장')
  await expect(page.getByRole('button', { name: '지도', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '상세 필터' })).toHaveAttribute('aria-expanded', 'true')
})

test('P2 — Korean, English and Japanese layouts and keyboard across five widths', async ({ page }) => {
  await page.goto('/#/plan?catalog=verified')
  for (const [locale, heading] of [['ko', 'AI 여행 설계'], ['en', 'AI trip planner'], ['ja', 'AI旅程プラン']]) {
    await page.locator('header select').selectOption(locale)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    for (const width of [360, 390, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 840 })
      for (const route of ['/explore?catalog=verified&view=map', '/community', '/plan?catalog=verified']) {
        await page.goto('/#' + route)
        await expect(page.locator('main h1')).toBeVisible()
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
    }
    await expect(page).toHaveURL(/catalog=verified/)
  }
  await page.setViewportSize({ width: 390, height: 840 })
  const search = page.getByRole('searchbox', { name: /出発地点/ })
  await search.focus()
  await page.keyboard.type('Seongsan')
  const departure = page.getByRole('group', { name: '初日の出発地（任意）', exact: true })
  const candidate = departure.getByRole('button', { name: '城山日出峰', exact: true })
  await expect(candidate).toHaveCount(1)
  await search.press('ArrowDown')
  await expect(candidate).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(departure.getByRole('status')).toHaveText('城山日出峰')
  await expect(departure.getByRole('button', { name: '出発地点を変更' })).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(departure.getByRole('button', { name: '出発地点を解除' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(departure.getByRole('status')).toHaveCount(0)
  await expect(search).toBeFocused()
  await search.fill('Seongsan')
  await search.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(departure.getByRole('status')).toHaveText('城山日出峰')
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(result.violations.map(violation => violation.id)).toEqual([])
})

test('P2 — sourced alternate names find the same place', async ({ request }) => {
  const places = (await (await request.get('/api/places/catalog')).json()).data as Place[]
  const place = places.find(entry => entry.aliases?.some(alias => /[ぁ-んァ-ン]/.test(alias))) ?? places.find(entry => entry.aliases?.length)
  expect(place).toBeDefined()
  const alias = place!.aliases!.find(value => /[ぁ-んァ-ン]/.test(value)) ?? place!.aliases![0]
  const query = new URLSearchParams({ catalog: 'verified', q: alias, locale: 'ja' })
  const found = await (await request.get('/api/places?' + query)).json()
  expect(found.data.items.map((entry: Place) => entry.id)).toContain(place!.id)
})

for (const mobile of [false, true]) test.describe(mobile ? 'mobile exclusions' : 'desktop exclusions', () => {
  test.use({ viewport: { width: mobile ? 390 : 1440, height: 900 }, isMobile: mobile, hasTouch: mobile })
  test('unified exclusions are removable, resolve both conflicts, and apply to generation', async ({ page }) => {
    const prefs = { ...defaultPrefs(), visited: ['seongsan'], exclude: ['dongmun'] }
    await page.addInitScript(value => {
      if (!localStorage.getItem('jeju.planPrefs')) localStorage.setItem('jeju.planPrefs', JSON.stringify(value))
    }, prefs)
    await page.goto('/#/plan')
    const advanced = page.locator('.planner-extra')
    await advanced.locator(':scope > summary').click()
    await expect(advanced.getByText('방문한 장소', { exact: true })).toHaveCount(0)
    await expect(advanced.getByText('제외할 장소', { exact: true })).toHaveCount(0)
    const exclude = advanced.getByRole('group', { name: '이번 여행에서 뺄 장소', exact: true })
    await expect(exclude.getByRole('searchbox')).toHaveAccessibleDescription('이미 가봤거나 이번 일정에 넣고 싶지 않은 장소를 선택하세요')
    const required = page.getByRole('group', { name: '꼭 가고 싶은 곳', exact: true })
    const pick = async (group: typeof exclude, name: string) => {
      await group.getByRole('searchbox').fill(name)
      const candidate = group.getByRole('button', { name: name + ' +', exact: true })
      if (mobile) await candidate.tap()
      else await candidate.click()
    }
    const market = '동문재래시장'
    const coast = '섭지코지'
    const generate = page.getByRole('button', { name: '일정 생성', exact: true })
    const conflict = page.getByRole('alert').filter({ hasText: '모두 선택됐습니다' })
    const legacyExclusion = exclude.getByRole('button', { name: market + ' ×', exact: true })
    await expect(legacyExclusion).toBeVisible()
    await legacyExclusion.click()
    await expect(legacyExclusion).toHaveCount(0)
    await pick(exclude, market)
    await pick(required, coast)
    await pick(exclude, coast)
    const keepCoast = page.getByRole('button', { name: '뺄 장소에서 해제 · ' + coast, exact: true })
    await expect(conflict).toBeVisible()
    await expect(keepCoast).toBeFocused()
    await keepCoast.click()
    await expect(exclude.getByRole('button', { name: coast + ' ×', exact: true })).toHaveCount(0)
    await expect(required.getByRole('button', { name: coast + ' ×', exact: true })).toBeVisible()

    await pick(required, market)
    let generationRequests = 0
    page.on('request', request => { if (request.url().endsWith('/api/plans/generate')) generationRequests++ })
    await generate.click()
    await expect(conflict).toBeVisible()
    expect(generationRequests).toBe(0)
    await page.getByRole('button', { name: '꼭 가고 싶은 곳에서 해제 · ' + market, exact: true }).click()
    await expect(conflict).toHaveCount(0)
    await page.reload()
    await advanced.locator(':scope > summary').click()
    await expect(legacyExclusion).toBeVisible()
    await expect(required.getByRole('button', { name: coast + ' ×', exact: true })).toBeVisible()
    const response = page.waitForResponse(value => value.url().endsWith('/api/plans/generate'))
    await generate.click()
    const result = await response
    expect(result.request().postDataJSON().prefs).toMatchObject({ required: ['seopji'], exclude: ['dongmun'], visited: ['seongsan'] })
    expect(result.ok()).toBe(true)
    const trip = (await result.json()).data.trip as Trip
    expect(trip.prefs.visited).toEqual(['seongsan'])
    expect(trip.days.flatMap(day => day.items.map(item => item.place))).not.toContain('dongmun')
    await expect(page.locator('.timeline').getByRole('link', { name: coast, exact: true })).toBeVisible()
    await expect(page.locator('.timeline').getByRole('link', { name: market, exact: true })).toHaveCount(0)
  })
})

test('legacy drafts and saved trips open with existing history and exclusions', async ({ page }) => {
  const place = (await (await page.request.get('/api/places/seongsan')).json()).data as Place
  const prefs = { ...defaultPrefs(), visited: ['seongsan'], exclude: ['dongmun'] }
  const trip = blank(prefs, '기존 방문 기록 검증', 'ai')
  trip.days[0].items = [{ ...itemAt(place, 600), locked: true }]
  await page.addInitScript(draft => localStorage.setItem('jeju.tripDraft.' + draft.id, JSON.stringify(draft)), trip)
  await page.goto('/#/trips/new?draft=1&id=' + trip.id)
  await expect(page.locator('.timeline-item')).toContainText('성산일출봉')
  await expect(page.locator('.timeline-item')).toContainText('고정')
  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 B', exact: true }).click()
  await expect(page).toHaveURL(/#\/trips$/)
  const saved = await page.request.post('/api/trips', { data: trip, headers: { 'X-Jeju-Request': '1' } })
  expect(saved.ok()).toBe(true)
  const stored = (await saved.json()).data as Trip
  await page.goto('/#/trips/' + stored.id)
  await expect(page.locator('.timeline-item')).toContainText('성산일출봉')
  const reloaded = (await (await page.request.get('/api/trips/' + stored.id)).json()).data as Trip
  expect(reloaded.prefs.visited).toEqual(prefs.visited)
  expect(reloaded.prefs.exclude).toEqual(prefs.exclude)
  expect(reloaded.days).toEqual(trip.days)

  const legacyRequest = await page.request.post('/api/plans/generate', {
    headers: { 'X-Jeju-Request': '1' },
    data: { prefs: { ...prefs, required: ['dongmun'] }, title: 'Conflict check', key: crypto.randomUUID() },
  })
  expect(legacyRequest.ok()).toBe(true)
  const generated = (await legacyRequest.json()).data
  expect(generated.trip.days.flatMap((day: Trip['days'][number]) => day.items.map(item => item.place))).not.toContain('dongmun')
  expect(generated.warnings).toContainEqual({ key: 'requiredConflict', place: 'dongmun' })
})
