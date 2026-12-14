import assert from 'node:assert/strict'
import { test } from 'node:test'
import { visitJejuContentId } from '../src/domain/visit-jeju'
import { visitJejuLocale, visitJejuLookup } from '../src/server/visit-jeju'

const id = 'CONT_000000000500349'
const link = 'https://www.visitjeju.net/kr/detail/view?contentsid=' + id
const place = { state: 'verified' as const, source: 'https://www.data.go.kr/', locationSource: link }
const official = { contentsid: id, title: '성산일출봉', roadaddress: '서귀포시 성산읍 일출로 284-12' }

test('Visit Jeju looks up only an existing verified official content ID and preserves provenance', async () => {
  assert.equal(visitJejuContentId(place), id)
  assert.equal(visitJejuContentId({ ...place, state: 'demo' }), null)
  assert.equal(visitJejuContentId({ ...place, locationSource: link.replace('www.visitjeju.net', 'visitjeju.example') }), null)
  assert.equal(visitJejuContentId({ ...place, locationSource: link.replace(id, 'CNTS_200000000010956') }), 'CNTS_200000000010956')
  assert.equal(visitJejuLocale('ja'), 'jp')
  const lookup = visitJejuLookup('test-key', async (input, init) => {
    const url = new URL(String(input))
    assert.equal(url.origin, 'https://api.visitjeju.net')
    assert.deepEqual(Object.fromEntries(url.searchParams), { apiKey: 'test-key', locale: 'kr', page: '1', cid: id })
    assert.equal(init?.redirect, 'error')
    return Response.json({ result: '200', items: [official] })
  })
  const result = await lookup(id, 'kr')
  assert.deepEqual(result.data, { title: official.title, address: official.roadaddress, introduction: null })
  assert.equal(result.source, link)
  assert(result.at && !JSON.stringify(result).includes('test-key'))
})

test('Visit Jeju falls back when the provider blocks a request, returns an error or supplies another place', async () => {
  for (const provide of [
    () => new Response('<html>blocked</html>'),
    () => Response.json({ result: '401', items: [official] }),
    () => Response.json({ result: '200', items: [{ ...official, contentsid: id + '1' }] }),
    () => Response.json({ result: '200', items: [official, official] }),
  ]) {
    const result = await visitJejuLookup('test-key', async () => provide())(id, 'kr')
    assert.deepEqual(result, { source: link, data: null, at: null })
  }
})
