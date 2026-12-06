import { resolve } from 'node:path'

const railwayVolume = '/var/lib/jeju-on'
const railwayDatabase = railwayVolume + '/jeju.sqlite'

export type AppConfig = {
  production: boolean
  origin?: string
  database?: string
  mapKey?: string
  odsay?: { key: string; origin: string }
  trustProxy: number
}
export function configuration(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env.APP_MODE && !['demo', 'production'].includes(env.APP_MODE)) throw Error('APP_MODE must be demo or production.')
  const production = env.APP_MODE === 'production'
  const railway = Boolean(env.RAILWAY_ENVIRONMENT_ID)
  const railwayDomain = env.RAILWAY_PUBLIC_DOMAIN?.trim()
  if (railway && !production) throw Error('Railway requires APP_MODE=production.')
  if (railway && env.RAILWAY_VOLUME_MOUNT_PATH !== railwayVolume)
    throw Error('Mount a Railway persistent volume at ' + railwayVolume + ' before deploying.')
  const railwayOrigin = railway && railwayDomain ? `https://${railwayDomain}` : undefined
  const origin = env.APP_ORIGIN?.trim() || railwayOrigin || (production ? env.RENDER_EXTERNAL_URL?.trim() : undefined) || undefined
  const appUrl = origin && URL.canParse(origin) ? new URL(origin) : undefined
  const mapKey = env.KAKAO_MAP_JS_KEY?.trim() || undefined
  const odsayKey = env.ODSAY_PUBLIC_WEB_API_KEY?.trim()
  const trustProxy = Number(env.TRUST_PROXY_HOPS ?? 0)
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 2) throw Error('Invalid TRUST_PROXY_HOPS.')
  if (mapKey && !/^[a-zA-Z0-9]{20,80}$/.test(mapKey)) throw Error('Invalid Kakao JavaScript key format.')
  if (odsayKey && (!appUrl || appUrl.origin !== origin || !/^https?:$/.test(appUrl.protocol) ||
    appUrl.username || appUrl.password || !/^[A-Za-z0-9+/=_-]{16,256}$/.test(odsayKey)))
    throw Error('ODsay Web requires a raw browser Web key and the exact APP_ORIGIN.')
  const database = production ? env.APP_DB?.trim() || (railway ? railwayDatabase : undefined) : env.DEMO_DB?.trim()
  if (production) {
    if (!appUrl || appUrl.origin !== origin || appUrl.protocol !== 'https:' || appUrl.username || appUrl.password)
      throw Error('Production requires the exact public HTTPS APP_ORIGIN.')
    if (!database || database === ':memory:' || resolve(database) === resolve(env.DEMO_DB || '.runtime/demo.sqlite'))
      throw Error('Production requires a separate persistent APP_DB.')
    if (railway && database !== railwayDatabase) throw Error('Railway APP_DB must point to ' + railwayDatabase + '.')
  }
  const odsay = odsayKey && origin ? { key: odsayKey, origin } : undefined
  return { production, origin, database, mapKey, odsay, trustProxy }
}
