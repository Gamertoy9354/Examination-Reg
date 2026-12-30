import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { handler } from './server/handler.js'
import { localStore } from './server/local.js'
import { database } from './server/store.js'
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'local-api',
      configureServer(server) {
        const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
        if (env.DATABASE_URL && (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 16))
          throw Error('Set ADMIN_PASSWORD to at least 16 characters before using Postgres.')
        server.middlewares.use(
          '/api/sports',
          handler(
            env.DATABASE_URL ? database(env.DATABASE_URL) : localStore(env.SW_LOCAL_DIR),
            env.ADMIN_PASSWORD || 'local-admin',
            true,
          ),
        )
      },
    },
  ],
}))
