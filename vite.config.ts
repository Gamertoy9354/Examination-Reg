import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { handler, minAdminPasswordLength, validAdminPassword } from './server/handler.js'
import { localStore } from './server/local.js'
import { database } from './server/store.js'
import { supabaseUrl } from './server/supabase.js'
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'local-api',
      configureServer(server) {
        const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
        const raw = env.SUPABASE_DB_URL || env.DATABASE_URL || env.POSTGRES_URL
        const local =
          raw && ['localhost', '127.0.0.1', '[::1]'].includes(URL.parse(raw)?.hostname ?? '')
        const connection = local ? raw : supabaseUrl(env)
        if (raw && !connection)
          throw Error('Use a Supabase transaction pooler URI or a local test database.')
        const password = env.ADMIN_PASSWORD || (connection ? undefined : 'local-admin')
        if (!validAdminPassword(password))
          throw Error(`Set ADMIN_PASSWORD to at least ${minAdminPasswordLength} characters.`)
        server.middlewares.use(
          '/api/sports',
          handler(connection ? database(connection) : localStore(env.SW_LOCAL_DIR), password, true),
        )
      },
    },
  ],
}))
