import { z } from 'zod'
import { configuration } from '../src/server/config'
import { password, Store } from '../src/server/store'

const config = configuration()
if (!config.production || !config.database) throw Error('Run with an isolated production configuration.')
const input = z.object({
  email: z.email().max(150).refine(value => !value.toLowerCase().endsWith('.test')),
  password: z.string().min(16).max(128),
}).safeParse({ email: process.env.APP_ADMIN_EMAIL, password: process.env.APP_ADMIN_PASSWORD })
if (!input.success) throw Error('Set valid APP_ADMIN_EMAIL and APP_ADMIN_PASSWORD in a temporary shell environment.')
const store = new Store(config.database)
try {
  if (store.one("SELECT 1 FROM sources WHERE id='fixture-seed'") || store.one('SELECT 1 FROM users WHERE fixture=1'))
    throw Error('A demo database cannot be used in production.')
  const insert = store.run("INSERT OR IGNORE INTO users VALUES(?,?,?,?,'admin','ko',0)", crypto.randomUUID(),
    input.data.email.toLowerCase(), password(input.data.password), 'JEJU:ON 운영자')
  if (insert.changes !== 1) throw Error('That account already exists. No user was changed.')
  console.log('Production administrator created.')
} finally {
  store.db.close()
}
