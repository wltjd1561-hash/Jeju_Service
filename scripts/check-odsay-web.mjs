import { createServer } from 'node:http'

// This page runs locally and sends only a fixed test route to ODsay in the browser.
function probe() {
  const form = document.querySelector('form')
  const key = document.querySelector('#web-key')
  const button = document.querySelector('button')
  const result = document.querySelector('#result')
  function show(state, message) {
    result.dataset.state = state
    result.textContent = message
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    const url = new URL('https://api.odsay.com/v1/api/searchPubTransPathT')
    url.search = new URLSearchParams({
      SX: '126.4934311', SY: '33.5070772', EX: '126.5270308', EY: '33.5122668',
      SearchPathType: '2', output: 'json', apiKey: key.value.trim(),
    })
    key.value = ''
    button.disabled = true
    show('loading', 'ODsay에 조회 중…')
    try {
      const response = await fetch(url, {
        credentials: 'omit', referrerPolicy: 'origin', cache: 'no-store',
        redirect: 'error', signal: AbortSignal.timeout(12000),
      })
      const status = 'HTTP ' + response.status
      if (!response.ok) return show('http_error', status)
      const data = await response.json()
      const error = data?.error?.[0]
      if (error) {
        // Print a numeric code only. Provider error text could include request data.
        const code = String(error.code)
        return show('api_error', status + ' / ODsay 오류 코드 ' + (/^-?\d{1,6}$/.test(code) ? code : '확인 필요'))
      }
      const path = data?.result?.path?.find(item => item.pathType === 2 && Array.isArray(item.subPath)
        && item.subPath.some(part => part.trafficType === 2) && Number.isFinite(item.info?.totalTime))
      if (!path) return show('no_bus_route', status + ' / 버스 경로 없음')
      const buses = path.subPath.filter(part => part.trafficType === 2)
      const walks = path.subPath.filter(part => part.trafficType === 3)
      const walking = walks.every(part => Number.isFinite(part.sectionTime))
        ? walks.reduce((sum, part) => sum + part.sectionTime, 0) + '분' : '확인 필요'
      const lines = buses.map(part => {
        const numbers = part.lane?.map(lane => lane.busNo).filter(Boolean).join(', ')
        return (numbers || '번호 확인 필요') + '  ' + (part.startName || '승차 정류장 확인 필요')
          + ' → ' + (part.endName || '하차 정류장 확인 필요')
      })
      const summary = '예상 ' + path.info.totalTime + '분 · 도보 ' + walking + ' · 환승 ' + (buses.length - 1) + '회'
      show('verified_response', [status + ' / verified_response', summary, ...lines].join('\n'))
    } catch (error) {
      show('browser_error', error.name === 'TimeoutError' ? '요청 시간 초과' : '브라우저 요청 또는 응답 처리 실패')
    } finally {
      button.disabled = false
    }
  })
}

const html = `<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ODsay Web · 제주 버스 경로 점검</title>
<script src="/probe.js" defer></script>
<main>
  <h1>ODsay Web 브라우저 점검</h1>
  <p>제주공항 → 동문시장 한 구간을 조회합니다. 입력한 Web 키는 브라우저에서 ODsay에 직접 전달됩니다.</p>
  <form autocomplete="off">
    <label for="web-key">URI 등록 Web API 키</label>
    <input id="web-key" type="password" autocomplete="off" spellcheck="false">
    <button>조회</button>
  </form>
  <pre id="result" aria-live="polite"></pre>
</main>
</html>`

createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src https://api.odsay.com; form-action 'none'; frame-ancestors 'none'")
  res.setHeader('Referrer-Policy', 'origin')
  if (req.method === 'GET' && req.url === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8').end(html)
  } else if (req.method === 'GET' && req.url === '/probe.js') {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8').end('(' + probe.toString() + ')()')
  } else {
    res.writeHead(404).end()
  }
}).listen(3138, '127.0.0.1', () => process.stdout.write('http://localhost:3138\n'))
