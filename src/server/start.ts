import express from 'express'
import compression from 'compression'
import { existsSync } from 'node:fs'
import { Store } from './store'
import { buildApi } from './api'

const app = express()
const store = new Store()
store.seed()
app.disable('x-powered-by')
app.use(compression())
app.use('/api', buildApi(store))
app.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  })
  next()
})
if (!existsSync('dist/index.html')) throw new Error('Run npm run build before npm start.')
app.use(express.static('dist'))
const port = Number(process.env.PORT ?? 3000)
app.listen(port, '0.0.0.0', () => console.log('JEJU:ON listening on port ' + port))
