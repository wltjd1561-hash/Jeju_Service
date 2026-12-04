import { test, expect } from '@playwright/test'
import { defaultPrefs, type Place, type Preferences, type Trip } from '../../src/domain/model'

test('P0 — independent drafts survive a blank editor, reload, login cancellation and save failure', async ({ page }) => {
  await page.goto('/#/plan')
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: '다음', exact: true }).click()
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
  await expect(page.getByRole('link', { name: aiTitle, exact: true })).toHaveCount(1)
  await page.getByRole('link', { name: aiTitle, exact: true }).click()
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
  await expect(page.getByRole('link', { name: aiTitle, exact: true })).toBeVisible()
  await page.getByRole('link', { name: '직접 만든 별도 초안', exact: true }).click()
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
  await expect(page.getByRole('heading', { name: '저장하지 않은 변경 사항' }).locator('..').getByRole('link')).toHaveText(aiTitle)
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
    await expect(page.getByLabel('장소 데이터')).toHaveValue('verified')
    if (stale) await expect(page.getByRole('alert')).toContainText(old.names.ko)
    const add = async (label: string, place: Place) => {
      const picker = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: label }) })
      await picker.locator('summary').click()
      await picker.getByRole('searchbox').fill(place.names.ko)
      await picker.getByRole('button', { name: place.names.ko + ' +', exact: true }).click()
    }
    const next = page.getByRole('button', { name: '다음', exact: true })
    await next.click()
    await add('제외할 장소', excluded)
    if (!stale) await add('방문한 장소', visited)
    await next.click()
    if (stale) {
      await expect(page.getByLabel('출발 장소', { exact: true })).toHaveValue(from.id)
      await expect(page.getByLabel('도착 장소', { exact: true })).toHaveValue(to.id)
    } else {
      await page.getByLabel('출발 장소', { exact: true }).selectOption(from.id)
      await page.getByLabel('도착 장소', { exact: true }).selectOption(to.id)
    }
    await next.click()
    if (!stale) await add('필수 방문 장소', required)
    const received = page.waitForResponse(response => response.url().endsWith('/api/plans/generate'))
    await page.getByRole('button', { name: '일정 생성', exact: true }).click()
    const result = await received
    const expected: Partial<Preferences> = { catalog: 'verified', from: from.id, to: to.id, required: [required.id], exclude: [excluded.id], visited: [visited.id] }
    expect(result.request().postDataJSON().prefs).toMatchObject(expected)
    expect(result.ok()).toBe(true)
    const trip = (await result.json()).data.trip as Trip
    expect(trip.prefs).toMatchObject(expected)
    const visits = trip.days.flatMap(day => day.items)
    expect(visits).toContainEqual(expect.objectContaining({ place: required.id, locked: true }))
    expect(visits.map(item => item.place)).not.toContain(excluded.id)
    await expect(page.getByText('출발 장소', { exact: false }).filter({ hasText: from.names.ko }).first()).toBeVisible()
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
  const next = page.getByRole('button', { name: '次へ', exact: true })
  await next.focus()
  await page.keyboard.press('Enter')
  await next.click()
  const search = page.getByRole('searchbox', { name: /出発地点/ })
  await search.focus()
  await page.keyboard.type('Seongsan')
  const start = page.getByRole('combobox', { name: '出発地点', exact: true })
  await expect(start.getByRole('option', { name: '城山日出峰', exact: true })).toHaveCount(1)
  expect(await start.getByRole('option').count()).toBeLessThan(10)
  await page.keyboard.press('Tab')
  await expect(start).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Tab')
  await expect(start).not.toHaveValue('')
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
