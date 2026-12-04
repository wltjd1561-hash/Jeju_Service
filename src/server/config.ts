import { resolve } from 'node:path'

export type AppConfig = {
  production: boolean
  origin?: string
  database?: string
  invitation?: string
  mapKey?: string
  trustProxy: number
}
export function configuration(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env.APP_MODE && !['demo', 'production'].includes(env.APP_MODE)) throw Error('APP_MODE must be demo or production.')
  const production = env.APP_MODE === 'production'
  const origin = env.APP_ORIGIN?.trim() || (production ? env.RENDER_EXTERNAL_URL?.trim() : undefined) || undefined
  const mapKey = env.KAKAO_MAP_JS_KEY?.trim() || undefined
  const invitation = env.APP_SIGNUP_CODE?.trim() || undefined
  const trustProxy = Number(env.TRUST_PROXY_HOPS ?? 0)
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 2) throw Error('Invalid TRUST_PROXY_HOPS.')
  if (mapKey && !/^[a-zA-Z0-9]{20,80}$/.test(mapKey)) throw Error('Invalid Kakao JavaScript key format.')
  const database = production ? env.APP_DB?.trim() : env.DEMO_DB?.trim()
  if (production) {
    const url = origin && new URL(origin)
    if (!url || url.origin !== origin || url.protocol !== 'https:' || url.username || url.password)
      throw Error('Production requires the exact public HTTPS APP_ORIGIN.')
    if (!database || database === ':memory:' || resolve(database) === resolve(env.DEMO_DB || '.runtime/demo.sqlite'))
      throw Error('Production requires a separate persistent APP_DB.')
    if (invitation && invitation.length < 20) throw Error('APP_SIGNUP_CODE must have at least 20 characters.')
  }
  return { production, origin, database, invitation, mapKey, trustProxy }
}
