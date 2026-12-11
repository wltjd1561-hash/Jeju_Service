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
  assert.equal((await fees('성인 1,500원<br>청소년 500원')(place)).state, 'needsReview')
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
