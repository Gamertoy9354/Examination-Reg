import type { IncomingMessage, ServerResponse } from 'node:http'
import { handler } from '../server/handler.js'
import { database } from '../server/store.js'
const { DATABASE_URL, ADMIN_PASSWORD } = process.env
const run =
  DATABASE_URL && ADMIN_PASSWORD && ADMIN_PASSWORD.length >= 16
    ? handler(database(DATABASE_URL), ADMIN_PASSWORD)
    : null
export default async function api(req: IncomingMessage, res: ServerResponse) {
  if (!run) {
    res.statusCode = 503
    res.end(
      JSON.stringify({
        error:
          'Set DATABASE_URL and an ADMIN_PASSWORD of at least 16 characters in Vercel, then redeploy.',
      }),
    )
    return
  }
  await run(req, res)
}
