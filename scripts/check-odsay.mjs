const endpoint = 'https://api.odsay.com/v1/api/searchPubTransPathT'
const airport = [126.4934311, 33.5070772] // 공공데이터포털 관광안내소 표준자료, 터미널 1층
const market = [126.5270308, 33.5122668]
const seongsan = [126.9408178, 33.4588891]
const seopjikoji = [126.9307306, 33.424041]
const routes = [
  { from: '제주국제공항', to: '동문시장', start: airport, end: market },
  { from: '성산일출봉', to: '섭지코지', start: seongsan, end: seopjikoji },
]
const validCount = value => Number.isSafeInteger(value) && value >= 0
const validDistance = value => Number.isFinite(value) && value >= 0
const validName = value => typeof value === 'string' && value.trim().length > 0

function summarize(path) {
  if (path?.pathType !== 2 || !validCount(path.info?.totalTime) || !validDistance(path.info?.totalWalk)
    || !Array.isArray(path.subPath)) return null
  const steps = []
  for (const step of path.subPath) {
    if (!validCount(step?.sectionTime)) return null
    if (step.trafficType === 3 && validDistance(step.distance)) {
      steps.push({ type: 'walk', minutes: step.sectionTime, meters: step.distance })
    } else if (step.trafficType === 2 && validName(step.startName) && validName(step.endName) && Array.isArray(step.lane)) {
      const buses = step.lane.map(lane => lane?.busNo).filter(number => validName(number) || validCount(number)).map(String)
      if (!buses.length) return null
      steps.push({ type: 'bus', buses: [...new Set(buses)], board: step.startName, alight: step.endName, minutes: step.sectionTime })
    } else return null
  }
  const boardings = steps.filter(step => step.type === 'bus').length
  return boardings ? { totalMinutes: path.info.totalTime, walkingMeters: path.info.totalWalk,
    transfers: boardings - 1, steps } : null
}

async function check({ from, to, start, end }, key) {
  const url = new URL(endpoint)
  url.search = new URLSearchParams({ SX: start[0], SY: start[1], EX: end[0], EY: end[1],
    SearchType: '0', SearchPathType: '2', output: 'json', lang: '0', ...(key ? { apiKey: key } : {}) })
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
    const body = await response.json().catch(() => null)
    const providerError = Array.isArray(body?.error) ? body.error[0] : body?.error
    const code = String(providerError?.code ?? '')
    const errorCode = /^-?\d{1,4}$/.test(code) ? code : undefined
    const result = Array.isArray(body?.result?.path) ? body.result.path.map(summarize).find(Boolean) : null
    const auth = String(providerError?.message ?? '').includes('ApiKeyAuthFailed')
    const noRoute = ['3', '4', '5', '6', '-98', '-99'].includes(code)
    const state = auth ? 'authentication_failed' : noRoute ? 'no_usable_bus_route'
      : !response.ok || !body || providerError ? 'provider_error' : result ? 'verified_response' : 'no_usable_bus_route'
    return { from, to, state, http: response.status, ...(errorCode ? { errorCode } : {}), ...(result ? { result } : {}) }
  } catch (error) {
    return { from, to, state: error?.name === 'TimeoutError' ? 'timeout' : 'network_error' }
  }
}

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && !['--help', '--probe-without-key'].includes(args[0]))) {
  console.error('Usage: node scripts/check-odsay.mjs [--probe-without-key]')
  process.exitCode = 2
} else if (args[0] === '--help') {
  console.log('Set ODSAY_SERVER_API_KEY in the environment and run from an IPv4 registered with ODsay.')
} else {
  const key = args[0] === '--probe-without-key' ? '' : process.env.ODSAY_SERVER_API_KEY?.trim()
  if (!key && args[0] !== '--probe-without-key') {
    console.error('ODSAY_SERVER_API_KEY is missing. No request was sent.')
    process.exitCode = 2
  } else {
    for (const route of routes) {
      const result = await check(route, key)
      // Never print request URLs, API keys or the provider's raw response.
      const redacted = value => typeof value === 'string' && key && value.includes(key) ? value.replaceAll(key, '[redacted]') : value
      console.log(JSON.stringify(result, (_field, value) => redacted(value)))
      if (result.state !== 'verified_response') process.exitCode = 1
    }
  }
}
