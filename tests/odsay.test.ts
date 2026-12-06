import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readBusRoute } from '../src/domain/odsay'
import { configuration } from '../src/server/config'

const bus = (boarding: string, alighting: string, ...numbers: string[]) => ({
  trafficType: 2, startName: boarding, endName: alighting, lane: numbers.map(busNo => ({ busNo })),
})
const path = {
  pathType: 2, info: { totalTime: 54 }, subPath: [
    { trafficType: 3, sectionTime: 4 }, bus('A', 'B', '101', '101', '101-1'),
    { trafficType: 3, sectionTime: 3 }, bus('C', 'D', '222'),
  ],
}

test('ODsay browser response counts boardings and walking, preserving the first complete bus route', () => {
  const result = readBusRoute({ result: { path: [{ ...path, pathType: 1 }, { ...path, subPath: [bus('A', 'B')] }, path] } })
  assert.deepEqual(result, {
    total: 54, walking: 7, transfers: 1,
    buses: [{ numbers: ['101', '101-1'], board: 'A', alight: 'B' }, { numbers: ['222'], board: 'C', alight: 'D' }],
  })
})

test('ODsay API errors, walk-only and incomplete results stay on estimates', () => {
  assert.equal(readBusRoute({ error: [{ code: '500' }], result: { path: [path] } }), null)
  assert.equal(readBusRoute({ result: { path: [{ ...path, subPath: [{ trafficType: 3, sectionTime: 2 }] }] } }), null)
  assert.equal(readBusRoute({ result: { path: [{ ...path, subPath: [bus('A', '', '101')] }] } }), null)
  assert.equal(readBusRoute(undefined), null)
})

test('ODsay runtime uses only a deliberate browser key and configured origin', () => {
  const key = 'odsay-browser-test-key'
  assert.equal(configuration({ ODSAY_SERVER_API_KEY: key, ODSAY_WEB_API_KEY: key }).odsay, undefined)
  assert.throws(() => configuration({ ODSAY_PUBLIC_WEB_API_KEY: key }), /exact APP_ORIGIN/)
  assert.throws(() => configuration({ APP_ORIGIN: 'http://localhost:3000/path', ODSAY_PUBLIC_WEB_API_KEY: key }), /exact APP_ORIGIN/)
  assert.deepEqual(configuration({ APP_ORIGIN: 'http://localhost:3000', ODSAY_PUBLIC_WEB_API_KEY: key }).odsay,
    { key, origin: 'http://localhost:3000' })
})
