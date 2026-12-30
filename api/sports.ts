import type { IncomingMessage, ServerResponse } from 'node:http'
import { handler, minAdminPasswordLength, validAdminPassword } from '../server/handler.js'
import { database } from '../server/store.js'
import { supabaseUrl } from '../server/supabase.js'

const DATABASE_URL = supabaseUrl(process.env)
const { ADMIN_PASSWORD } = process.env
const run =
  DATABASE_URL && validAdminPassword(ADMIN_PASSWORD)
    ? handler(database(DATABASE_URL), ADMIN_PASSWORD)
    : null
export default async function api(req: IncomingMessage, res: ServerResponse) {
  if (!run) {
    res.statusCode = 503
    res.end(
      JSON.stringify({
        error: `Configure the Supabase transaction pooler URI (port 6543) as DATABASE_URL and an ADMIN_PASSWORD of at least ${minAdminPasswordLength} characters in Vercel, then redeploy.`,
      }),
    )
    return
  }
  await run(req, res)
}
