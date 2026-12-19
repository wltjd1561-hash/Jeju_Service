import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { defaultPrefs, type Trip } from '../../src/domain/model'
import { blank } from '../../src/domain/planning'

const demoName = '서귀포 돌담 스테이'
const demoAddress = '서귀포시 예시마을길 17'
const coastal = '제주항 연안여객터미널'
const airport = '제주국제공항'
const headers = { 'X-Jeju-Request': '1' }

test('Ramada Plaza lodging shows the official address when the keyword returns other branches', async ({ page }) => {
  const officialAddress = '제주특별자치도 제주시 탑동로 66'
  await page.route('**/api/runtime', async route => {
    const response = await route.fetch()
    const payload = await response.json()
    await route.fulfill({ response, json: { ...payload, data: { ...payload.data, anchorSearch: 'kakao' } } })
  })
  await page.route('**/api/anchors/search', route => {
    const address = route.request().postDataJSON().query === officialAddress
    return route.fulfill({ json: { mode: 'demo', data: [{
      name: address ? '라마다프라자호텔' : '라마다 제주 시티호텔',
      address: address ? officialAddress : '제주특별자치도 제주시 중앙로 304',
      lat: 33.51, lng: 126.52, source: 'kakao', method: address ? 'address' : 'keyword',
    }, ...(!address ? [{
      name: '다른 라마다 검색 후보', address: '제주특별자치도 제주시 다른도로 1',
      lat: 33.51, lng: 126.53, source: 'kakao', method: 'keyword',
    }] : [])] } })
  })
  await page.goto('/#/plan')
  const lodging = page.locator('.private-anchor-picker').filter({ has: page.getByRole('heading', { name: '숙소 위치 (선택)' }) })
  const search = lodging.getByRole('searchbox', { name: '숙소 이름 또는 주소 검색' })
  await search.fill('라마다 프라자 제주호텔')
  await lodging.getByRole('button', { name: '검색', exact: true }).click()
  const source = lodging.getByRole('link', { name: '라마다프라자 제주호텔 공식 주소' })
  await expect(source).toHaveAttribute('href', /visitkorea\.or\.kr/)
  await expect(lodging.getByText(officialAddress)).toBeVisible()
  await expect(lodging.getByRole('button', { name: '이 위치를 숙소로 설정' })).toHaveCount(0)
  const results = lodging.locator('.anchor-search-results')
  await expect(results.getByRole('button')).toHaveCount(2)
  await results.getByRole('button', { name: /라마다 제주 시티호텔/ }).click()
  await expect(results).toHaveCount(0)
  await expect(lodging.getByText('라마다 제주 시티호텔', { exact: true }).first()).toBeFocused()
  await expect(lodging.locator('.anchor-preview').getByRole('link', { name: /카카오맵/ })).toBeVisible()
  await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
  await expect(lodging.getByRole('alert')).toContainText('검색 결과의 숙소 주소를 확정하지 못했습니다')
  await expect(lodging.getByRole('status')).toHaveCount(0)
  await lodging.getByRole('button', { name: '검색 결과 다시 보기' }).click()
  await expect(search).toBeFocused()
  await expect(results.getByRole('button')).toHaveCount(2)
  await lodging.getByRole('button', { name: '이 주소로 검색' }).click()
  await expect(search).toHaveValue(officialAddress)
  await expect(source).toHaveCount(0)
  await lodging.getByRole('button', { name: /라마다프라자호텔.*탑동로 66/ }).click()
  await expect(lodging.getByRole('button', { name: '이 위치를 숙소로 설정' })).toBeEnabled()
  await expect(results).toHaveCount(0)
  await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
  await expect(lodging.getByRole('status')).toHaveText(officialAddress)
  await expect(results).toHaveCount(0)
})

async function capture(page: Page, name: string) {
  const directory = process.env.JEJU_ANCHOR_CAPTURES
  if (!directory) return
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, name + '.jpg'), type: 'jpeg', quality: 86, animations: 'disabled' })
}
for (const mobile of [false, true]) test.describe(mobile ? 'mobile' : 'desktop', () => {
  test.use({ viewport: { width: mobile ? 390 : 1440, height: mobile ? 844 : 940 }, isMobile: mobile, hasTouch: mobile })
  test('private travel anchors restore and shape each day', async ({ page, browser }) => {
    const device = mobile ? 'mobile' : 'desktop'
    await page.goto('/#/plan')
    const departure = page.getByRole('group', { name: '첫날 출발지 (선택)', exact: true })
    await departure.getByRole('button', { name: /제주국제공항/ }).click()
    await expect(departure.getByRole('status')).toHaveText(airport)
    const lodging = page.locator('.private-anchor-picker').filter({ has: page.getByRole('heading', { name: '숙소 위치 (선택)' }) })
    const search = lodging.getByRole('searchbox', { name: '숙소 이름 또는 주소 검색' })
    async function choose(query: string, screenshot?: boolean) {
      await search.fill(query)
      await lodging.getByRole('button', { name: '검색', exact: true }).click()
      const choice = lodging.getByRole('button', { name: /서귀포 돌담 스테이.*예시마을길 17/ })
      await expect(choice).toBeVisible()
      await choice.click()
      await expect(lodging.locator('.map-card')).toBeVisible()
      if (screenshot) {
        if (mobile) await lodging.evaluate(element => element.scrollIntoView({ block: 'start' }))
        else await lodging.locator('.anchor-preview').scrollIntoViewIfNeeded()
        await capture(page, 'lodging-address-' + device)
      }
      await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
      await expect(lodging.getByRole('status')).toHaveText(query)
    }
    await search.fill(demoName)
    await lodging.getByRole('button', { name: '검색', exact: true }).click()
    await lodging.getByRole('button', { name: /서귀포 돌담 스테이.*예시마을길 17/ }).click()
    await expect(lodging.locator('.map-card')).toBeVisible()
    const confirm = lodging.getByRole('button', { name: '이 위치를 숙소로 설정' })
    await expect(confirm).toBeEnabled()
    const resolution = page.waitForResponse(response => response.url().endsWith('/api/anchors/resolve'))
    await confirm.click()
    expect((await resolution).request().postDataJSON()).toMatchObject({
      scope: 'lodging', reference: { query: demoAddress, method: 'address' },
    })
    await expect(lodging.getByRole('status')).toHaveText(demoAddress)
    await expect(lodging.getByRole('button', { name: '주소 직접 입력' })).toHaveCount(0)
    await lodging.getByRole('button', { name: '선택 해제', exact: true }).click()
    await choose('서귀포시 시연동 17-2')
    await lodging.getByRole('button', { name: '선택 해제', exact: true }).click()
    await choose(demoAddress, true)
    const detail = page.locator('.planner-extra')
    await detail.locator('summary').first().click()
    await page.getByText('마지막 날 도착·반납 설정', { exact: true }).click()
    const arrival = page.getByRole('group', { name: '마지막 날 도착지 (선택)', exact: true })
    await arrival.getByRole('button', { name: /제주항 연안여객터미널.*111/ }).click()
    await page.getByLabel('도착 마감 시각 (선택)').fill('16:30')
    await page.reload()
    await expect(departure.getByRole('status')).toHaveText(airport)
    await expect(lodging.getByRole('status')).toHaveText(demoAddress)
    await detail.locator('summary').first().click()
    await page.getByText('마지막 날 도착·반납 설정', { exact: true }).click()
    await expect(arrival.getByRole('status')).toHaveText(coastal)
    await expect(page.getByLabel('도착 마감 시각 (선택)')).toHaveValue('16:30')
    const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('jeju.planPrefs')!))
    expect(prefs.lodging).toEqual({ query: demoAddress, method: 'address' })
    const response = page.waitForResponse(value => value.url().endsWith('/api/plans/generate'))
    await page.getByRole('button', { name: '일정 생성', exact: true }).click()
    const result = await response
    const { data } = await result.json()
    expect(result.ok()).toBe(true)
    const trip = data.trip as Trip
    expect(trip.prefs).toMatchObject({ from: 'anchor-jeju-airport', to: 'anchor-jeju-coastal', dailyAnchors: true, arrivalBy: '16:30' })
    expect(trip.days.flatMap(value => value.items).every(item => !item.place?.startsWith('anchor-') && !item.place?.startsWith('private-'))).toBe(true)
    expect(JSON.stringify(trip)).not.toContain('33.25471')
    const edge = page.locator('.timeline-edge')
    await expect(edge.first()).toContainText(airport)
    await expect(edge.last()).toContainText(demoAddress)
    await expect(page.locator('.day-travel-total strong')).toContainText('km')
    if (mobile) await page.locator('.day-tabs').evaluate(element => element.scrollIntoView({ block: 'start' }))
    await capture(page, 'day-one-anchors-' + device)

    await page.getByRole('button', { name: '2일차', exact: true }).click()
    await expect(edge.first()).toContainText(demoAddress)
    await expect(edge.last()).toContainText(demoAddress)
    if (mobile) await page.getByRole('button', { name: '지도', exact: true }).click()
    await expect(page.locator('.editor-map').getByRole('button', { name: new RegExp(demoName) }).first()).toBeVisible()
    if (mobile) await page.getByRole('button', { name: '목록', exact: true }).click()
    if (mobile) await page.locator('.day-tabs').evaluate(element => element.scrollIntoView({ block: 'start' }))
    await capture(page, 'day-two-anchors-' + device)
    await page.getByRole('button', { name: '3일차', exact: true }).click()
    await expect(edge.first()).toContainText(demoAddress)
    await expect(edge.last()).toContainText(coastal)
    await expect(edge.last()).toContainText('16:30')
    await expect(page.locator('.day-travel-total strong')).toContainText('km')

    if (mobile) return
    await page.goto('/#/login')
    await page.getByRole('button', { name: '여행자 B', exact: true }).click()
    await expect(page).toHaveURL(/#\/trips$/)
    const saved = await page.request.post('/api/trips', { headers, data: trip })
    expect(saved.ok()).toBe(true)
    const savedTrip = (await saved.json()).data as Trip
    const lastDay = savedTrip.days.at(-1)!
    expect(lastDay.items.length).toBeGreaterThan(0)
    lastDay.items.at(-1)!.time = '16:20'
    const patch = await page.request.patch('/api/trips/' + trip.id, { headers, data: savedTrip })
    expect(patch.ok()).toBe(true)
    await page.goto('/#/trips/' + trip.id + '?day=3')
    await expect(page.getByRole('alert').filter({ hasText: '마지막 이동 시간이 부족합니다' })).toContainText(coastal)
    await page.getByRole('button', { name: '2일차', exact: true }).click()
    await expect(edge.first()).toContainText(demoAddress)
    await expect(edge.first()).toContainText(demoName)

    const share = await page.request.post('/api/trips/' + trip.id + '/share', { headers })
    expect(share.ok()).toBe(true)
    const token = (await share.json()).data.token
    const publish = await page.request.post('/api/community', { headers, data: {
      trip: trip.id, selected: [0, 1, 2], title: '공개 경로 검증', description: '공개 일정에 관광지 이동만 담았습니다.',
      tags: ['nature'], travelled: false, key: crypto.randomUUID(),
    } })
    expect(publish.ok()).toBe(true)
    const id = (await publish.json()).data.id
    const guest = await browser.newPage()
    try {
      for (const [apiPath, route] of [['/api/share/' + token, '/#/share/' + token], ['/api/community/' + id, '/#/community/' + id]]) {
        const json = await (await guest.request.get(new URL(apiPath, page.url()).href)).text()
        for (const value of [demoAddress, demoName, '33.25471', '126.56126', 'private-stay', '"lodging"', '"points"'])
          expect(json).not.toContain(value)
        for (const width of [1440, 390]) {
          await guest.setViewportSize({ width, height: 844 })
          await guest.goto(new URL(route, page.url()).href)
          await expect(guest.locator('.snapshot-list')).toBeVisible()
          if (width === 390) await guest.getByRole('button', { name: '지도', exact: true }).click()
          await expect(guest.locator('.editor-map')).toBeVisible()
          await expect(guest.locator('main')).not.toContainText(demoAddress)
          await expect(guest.locator('[aria-label*="돌담 스테이"]')).toHaveCount(0)
        }
      }
    } finally { await guest.close() }
  })
})

test('legacy named lodging opens for address replacement without a saved provider ID', async ({ page }) => {
  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 B', exact: true }).click()
  await expect(page).toHaveURL(/#\/trips$/)
  const prefs = { ...defaultPrefs(), dailyAnchors: true as const }
  const trip = blank(prefs, '이전 이름 기반 숙소 설정')
  const previous = { ...trip, prefs: { ...prefs, lodging: { query: demoName, method: 'keyword', placeId: '901' } } }
  const saved = await page.request.post('/api/trips', { headers, data: previous })
  expect(saved.ok()).toBe(true)
  expect((await saved.json()).data.prefs.lodging).toEqual({ query: demoName, method: 'keyword' })
  let requests = 0
  page.on('request', request => { if (request.url().endsWith('/api/anchors/resolve')) requests++ })
  await page.goto('/#/trips/' + trip.id + '?day=2')
  await expect(page.getByRole('alert')).toContainText('저장한 위치를 다시 확인하지 못했습니다')
  expect(requests).toBe(0)
  await page.getByRole('button', { name: '여행 기본 정보' }).click()
  await page.getByText('숙소·반납 지점 설정', { exact: true }).click()
  const lodging = page.locator('.private-anchor-picker').filter({ has: page.getByRole('heading', { name: '숙소 위치 (선택)' }) })
  await expect(lodging.getByRole('alert')).toContainText('예약 내역의 주소')
  await lodging.getByRole('searchbox').fill(demoAddress)
  await lodging.getByRole('button', { name: '검색', exact: true }).click()
  await lodging.locator('.anchor-search-results button').first().click()
  await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
  const patch = page.waitForResponse(response => response.url().endsWith('/api/trips/' + trip.id) && response.request().method() === 'PATCH')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  const savedAddress = await patch
  expect(savedAddress.ok()).toBe(true)
  expect((await savedAddress.json()).data.prefs.lodging).toEqual({ query: demoAddress, method: 'address' })
})

test('first-day departure and rental pickup accept addresses and the hotel check-in is placed in the timeline', async ({ page }) => {
  await page.goto('/#/plan')
  const departure = page.locator('details.picker').filter({ has: page.locator('summary').filter({ hasText: /^첫날 출발지 주소 검색$/ }) })
  const pickup = page.locator('details.picker').filter({ has: page.locator('summary').filter({ hasText: /^렌터카 인수$/ }) })
  const lodging = page.locator('.private-anchor-picker').filter({ has: page.getByRole('heading', { name: '숙소 위치 (선택)' }) })
  const checkIn = page.getByLabel('첫날 숙소 체크인 시각 (선택)', { exact: true })
  await expect(checkIn).toBeEnabled()
  await page.getByRole('button', { name: '15:00', exact: true }).click()
  await page.reload()
  await expect(checkIn).toHaveValue('15:00')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('체크인 시간을 일정에 넣으려면 숙소를 먼저 선택해 주세요')
  await expect(lodging.getByRole('searchbox')).toBeFocused()
  await departure.locator('summary').click()
  await pickup.locator('summary').click()
  for (const [picker, query, confirm] of [
    [departure, '제주시 예시출발길 8', '이 주소를 출발지로 설정'],
    [pickup, '제주시 예시공항길 12', '이 주소를 인수 지점으로 설정'],
    [lodging, demoName, '이 위치를 숙소로 설정'],
  ] as const) {
    await picker.getByRole('searchbox').fill(query)
    await picker.getByRole('button', { name: '검색', exact: true }).click()
    await picker.getByRole('button', { name: new RegExp(query) }).click()
    await picker.getByRole('button', { name: confirm, exact: true }).click()
  }
  await expect(lodging.getByRole('status')).toHaveText(demoAddress)
  await expect(checkIn).toHaveValue('15:00')
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  const timeline = page.locator('.timeline')
  await expect(timeline.locator('.timeline-edge').first()).toContainText('제주시 예시공항길 12')
  await expect(timeline.locator('.timeline-edge').first().locator('.leg')).toHaveCount(0)
  await expect(timeline).not.toContainText('제주시 예시출발길 8')
  await expect(timeline.locator('.timeline-item').first()).toContainText('렌터카 인수')
  const hotel = timeline.locator('.timeline-item').filter({ hasText: '숙소 체크인' })
  await expect(hotel).toContainText('15:00–15:20')
  await expect(hotel).toContainText(demoAddress)
  await page.getByRole('button', { name: '2일차' }).click()
  await expect(timeline.locator('.timeline-edge').first()).toContainText(demoAddress)
  await expect(hotel).toHaveCount(0)
})

test('AI results can add and change check-in and exclude a stop with a review before applying', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/plan')
  const generation = page.waitForResponse(response => response.url().endsWith('/api/plans/generate'))
  await page.getByRole('button', { name: '일정 생성', exact: true }).click()
  const original = (await (await generation).json()).data.trip as Trip
  const stop = original.days.flatMap(day => day.items).find(item => item.kind === 'place')!
  const timeline = page.locator('.timeline-panel .timeline')
  await expect(timeline).not.toContainText('숙소 체크인')

  const open = page.getByRole('button', { name: '체크인 시간·방문지 재설계' })
  const dialog = page.getByRole('dialog')
  const time = dialog.getByLabel('첫날 숙소 체크인 시각 (선택)')
  const preview = dialog.getByRole('button', { name: '재설계 미리보기' })
  const checkIn = timeline.locator('.timeline-item').filter({ hasText: '숙소 체크인' })
  const lodging = dialog.locator('.private-anchor-picker')
  const address = lodging.getByRole('searchbox')
  async function confirmAddress() {
    await address.fill(demoAddress)
    await lodging.getByRole('button', { name: '검색', exact: true }).click()
    await lodging.getByRole('button', { name: new RegExp(demoAddress) }).click()
    await lodging.getByRole('button', { name: '이 위치를 숙소로 설정' }).click()
  }

  await open.click()
  await dialog.getByRole('button', { name: '15:00', exact: true }).click()
  await expect(time).toHaveValue('15:00')
  await preview.click()
  await expect(address).toBeFocused()
  await expect(dialog.getByRole('alert')).toContainText('숙소를 먼저 선택해 주세요')
  await confirmAddress()
  const exclusion = dialog.getByRole('checkbox').first()
  const label = (await exclusion.locator('..').innerText()).split(' · ')[0]
  await exclusion.check()
  const response = page.waitForResponse(value => value.url().endsWith('/api/plans/generate'))
  await preview.click()
  const result = await response
  expect(result.ok()).toBe(true)
  const revised = (await result.json()).data.trip as Trip
  expect(revised.id).toBe(original.id)
  expect(revised.prefs.exclude).toContain(stop.place)
  expect(revised.days.flatMap(day => day.items).some(item => item.place === stop.place)).toBe(false)
  await expect(dialog.getByRole('heading', { name: '변경 전', exact: true })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: '변경 후', exact: true })).toBeVisible()
  await expect(dialog.locator('.change-summary')).toContainText('15:00')
  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(checkIn).toHaveCount(0)
  await expect(page.locator('.timeline-panel')).toContainText(label)

  await open.click()
  await time.fill('15:00')
  await dialog.getByText('숙소 주소 설정', { exact: true }).click()
  await confirmAddress()
  await dialog.getByRole('checkbox').first().check()
  await preview.click()
  await dialog.getByRole('button', { name: '변경 적용' }).click()
  await expect(checkIn).toContainText('15:00–15:20')
  await expect(page.getByText('저장하지 않은 변경 사항', { exact: true })).toHaveCount(0)
  await expect(page.locator('.timeline-panel')).not.toContainText(label)
  await page.reload()
  await expect(checkIn).toContainText('15:00–15:20')

  await open.click()
  await expect(time).toHaveValue('15:00')
  await time.fill('16:00')
  await preview.click()
  await expect(dialog.locator('.change-summary')).toContainText('15:00 → 16:00')
  await dialog.getByRole('button', { name: '변경 적용' }).click()
  await expect(checkIn).toContainText('16:00–16:20')

  await page.goto('/#/login')
  await page.getByRole('button', { name: '여행자 B', exact: true }).click()
  await expect(page).toHaveURL(/#\/trips$/)
  const saved = await page.request.post('/api/trips', { headers, data: revised })
  expect(saved.ok()).toBe(true)
  const tripPath = '/api/trips/' + original.id
  await page.goto('/#/trips/' + original.id)
  await expect(checkIn).toContainText('15:00–15:20')
  await open.click()
  await time.fill('17:00')
  await preview.click()
  await dialog.getByRole('button', { name: '변경 적용' }).click()
  await expect(checkIn).toContainText('17:00–17:20')
  const beforeSave = await page.request.get(tripPath)
  expect((await beforeSave.json()).data.prefs.checkInAt).toBe('15:00')
  const savedUpdate = page.waitForResponse(value => value.url().endsWith(tripPath) && value.request().method() === 'PATCH')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  expect((await savedUpdate).ok()).toBe(true)
  await page.reload()
  await expect(checkIn).toContainText('17:00–17:20')
  const persisted = await page.request.get(tripPath)
  expect((await persisted.json()).data.prefs.exclude).toContain(stop.place)
})
