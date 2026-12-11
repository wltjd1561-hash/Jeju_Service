import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixturePlaces } from '../data/fixtures/places'
import { tourApiFeeLookup } from '../src/server/tourapi-fees'

const place = { ...fixturePlaces[0], names: { ko: '제주 필드', en: '', ja: '' }, aliases: [], price: null }
const hit = { contentid: '456', contenttypeid: '14', title: '제주필드', mapx: String(place.lng), mapy: String(place.lat) }
const json = (item: unknown[], totalCount = item.length) => Response.json({
  response: { header: { resultCode: '00' }, body: { totalCount, items: item.length ? { item } : '' } },
})

test('TourAPI compares a uniquely located place with the current fee and keeps a free fee distinct', async () => {
  const urls: URL[] = []
  const mock: typeof fetch = async input => {
    const url = new URL(String(input))
    urls.push(url)
    if (url.pathname.endsWith('/locationBasedList2')) return json([hit, { ...hit, contentid: '89', mapy: '35' }])
    if (url.pathname.endsWith('/detailIntro2')) return json([{ contentid: '456', usefee: '성인 개인 1,500원' }])
    return json([{ contentid: '456', infoname: '주차 요금', infotext: '무료' }])
  }
  const lookup = tourApiFeeLookup('sample+key=', mock)
  const result = await lookup(place)
  assert.equal(result.state, 'candidate')
  assert('candidate' in result)
  assert.equal(result.candidate, 1500)
  assert.equal(urls[0].origin, 'https://apis.data.go.kr')
  assert.equal(urls[0].searchParams.get('serviceKey'), 'sample+key=')
  assert.equal(urls[0].searchParams.get('radius'), '500')
  assert.equal(urls[1].searchParams.get('contentId'), '456')
  assert.equal(urls[2].searchParams.get('contentTypeId'), '14')
  assert.equal((await lookup({ ...place, price: 1500 })).state, 'unchanged')
  assert.equal((await lookup({ ...place, price: 1000 })).state, 'conflict')

  const free = tourApiFeeLookup('sample', async input => {
    const url = new URL(String(input))
    return url.pathname.endsWith('/locationBasedList2') ? json([hit])
      : url.pathname.endsWith('/detailInfo2') ? json([{ infoname: '입 장 료', infotext: '<p>무료</p>' }])
      : json([{}])
  })
  const noCharge = await free(place)
  assert('candidate' in noCharge)
  assert.equal(noCharge.candidate, 0)
})

test('TourAPI holds ambiguous identities and prices, and rejects incomplete or unauthorized replies', async () => {
  let requestCount = 0
  const ambiguous = tourApiFeeLookup('sample', async () => {
    requestCount++
    return json([hit, { ...hit, contentid: '89' }])
  })
  assert.equal((await ambiguous(place)).state, 'ambiguous')
  assert.equal(requestCount, 1)
  const fees = (text: string) => tourApiFeeLookup('sample', async input => {
    const url = new URL(String(input))
    return url.pathname.endsWith('/locationBasedList2') ? json([hit])
      : url.pathname.endsWith('/detailInfo2') ? json([]) : json([{ usefee: text }])
  })
  assert.equal((await fees('무료 (특별전 제외)')(place)).state, 'needsReview')
  assert.equal((await fees('성인 1,500원<br>주말 성인 2,000원')(place)).state, 'needsReview')
  assert.equal((await fees('')(place)).state, 'noFee')
  await assert.rejects(tourApiFeeLookup('sample', async () => json([hit], 101))(place), /incomplete result/)
  await assert.rejects(tourApiFeeLookup('sensitive', async () => new Response('sensitive', { status: 403 }))(place),
    error => error instanceof Error && error.message === 'TourAPI locationBasedList2: providerAccess')
})

test('TourAPI accepts other success envelopes and reports only the gateway code on failure', async () => {
  const lookup = tourApiFeeLookup('secret-token', async input => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/locationBasedList2')) return Response.json({
      response: { header: { resultCode: '0000' }, body: { totalCount: '1', items: { item: hit } } },
    })
    if (url.pathname.endsWith('/detailIntro2')) return Response.json({
      response: { header: { resultCode: 0 }, body: { totalCount: 1, items: { item: { usefee: '무료' } } } },
    })
    return Response.json({ response: { header: { resultCode: '0003' } } })
  })
  const result = await lookup(place)
  assert('candidate' in result)
  assert.equal(result.candidate, 0)
  await assert.rejects(tourApiFeeLookup('secret-token', async () => Response.json({
    OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: '30', errMsg: 'secret-token' } },
  }))(place), { message: 'TourAPI locationBasedList2: gateway error code 30' })
  await assert.rejects(tourApiFeeLookup('secret-token', async () => Response.json({
    response: { header: { resultCode: '20', resultMsg: 'secret-token' } },
  }))(place), { message: 'TourAPI locationBasedList2: result code 20' })
})

test('TourAPI extracts a personal adult rate from mixed categories and holds uncertain changes', async () => {
  const lookupFor = (fee: string) => tourApiFeeLookup('sample', async input => {
    const url = new URL(String(input))
    return url.pathname.endsWith('/locationBasedList2') ? json([hit])
      : url.pathname.endsWith('/detailInfo2') ? json([]) : json([{ usefee: fee }])
  })
  const falls = await lookupFor('- 일반 2,500원<br>- 청소년/어린이 1,350원<br>※ 자세한 사항은 홈페이지 참고')({ ...place, price: 2500 })
  assert.equal(falls.state, 'unchanged')
  const themePark = await lookupFor('[일반]\\n- 성인 16,000원\\n- 청소년 15,000원\\n[단체 (20인 이상)]\\n- 성인 14,000원\\n※ 무료 : 23개월 이하 유아')({ ...place, price: 16000 })
  assert.equal(themePark.state, 'unchanged')
  const museum = await lookupFor('[개인]\n- 성인 15,000원\n- 청소년/군인 12,000원\n- 어린이/어르신 이상 9,000원\n[제주도민]\n- 성인 12,000원\n※ 무료 : 5세 이하')({ ...place, price: 7500 })
  assert.equal(museum.state, 'conflict')
  assert('candidate' in museum)
  assert.equal(museum.candidate, 15000)
  for (const value of [
    '[단체]\n- 성인 12,000원',
    '[개인]\n성인 8,000원\n성인 10,000원',
    '[전시 A]\n성인 10,000원',
    '성인 10,000원\n※ 주말에는 별도 요금',
    '[일반]\n성인 10,000원\n[단체]\n성인 8,000원\n현장 상황에 따라 가격 변동',
    '성인 10,000원' + ' '.repeat(1000) + '(특정 시간만 해당)',
  ]) assert.equal((await lookupFor(value)(place)).state, 'needsReview')
})
