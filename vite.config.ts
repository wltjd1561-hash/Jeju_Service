import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? './' : '/',
  plugins: [
    react(),
    {
      name: 'jeju-on-api',
      async configureServer(server) {
        const [{ default: express }, { buildApi }, { Store }, { loadVerifiedData }, { configuration }] = await Promise.all([
          import('express'), import('./src/server/api'), import('./src/server/store'), import('./src/server/public-data'), import('./src/server/config'),
        ])
        const config = configuration()
        if (config.production) throw Error('Use npm start in production.')
        const store = new Store(config.database)
        store.seed()
        loadVerifiedData(store)
        const app = express()
        app.disable('x-powered-by')
        app.use('/api', buildApi(store, config.origin, config))
        server.middlewares.use(app)
        server.httpServer?.once('close', () => store.db.close())
      },
    },
  ],
  server: { allowedHosts: ['.preview.chatgpt.site'] },
}))
