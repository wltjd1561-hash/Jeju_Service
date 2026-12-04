import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? './' : '/',
  plugins: [
    react(),
    {
      name: 'jeju-on-api',
      async configureServer(server) {
        const [{ default: express }, { buildApi }, { Store }] = await Promise.all([
          import('express'), import('./src/server/api'), import('./src/server/store'),
        ])
        const store = new Store()
        store.seed()
        const app = express()
        app.disable('x-powered-by')
        app.use('/api', buildApi(store))
        server.middlewares.use(app)
        server.httpServer?.once('close', () => store.db.close())
      },
    },
  ],
  server: { allowedHosts: ['.preview.chatgpt.site'] },
}))
