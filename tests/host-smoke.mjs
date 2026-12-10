import assert from 'node:assert/strict'
import { createServer as httpsServer } from 'node:https'
import { createServer as allocate, request } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { chromium, expect } from '@playwright/test'

const folder = mkdtempSync(join(tmpdir(), 'jeju-tls-e2e-'))
const key = join(folder,'local.key')
const cert = join(folder,'local.crt')
const openssl = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-keyout',key,'-out',cert,'-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'])
assert.equal(openssl.status,0)
const probe = allocate().listen(0, '127.0.0.1')
await once(probe,'listening')
const port = probe.address().port
await new Promise(resolve=>probe.close(resolve))
const front = httpsServer({key:readFileSync(key),cert:readFileSync(cert)}, (req,res)=>{
  const upstream=request({ host:'127.0.0.1',port,path:req.url,method:req.method,
    headers:{...req.headers,'x-forwarded-for':req.socket.remoteAddress,'x-forwarded-proto':'https','x-forwarded-host':req.headers.host}
  }, response=>{res.writeHead(response.statusCode,response.headers);response.pipe(res)})
  upstream.on('error',()=>{res.writeHead(502);res.end()})
  req.pipe(upstream)
}).listen(0,'127.0.0.1')
await once(front,'listening')
const origin='https://127.0.0.1:'+front.address().port
const root = fileURLToPath(new URL('..', import.meta.url))
const password='isolated-synthetic-test-password-2026'
const db=join(folder,'qa.sqlite')
const env={...process.env, PORT:String(port), APP_MODE:'production', APP_ORIGIN:origin, APP_DB:db,
  TRUST_PROXY_HOPS:'1', ODSAY_PUBLIC_WEB_API_KEY:'odsay-browser-test-key'}
let child
async function start(){
  child=spawn(process.execPath,['--import','tsx','src/server/start.ts'],{cwd:root,env})
  const chunks=[]
  child.stderr.on('data',d=>chunks.push(String(d)))
  await Promise.race([new Promise((resolve,reject)=>{
    child.stdout.on('data',d=>{if(String(d).includes('listening')) resolve()})
    child.once('exit',code=>reject(Error(code+' '+chunks.join(' '))))
  }), new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),16000);timer.unref()})])
}
async function stop(){
  if(!child || child.exitCode!==null) return
  child.kill('SIGTERM')
  await once(child,'exit')
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--no-sandbox'],
})
async function createMember(page,name) {
  await page.goto(origin+'/#/signup')
  await page.getByLabel('이메일').fill(name.replace(/[^a-z]/gi,'').toLowerCase()+'@integration.example')
  await page.getByLabel('닉네임').fill(name)
  await page.getByLabel('비밀번호').fill(password)
  await page.getByRole('button',{name:'회원가입',exact:true}).click()
  await expect(page).toHaveURL(/#\/trips$/)
  const cookies=await page.context().cookies()
  assert(cookies.some(c=>c.name==='jeju'&&c.secure&&c.httpOnly))
}
try {
  await start()
  const pc=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:900},locale:'ko'})
  const phone=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},locale:'ko',isMobile:true,hasTouch:true})
  const alice=await pc.newPage(), bob=await phone.newPage()
  await alice.goto(origin+'/#/login')
  await expect(alice.getByRole('button',{name:'여행자 A',exact:true})).toHaveCount(0)
  await alice.getByRole('link',{name:'회원가입',exact:true}).click()
  await expect(alice).toHaveURL(/#\/signup$/)
  await createMember(alice,'Desktop QA')
  await createMember(bob,'Mobile QA')
  const places=await alice.evaluate(async()=> (await (await fetch('/api/places/catalog')).json()).data)
  const supplement=JSON.parse(readFileSync(new URL('../data/official/jeju-catalog-supplement.json', import.meta.url)))
  assert.equal(places.length,312+supplement.additions.length)
  const [from,to]=places.filter(place=>place.region==='east'&&!place.island)
  await alice.goto(origin+'/#/explore?filters=1')
  await expect(alice.getByLabel('장소 데이터')).toHaveCount(0)
  let generatedTrip
  for (const [page,path] of [[alice,'/plan'],[bob,'/plan?catalog=verified']]) {
    await page.goto(origin+'/#'+path)
    await page.getByText('상세 여행 조건',{exact:true}).click()
    await expect(page.getByLabel('장소 데이터')).toHaveCount(0)
    const departure=page.getByRole('group',{name:'첫날 출발지 (선택)',exact:true})
    await departure.getByRole('searchbox').fill(from.names.ko)
    await departure.getByRole('button',{name:from.names.ko,exact:true}).first().click()
    const arrival=page.getByRole('group',{name:'마지막 날 도착지 (선택)',exact:true})
    await arrival.getByRole('searchbox').fill(to.names.ko)
    await arrival.getByRole('button',{name:to.names.ko,exact:true}).first().click()
    const response=page.waitForResponse(value=>value.url().endsWith('/plans/generate'))
    await page.getByRole('button',{name:'일정 생성',exact:true}).click()
    const result=await response
    assert(result.ok())
    const { data }=await result.json()
    generatedTrip=data.trip
    assert.equal(data.trip.prefs.from,from.id)
    assert.equal(data.trip.prefs.to,to.id)
    await expect(page).toHaveURL(/draft=1&id=/)
  }
  const [summit,coast]=['성산일출봉','섭지코지'].map(name=>places.find(place=>place.names.ko===name))
  for (const page of [alice,bob]) {
    const tripId=crypto.randomUUID()
    const fixture={
      ...generatedTrip, id:tripId, title:'제주 버스 조회 테스트', run:null,
      prefs:{...generatedTrip.prefs, mode:'transit', end:generatedTrip.prefs.start, from:summit.id, to:null},
      days:[{date:generatedTrip.prefs.start,items:[{
        id:crypto.randomUUID(), place:coast.id, kind:'place', time:'11:00', duration:45, locked:true,
        visit:'pending', actual:null, note:'private test note', reasons:[],
      }]}],
    }
    const saved=await page.request.post(origin+'/api/trips',{data:fixture,headers:{'X-Jeju-Request':'1'}})
    assert(saved.ok())
    let calls=0
    const sample={
      pathType:2,info:{totalTime:54},subPath:[
        {trafficType:3,sectionTime:2},
        {trafficType:2,lane:[{busNo:'TEST-1'}],startName:'테스트 승차 정류장',endName:'테스트 하차 정류장'},
        {trafficType:3,sectionTime:3},
      ],
    }
    await page.route('https://api.odsay.com/**', async route=>{
      calls++
      const providerUrl=new URL(route.request().url())
      const received=await route.request().allHeaders()
      assert.equal(received.referer,origin+'/')
      assert.equal(received.origin,origin)
      assert(!received.cookie)
      assert.deepEqual([...providerUrl.searchParams.keys()].sort(),
        ['EX','EY','SX','SY','SearchPathType','SearchType','apiKey','output'].sort())
      assert.equal(providerUrl.searchParams.get('SX'),String(summit.lng))
      assert.equal(providerUrl.searchParams.get('EX'),String(coast.lng))
      assert.equal(providerUrl.searchParams.get('SearchPathType'),'2')
      const reject=page===bob && calls===1
      await route.fulfill({
        status:reject?429:200, headers:{'Access-Control-Allow-Origin':origin}, json:reject?{}:{result:{path:[sample]}},
      })
    })
    const initial=await page.goto(origin+'/?private-test=omit-referrer-path#/trips/'+tripId)
    const documentHeaders=await initial.allHeaders()
    assert.equal(documentHeaders['referrer-policy'],'no-referrer')
    assert.match(documentHeaders['content-security-policy'],/connect-src [^;]* https:\/\/api\.odsay\.com;/)
    const lookup=page.getByRole('button',{name:'버스 경로 조회 · 성산일출봉 → 섭지코지'})
    const segment=page.locator('.bus-segment').first()
    await expect(segment).toContainText(/추정 · \d+ 분/)
    assert.equal(calls,0)
    assert((await lookup.boundingBox()).height>=44)
    if(page===alice) await lookup.press('Enter')
    else {
      await lookup.tap()
      await expect(segment).toContainText('버스 경로를 확인하지 못했습니다.')
      await expect(segment).toContainText(/추정 · \d+ 분/)
      await expect(segment.getByRole('link',{name:'제주버스정보 시간표'})).toHaveAttribute('href',
        'https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule')
      await lookup.tap()
    }
    await expect(segment).toContainText('예상 소요 54 분')
    await expect(segment.getByRole('link',{name:'powered by www.ODsay.com'})).toBeHidden()
    await segment.locator('summary').click()
    await expect(segment).toContainText('도보 5 분 · 환승 0')
    await expect(segment).toContainText('TEST-1')
    await expect(segment).toContainText('승차 테스트 승차 정류장 → 하차 테스트 하차 정류장')
    await expect(segment.getByRole('link',{name:'powered by www.ODsay.com'})).toBeVisible()
    await expect(segment).not.toContainText(/추정 · \d+ 분/)
    await expect(page.locator('.stop-time')).toContainText('11:00')
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.equal(calls,page===alice?1:2)
    await page.unroute('https://api.odsay.com/**')
  }
  const place=places.find(p=>!p.island)
  await alice.goto(origin+'/#/trips/new?place='+place.id)
  await expect(alice.locator('.timeline-item')).toHaveCount(1)
  await alice.getByLabel('제목',{exact:true}).fill('HTTPS 제주 여행')
  await alice.getByRole('button',{name:'저장',exact:true}).click()
  await expect(alice).toHaveURL(/trips\/[\w-]{36}$/)
  const privateUrl=alice.url()
  await alice.getByRole('link',{name:'커뮤니티에 게시',exact:true}).click()
  await alice.getByLabel('한 줄 소개',{exact:true}).fill('별도 브라우저와 영속 볼륨 검증')
  await alice.getByRole('button',{name:'공개 범위 확인'}).click()
  await alice.getByRole('dialog').getByRole('button',{name:'커뮤니티에 게시',exact:true}).click()
  await expect(alice).toHaveURL(/community\/[\w-]{36}$/)
  const postUrl=alice.url()
  await bob.goto(privateUrl)
  await expect(bob.getByRole('alert')).toHaveText('요청한 항목을 찾을 수 없습니다.')
  await bob.goto(postUrl)
  await bob.getByRole('button',{name:'후기 작성',exact:true}).click()
  await bob.getByLabel('후기 내용').fill('모바일 HTTPS 테스트 후기')
  await bob.getByLabel('전체 만족도').selectOption('5')
  await bob.getByRole('dialog').getByRole('button',{name:'저장',exact:true}).click()
  await expect(bob.getByRole('dialog')).toHaveCount(0)
  await expect(bob.getByText('모바일 HTTPS 테스트 후기')).toBeVisible()
  const comment = bob.getByRole('textbox',{name:'댓글 쓰기',exact:true})
  const submitComment = bob.getByRole('button',{name:'댓글 쓰기',exact:true})
  await comment.fill('다른 브라우저에서 작성한 댓글')
  await expect(comment).toHaveValue('다른 브라우저에서 작성한 댓글')
  const commentResponse = bob.waitForResponse(response => response.url().endsWith('/comments') && response.request().method() === 'POST')
  await submitComment.press('Enter')
  assert((await commentResponse).ok())
  await expect(bob.getByText('다른 브라우저에서 작성한 댓글')).toBeVisible()
  await stop()
  await start()
  await alice.goto(privateUrl)
  await expect(alice.getByRole('heading',{name:'HTTPS 제주 여행'})).toBeVisible()
  await alice.goto(postUrl)
  await expect(alice.getByText('모바일 HTTPS 테스트 후기')).toBeVisible()
  await expect(alice.getByText('다른 브라우저에서 작성한 댓글')).toBeVisible()
  await bob.reload()
  await expect(bob.getByRole('button',{name:'내 후기 수정',exact:true})).toBeVisible()
  console.log('PASS: local HTTPS, Secure cookies, isolated desktop/mobile users, production planner anchors, ODsay Web CSP/referrer and desktop/mobile route states, private trip, sharing, rating/comment, restart persistence.')
} finally {
  await browser.close()
  await stop()
  await new Promise(resolve=>front.close(resolve))
  rmSync(folder,{recursive:true,force:true})
}
