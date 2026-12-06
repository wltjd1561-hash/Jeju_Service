import express from 'express'
import compression from 'compression'
import { existsSync } from 'node:fs'
import { Store } from './store'
import { buildApi } from './api'
import { configuration } from './config'
import { loadVerifiedData } from './public-data'
import { odsayOrigin } from '../domain/odsay'

const config = configuration()
const app = express()
const store = new Store(config.database)
if (config.production) {
  if (store.one("SELECT 1 FROM sources WHERE id='fixture-seed'") || store.one('SELECT 1 FROM users WHERE fixture=1')) {
    store.db.close()
    throw Error('A demo database cannot be used in production.')
  }
} else store.seed()
loadVerifiedData(store)
app.disable('x-powered-by')
app.set('trust proxy', config.trustProxy)
app.use(compression())
app.use('/api', buildApi(store, config.origin, config))
app.use((_req, res, next) => {
  const kakaoScripts = config.mapKey ? ' https://dapi.kakao.com https://t1.daumcdn.net https://t1.kakaocdn.net' : ''
  const kakaoImages = config.mapKey ? ' https://*.daumcdn.net https://*.kakaocdn.net https://*.daum.net' : ''
  const busConnect = config.odsay ? ' ' + odsayOrigin : ''
  res.set({
    'Content-Security-Policy': `default-src 'self'; script-src 'self'${kakaoScripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data:${kakaoImages}; connect-src 'self'${kakaoScripts}${kakaoImages}${busConnect}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  })
  if (config.production) res.set('Strict-Transport-Security', 'max-age=31536000')
  next()
})
if (!existsSync('dist/index.html')) throw new Error('Run npm run build before npm start.')
app.use(express.static('dist'))
const port = Number(process.env.PORT ?? 3000)
const server = app.listen(port, '0.0.0.0', () => console.log('JEJU:ON listening on port ' + port))
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => server.close(() => store.db.close()))
