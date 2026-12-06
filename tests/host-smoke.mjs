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
  TRUST_PROXY_HOPS:'1'}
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
  const hubs=JSON.parse(readFileSync(new URL('../data/official/jeju-transport-hubs.json', import.meta.url)))
  assert.equal(places.length,312+supplement.additions.length+hubs.length)
  const [from,to]=places.filter(place=>place.region==='east'&&!place.island)
  for (const [page,path] of [[alice,'/plan'],[bob,'/plan?catalog=verified']]) {
    await page.goto(origin+'/#'+path)
    const next=page.getByRole('button',{name:'다음',exact:true})
    await expect(page.getByLabel('장소 데이터')).toHaveValue('verified')
    await next.click()
    await next.click()
    await page.getByLabel('출발 장소',{exact:true}).selectOption(from.id)
    await page.getByLabel('도착 장소',{exact:true}).selectOption(to.id)
    await next.click()
    const response=page.waitForResponse(value=>value.url().endsWith('/plans/generate'))
    await page.getByRole('button',{name:'일정 생성',exact:true}).click()
    const result=await response
    assert(result.ok())
    const { data }=await result.json()
    assert.equal(data.trip.prefs.from,from.id)
    assert.equal(data.trip.prefs.to,to.id)
    await expect(page).toHaveURL(/draft=1&id=/)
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
  console.log('PASS: local HTTPS, Secure cookies, isolated desktop/mobile users, production planner anchors, private trip, sharing, rating/comment, restart persistence.')
} finally {
  await browser.close()
  await stop()
  await new Promise(resolve=>front.close(resolve))
  rmSync(folder,{recursive:true,force:true})
}
