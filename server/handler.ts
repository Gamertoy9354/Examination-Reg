import { createHmac, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  closed,
  configProblem,
  configSchema,
  draftSchema,
  problem,
  roster,
  enrollment,
  participants,
  customShirt,
  shirtText,
  confirmed,
  leader,
  type Sport,
  type Draft,
  type Entry,
} from '../src/domain.js'
import { students, type Store, pageSize, StorageFull } from './store.js'
import {
  assert,
  attach,
  equal,
  hash,
  random,
  registerFees,
  Rejection,
  review,
  teamReceipts,
  upload,
  view,
} from './office.js'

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
      assert(size <= 4100000, 'Request too large.', 413)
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

async function checkRoster(
  d: Draft,
  sport: Sport,
  maxSports: number,
  matching: (ids: string[]) => Promise<Entry[]>,
  cancelled: string[],
  exclude?: string,
) {
  const ids = roster(d).map((p) => enrollment(p.id))
  const previous =
    sport.unique || maxSports
      ? (await matching(ids)).filter(
          (e) => !e.deleted && e.id !== exclude && !cancelled.includes(e.id),
        )
      : []
  if (sport.unique)
    assert(
      !previous.some((e) => e.sportId === sport.id),
      'A student on this roster is already registered for this sport.',
      409,
    )
  if (maxSports)
    for (const id of ids) {
      const involved = new Set(
        previous.filter((e) => students(e).includes(id)).map((e) => e.sportId),
      )
      involved.add(sport.id)
      assert(involved.size <= maxSports, 'A student exceeds the maximum number of sports.', 409)
    }
}
function checkVersion(entry: Entry | undefined, version: unknown): asserts entry is Entry {
  assert(entry, 'Registration unavailable.', 404)
  assert(
    (entry.version ?? 0) === version,
    'This registration has changed. Refresh the list before continuing.',
    409,
  )
}
export function handler(db: Store, secret: string, local = false) {
  const mac = (s: string) => createHmac('sha256', secret).update(s).digest('hex')
  const failed = new Map<string, number>()
  let nextReset = 0
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'private, no-store')
    const send = (v: unknown) => res.end(JSON.stringify(v))
    const cookie = (token = '', name = 'sw_admin') =>
      res.setHeader(
        'Set-Cookie',
        name +
          '=' +
          token +
          '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
          (token ? 28800 : 0) +
          (local ? '' : '; Secure'),
      )
    try {
      const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress)
      function limit(kind: string, max: number) {
        if (Date.now() > nextReset) {
          failed.clear()
          nextReset = Date.now() + 60000
        }
        const k = kind + ip
        const n = failed.get(k) || 0
        assert(n < max, 'Too many attempts. Try again in a minute.', 429)
        failed.set(k, n + 1)
      }
      function binary(f: { bytes: Buffer; mime: string }, photo = false) {
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Content-Type', f.mime)
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
        if (photo) res.setHeader('Cache-Control', 'public,max-age=120')
        else
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="erp-receipt.' +
              (f.mime === 'application/pdf' ? 'pdf' : 'jpg') +
              '"',
          )
        res.end(f.bytes)
      }
      if (req.method === 'GET') {
        const id = new URL(req.url || '/', 'http://localhost').searchParams.get('photo') || ''
        assert(/^[\w-]{32}$/.test(id), 'Photo unavailable.', 404)
        const f = await db.file(id, 'photo')
        assert(f, 'Photo unavailable.', 404)
        return binary(f, true)
      }
      assert(req.method === 'POST', 'POST required.', 405)
      const b = await body(req)
      if (b.action === 'photos') {
        const visible = new Set(
          (await db.read()).config.sports.filter((s) => !s.hidden).map((s) => s.id),
        )
        return send((await db.office()).photos.filter((p) => visible.has(p.sportId)))
      }
      if (b.action === 'photoLogin') {
        limit('photos', 10)
        const sport = String(b.sportId)
        const pass = (await db.office()).logins[sport]
        assert(
          typeof pass === 'string' &&
            typeof b.password === 'string' &&
            equal(hash(b.password), pass),
          'Invalid sport or password.',
          401,
        )
        failed.delete('photos' + ip)
        const token = sport + '.' + (Date.now() + 28800000)
        cookie(token + '.' + mac('photo:' + pass + token), 'sw_photo')
        return send({ sport })
      }
      if (b.action === 'photoLogout') {
        cookie('', 'sw_photo')
        return send({})
      }
      if (b.action === 'uploadPhoto') {
        const [sport, time, sig] = (
          /(?:^|;\s*)sw_photo=([^;]+)/.exec(req.headers.cookie || '')?.[1] || ''
        ).split('.')
        const authorized = (pass: string) =>
          typeof pass === 'string' &&
          sport === b.sportId &&
          Number(time) > Date.now() &&
          !!sig &&
          equal(sig, mac('photo:' + pass + sport + '.' + time))
        assert(authorized((await db.office()).logins[sport]), 'Sign in for this sport.', 403)
        const f = await upload(b.data, true)
        await db.write(async (state, _, o, files) => {
          assert(
            authorized(o.logins[sport]) &&
              state.config.sports.some((s) => s.id === sport && !s.hidden),
            'Sign in for this sport.',
            403,
          )
          assert(
            o.photos.filter((p) => p.sportId === sport).length < 60,
            'This album is full. Ask the admin to remove older photos.',
          )
          await files.put(f)
          o.photos.unshift({
            id: f.id,
            sportId: sport,
            caption: String(b.caption || '')
              .trim()
              .slice(0, 100),
            size: f.bytes.length,
          })
          return {}
        })
        return send({ id: f.id })
      }
      if (b.action === 'stage') {
        limit('uploads', 100)
        const f = await upload(b.data)
        await db.write(async (_s, _m, _o, files) => {
          await files.put(f)
          return {}
        })
        return send({ upload: f.id })
      }
      if (b.action === 'status' || b.action === 'replace') {
        limit('status', 90)
        const entry = await db.entry(String(b.id))
        assert(
          entry?.access &&
            !entry.deleted &&
            typeof b.access === 'string' &&
            equal(entry.access, b.access),
          'Check your private registration link.',
          404,
        )
        if (b.action === 'replace') {
          checkVersion(entry, b.version ?? 0)
          await db.write(async (_s, _m, o, files, getEntry) => {
            const current = await getEntry(entry.id)
            checkVersion(current, entry.version ?? 0)
            const i = Number(b.index)
            const fee = o.fees.find((f) => f.code === entry.feeKeys?.[i])
            assert(fee && !o.cancelled.includes(entry.id), 'Registration unavailable.')
            await attach({ id: fee.id, name: fee.name, extra: {} }, b.proof, o, files, fee)
            return {}
          })
        }
        return send(view(entry, await db.office(), true))
      }
      if (b.action === 'catalog') {
        const s = await db.read()
        const sports = s.config.sports.filter((x) => !x.hidden)
        return send({
          ...s,
          config: { ...s.config, sports },
          counts: Object.fromEntries(sports.map((x) => [x.id, s.counts[x.id] || 0])),
        })
      }
      async function submit(editing: boolean) {
        const data = draftSchema.safeParse(b.draft)
        assert(
          data.success,
          'Check names, field lengths and enrollment numbers. Use letters, digits, hyphens or slashes for enrollment numbers.',
        )
        const d = data.data
        let result: Entry | undefined
        limit('registrations', 40)
        let newAccess: string | undefined
        await db.write(async ({ config, revision, counts }, matching, o, files, getEntry) => {
          let original: Entry | undefined
          if (editing) {
            original = await getEntry(String(b.id))
            checkVersion(original, b.version)
            assert(
              !original.deleted && d.sportId === original.sportId,
              'Edit the active registration in its original sport.',
            )
          }
          assert(
            b.revision === revision,
            'Rules have changed. Reload and check the new rules.',
            409,
          )
          const sport = config.sports.find((s) => s.id === d.sportId)
          assert(sport, 'Sport unavailable.')
          const error = (!editing && closed(config, sport, counts[sport.id])) || problem(sport, d)
          assert(!error, error || 'Invalid entry.')
          if (!original || !o.cancelled.includes(original.id))
            await checkRoster(d, sport, config.maxSports, matching, o.cancelled, original?.id)
          if (original && enrollment(leader(original).id) !== enrollment(leader(d).id))
            newAccess = random()
          if (sport.fields.some(customShirt)) {
            for (const p of participants(d))
              if (p.extra.shirt) p.extra.shirt = shirtText(p.extra.shirt)
          }
          result = {
            ...d,
            access: newAccess || original?.access || random(),
            version: original ? (original.version ?? 0) + 1 : 0,
            id: original?.id || Date.now() + '-' + randomBytes(6).toString('hex').toUpperCase(),
            created: original?.created || new Date().toISOString(),
            sport: sport.name,
            category: sport.category,
            notes: sport.notes,
            labels: Object.fromEntries(sport.fields.map((f) => [f.id, f.label])),
          }
          await registerFees(result, b.proofs, o, files, original)
          const entry = result
          if (editing) return { replace: entry }
          result = view(entry, o, true)
          return { entry }
        })
        return send(editing ? { newAccess } : result)
      }
      if (b.action === 'register') return await submit(false)
      if (b.action === 'logout') {
        cookie()
        return send({})
      }
      if (b.action === 'login') {
        limit('admin', 8)
        assert(
          secret &&
            typeof b.password === 'string' &&
            equal(mac('password:' + b.password), mac('password:' + secret)),
          'Incorrect admin password.',
          401,
        )
        failed.delete('admin' + ip)
        const until = String(Date.now() + 28800000)
        cookie(until + '.' + mac('admin:' + (await db.office()).signingKey + until))
        return send({})
      }
      const [time, sig] = (
        /(?:^|;\s*)sw_admin=([^;]+)/.exec(req.headers.cookie || '')?.[1] || ''
      ).split('.')
      assert(
        secret &&
          Number(time) > Date.now() &&
          sig &&
          equal(sig, mac('admin:' + (await db.office()).signingKey + time)),
        'Please sign in to the admin area.',
        401,
      )
      if (b.action === 'admin') return send(await db.read())
      if (b.action === 'editEntry') return await submit(true)
      if (b.action === 'deleteEntry' || b.action === 'restoreEntry') {
        const deleting = b.action === 'deleteEntry'
        await db.write(async (state, matching, o, _files, getEntry) => {
          const entry = await getEntry(String(b.id))
          checkVersion(entry, b.version)
          assert(!!entry.deleted !== deleting, 'Refresh the registrations.', 409)
          if (!o.cancelled.includes(entry.id)) {
            const count = state.counts[entry.sportId] ?? 0
            if (!deleting) {
              const sport = state.config.sports.find((s) => s.id === entry.sportId)
              assert(sport, 'Sport unavailable.')
              assert(!sport.limit || count < sport.limit, 'Event full.', 409)
              await checkRoster(
                entry,
                sport,
                state.config.maxSports,
                matching,
                o.cancelled,
                entry.id,
              )
            }
            state.counts[entry.sportId] = Math.max(0, count + (deleting ? -1 : 1))
          }
          return { replace: { ...entry, deleted: deleting, version: (entry.version ?? 0) + 1 } }
        })
        return send({})
      }
      if (b.action === 'office') {
        const { fees, photos, logins } = await db.office()
        return send({
          fees: fees.map(({ code, hash, ...f }) => f),
          photos,
          accounts: Object.keys(logins),
        })
      }
      if (b.action === 'rotate') {
        const password = random()
        await db.write(async (s, _m, o) => {
          const sport = s.config.sports.find((x) => x.id === b.sportId)
          assert(sport, 'Unknown sport.')
          o.logins[sport.id] = hash(password)
          return {}
        })
        return send({ password })
      }
      if (b.action === 'removePhoto') {
        await db.write(async (_s, _m, o, files) => {
          const photo = o.photos.find((p) => p.id === b.id)
          assert(photo, 'Photo unavailable.')
          o.photos = o.photos.filter((p) => p.id !== photo.id)
          await files.remove(photo.id)
          return {}
        })
        return send({})
      }
      if (b.action === 'teamReceipts') {
        const entry = await db.entry(String(b.id))
        assert(entry && !entry.deleted, 'Registration unavailable.', 404)
        if (b.version !== undefined) checkVersion(entry, b.version)
        return send(teamReceipts(entry, await db.office()))
      }
      if (b.action === 'receipt') {
        const file = await db.file(String(b.file), 'receipt')
        assert(file, 'Receipt not found.', 404)
        return binary(file)
      }
      if (b.action === 'reviewFee') {
        await db.write(async (_s, _m, o) => {
          review(o, b)
          return {}
        })
        return send({})
      }
      if (b.action === 'cancelPending') {
        await db.write(async (state, _m, o, _files, getEntry) => {
          const entry = await getEntry(String(b.id))
          assert(entry && !entry.deleted, 'Registration unavailable.')
          checkVersion(entry, b.version ?? 0)
          assert(
            !o.cancelled.includes(entry.id) && !confirmed(view(entry, o)),
            'Only unconfirmed registrations can be cancelled.',
          )
          o.cancelled.push(entry.id)
          state.counts[entry.sportId] = Math.max(0, state.counts[entry.sportId] - 1)
          return { replace: { ...entry, version: (entry.version ?? 0) + 1 } }
        })
        return send({})
      }
      if (b.action === 'page') {
        const entries = await db.page(typeof b.before === 'string' ? b.before : '')
        const office = await db.office()
        return send({
          entries: entries.map((e) => view(displayedEntry(e), office)),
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
      if (e instanceof StorageFull) {
        res.statusCode = 507
        return send({ error: 'File storage is full. Try again later or contact the organizers.' })
      }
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
