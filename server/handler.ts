import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  closed,
  configProblem,
  configSchema,
  draftSchema,
  problem,
  roster,
  type Entry,
} from '../src/domain.js'
import { students, type Store, pageSize } from './store.js'

export const minAdminPasswordLength = 4
// Keep the original submission intact while omitting the retired field from admin views and exports.
export function displayedEntry(entry: Entry) {
  if (entry.labels.year !== 'Year') return entry
  const copy = structuredClone(entry)
  delete copy.labels.year
  delete copy.answers.year
  if (copy.leader) delete copy.leader.extra.year
  for (const person of roster(copy)) delete person.extra.year
  return copy
}
export function validAdminPassword(value: string | undefined): value is string {
  return value !== undefined && Array.from(value).length >= minAdminPasswordLength
}

class Rejection extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
function assert(ok: unknown, message: string, status?: number): asserts ok {
  if (!ok) throw new Rejection(message, status)
}
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
async function body(req: IncomingMessage & { body?: unknown }) {
  assert(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON required.', 415)
  assert(
    !req.headers['sec-fetch-site'] ||
      ['same-origin', 'none'].includes(req.headers['sec-fetch-site']),
    'Invalid origin.',
    403,
  )
  let value = req.body
  if (value === undefined) {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      assert(size <= 1000000, 'Request too large.', 413)
      chunks.push(chunk)
    }
    value = Buffer.concat(chunks).toString()
  }
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      throw new Rejection('Invalid JSON.')
    }
  }
  assert(value && typeof value === 'object', 'Invalid data.')
  return value as Record<string, unknown>
}

export function handler(db: Store, secret: string, local = false) {
  const mac = (s: string) => createHmac('sha256', secret).update(s).digest('hex')
  const failed = new Map<string, number>()
  let nextReset = 0
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'private, no-store')
    const send = (v: unknown) => res.end(JSON.stringify(v))
    const cookie = (token = '') =>
      res.setHeader(
        'Set-Cookie',
        'sw_admin=' +
          token +
          '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
          (token ? 28800 : 0) +
          (local ? '' : '; Secure'),
      )
    try {
      assert(req.method === 'POST', 'POST required.', 405)
      const b = await body(req)
      if (b.action === 'catalog') {
        const s = await db.read()
        const sports = s.config.sports.filter((x) => !x.hidden)
        return send({
          ...s,
          config: { ...s.config, sports },
          counts: Object.fromEntries(sports.map((x) => [x.id, s.counts[x.id] || 0])),
        })
      }
      if (b.action === 'register') {
        const data = draftSchema.safeParse(b.draft)
        assert(
          data.success,
          'Check names, field lengths and enrollment numbers. Use letters, digits, hyphens or slashes for enrollment numbers.',
        )
        const d = data.data
        let result: Entry | undefined
        await db.write(async ({ config, revision, counts }, matching) => {
          assert(
            b.revision === revision,
            'Rules have changed. Reload and check the new rules.',
            409,
          )
          const sport = config.sports.find((s) => s.id === d.sportId)
          assert(sport, 'Sport unavailable.')
          const error = closed(config, sport, counts[sport.id]) || problem(sport, d)
          assert(!error, error || 'Invalid entry.')
          const ids = roster(d).map((p) => p.id)
          const previous = sport.unique || config.maxSports ? await matching(ids) : []
          if (sport.unique)
            assert(
              !previous.some((e) => e.sportId === sport.id),
              'A student on this roster is already registered for this sport.',
              409,
            )
          if (config.maxSports)
            for (const id of ids) {
              const involved = new Set(
                previous.filter((e) => students(e).includes(id)).map((e) => e.sportId),
              )
              involved.add(sport.id)
              assert(
                involved.size <= config.maxSports,
                'A student exceeds the maximum number of sports.',
                409,
              )
            }
          result = {
            ...d,
            id: Date.now() + '-' + randomBytes(6).toString('hex').toUpperCase(),
            created: new Date().toISOString(),
            sport: sport.name,
            category: sport.category,
            notes: sport.notes,
            labels: Object.fromEntries(sport.fields.map((f) => [f.id, f.label])),
          }
          return { entry: result }
        })
        return send(result)
      }
      if (b.action === 'logout') {
        cookie()
        return send({})
      }
      if (b.action === 'login') {
        const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress)
        if (Date.now() > nextReset) {
          failed.clear()
          nextReset = Date.now() + 60000
        }
        const attempts = failed.get(ip) || 0
        assert(attempts < 8, 'Too many attempts. Try again in a minute.', 429)
        failed.set(ip, attempts + 1)
        assert(
          secret &&
            typeof b.password === 'string' &&
            equal(mac('password:' + b.password), mac('password:' + secret)),
          'Incorrect admin password.',
          401,
        )
        failed.delete(ip)
        const until = String(Date.now() + 28800000)
        cookie(until + '.' + mac(until))
        return send({})
      }
      const [time, sig] = (
        /(?:^|;\s*)sw_admin=([^;]+)/.exec(req.headers.cookie || '')?.[1] || ''
      ).split('.')
      assert(
        secret && Number(time) > Date.now() && sig && equal(sig, mac(time)),
        'Please sign in to the admin area.',
        401,
      )
      if (b.action === 'admin') return send(await db.read())
      if (b.action === 'page') {
        const entries = await db.page(typeof b.before === 'string' ? b.before : '')
        return send({
          entries: entries.map(displayedEntry),
          next: entries.length === pageSize ? entries.at(-1)?.id : '',
        })
      }
      if (b.action === 'save') {
        const data = configSchema.safeParse(b.config)
        assert(
          data.success,
          data.error?.issues[0].path.join(' / ') + ' — ' + data.error?.issues[0].message,
        )
        const error = configProblem(data.data)
        assert(!error, error || 'Invalid settings.')
        await db.write(async (state) => {
          assert(
            state.revision === b.revision,
            'Someone changed the rules. Refresh before saving again.',
            409,
          )
          assert(
            state.config.sports.every((x) => data.data.sports.some((y) => x.id === y.id)),
            'Hide sports to retain their history.',
          )
          return { config: data.data }
        })
        return send(await db.read())
      }
      throw new Rejection('Unknown request.', 404)
    } catch (e) {
      res.statusCode = e instanceof Rejection ? e.status : 500
      if (!(e instanceof Rejection)) console.error('Storage error', (e as { code?: string }).code)
      send({
        error:
          e instanceof Rejection
            ? e.message
            : 'Storage unavailable. Check the database connection and retry.',
      })
    }
  }
}
