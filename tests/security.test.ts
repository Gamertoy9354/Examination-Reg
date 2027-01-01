// Each check reproduces a way the site could be abused. None of them may work.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomBytes } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { localStore } from '../server/local.js'
import { handler } from '../server/handler.js'
import { database } from '../server/store.js'

const url = process.env.SW_SECURITY_TEST_DATABASE_URL
const db = url ? database(url) : localStore(mkdtempSync(join(tmpdir(), 'security-')))
const password = 'correct horse battery'
// Separate handlers stand in for the many short-lived server instances in production.
const start = async () => {
  const server = createServer(handler(db, password, true))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  server.unref()
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/sports'
}
const origin = await start()
const call = (action: string, data: object = {}, headers: object = {}, to = origin) =>
  fetch(to, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', connection: 'close', ...headers },
    body: JSON.stringify({ action, ...data }),
  })
const from = (ip: string) => ({ 'x-vercel-forwarded-for': ip })
const draft = (id: string, extra: object = {}) => ({
  sportId: 'sport-5',
  team: '',
  division: 'Boys',
  answers: { phone: '0000000000', email: 'student@example.org' },
  players: [
    {
      name: 'Test Student',
      id,
      extra: { branch: 'Pharmacy', class: '25', section: 'A', shirt: 'M' },
    },
  ],
  reserves: [],
  ...extra,
})
const register = (d: object) => call('register', { draft: d, revision: 1, proofs: [null] })
const pdf = async (edit?: (d: PDFDocument) => void, objectStreams = true) => {
  const d = await PDFDocument.create()
  d.addPage()
  edit?.(d)
  return Buffer.from(await d.save({ useObjectStreams: objectStreams }))
}
const stage = (bytes: Buffer, ip = '198.51.100.1') =>
  call('stage', { data: bytes.toString('base64') }, from(ip))

test('password guessing stays blocked across server instances and IPv6 addresses', async () => {
  const servers = await Promise.all(Array.from({ length: 4 }, start))
  const guess = async (ip: string, n: number, kind = 'login') =>
    (await call(kind, { password: 'guess' + n, sportId: 'sport-0' }, from(ip), servers[n % 4]))
      .status
  const statuses = []
  for (let i = 0; i < 28; i++) statuses.push(await guess('203.0.113.5', i))
  assert.ok(statuses.filter((s) => s === 401).length <= 20, 'guesses tried: ' + statuses)
  assert.equal(statuses.at(-1), 429)
  const v6 = []
  for (let i = 0; i < 28; i++) v6.push(await guess('2001:db8:1:2::' + (i + 1).toString(16), i))
  assert.equal(v6.at(-1), 429, 'changing IPv6 address resets the limit')
  const photo = []
  for (let i = 0; i < 28; i++) photo.push(await guess('203.0.113.9', i, 'photoLogin'))
  assert.equal(photo.at(-1), 429)
  // Everyone else can still sign in, and success clears earlier mistakes.
  for (let i = 0; i < 6; i++) await guess('203.0.113.77', i)
  for (let i = 0; i < 3; i++)
    assert.equal((await call('login', { password }, from('203.0.113.77'), servers[i])).status, 200)
})

test('forged, altered and expired admin sessions are refused', async () => {
  const cookie = (await call('login', { password })).headers.get('set-cookie')!
  assert.match(cookie, /HttpOnly; SameSite=Strict/)
  const [time, sig] = cookie.split(';')[0].slice('sw_admin='.length).split('.')
  const as = async (v: string) => (await call('office', {}, { cookie: 'sw_admin=' + v })).status
  assert.equal(await as(time + '.' + sig), 200)
  for (const bad of [
    Number(time) + 1000 + '.' + sig,
    time + '.' + sig.replace(/^./, (c) => (c === '0' ? '1' : '0')),
    time + '.',
    Date.now() - 1 + '.' + sig,
    'Infinity.' + sig,
    '',
  ])
    assert.equal(await as(bad), 401, bad)
  for (const action of [
    'admin',
    'live',
    'office',
    'page',
    'save',
    'editEntry',
    'deleteEntry',
    'restoreEntry',
    'rotate',
    'removePhoto',
    'teamReceipts',
    'receipt',
  ])
    assert.equal((await call(action, { since: 0 })).status, 401, action)
  const cross = await call('login', { password }, { 'sec-fetch-site': 'cross-site' })
  assert.equal(cross.status, 403)
  const form = await fetch(origin, { method: 'POST', body: 'action=login' })
  assert.equal(form.status, 415)
})

test('hidden characters and email link tricks cannot enter a registration', async () => {
  const person = draft('HID1').players[0]
  const res = await register(
    draft('HID1', { players: [{ ...person, name: 'Ra\u0000vi\u202e\u2066 Shah\u0007' }] }),
  )
  assert.equal(res.status, 200, await res.clone().text())
  assert.doesNotMatch((await res.json()).players[0].name, /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u)
  for (const email of ['a@b.co?bcc=x%40evil.test', 'a@b.co&body=hi', '"<b>"@b.co'])
    assert.equal(
      (await register(draft('HID2', { answers: { phone: '0000000000', email } }))).status,
      400,
      email,
    )
  for (const email of ["o'brien+sports@mail.rngpit.ac.in"])
    assert.equal(
      (await register(draft('HID3', { answers: { phone: '0000000000', email } }))).status,
      200,
    )
  for (const key of ['constructor', 'isAdmin']) {
    const extra = JSON.parse('{"' + key + '":"x"}')
    const p = { ...person, id: 'HID4', extra: { ...person.extra, ...extra } }
    assert.equal((await register(draft('HID4', { players: [p] }))).status, 400, key)
  }
  // Parsed JSON can hold a real “__proto__” key. It must vanish without touching other objects.
  const proto = JSON.parse('{"__proto__":{"polluted":"yes"}}')
  const p = {
    ...person,
    id: 'HID5',
    extra: JSON.parse(
      JSON.stringify(person.extra).replace('{', '{"__proto__":{"polluted":"yes"},'),
    ),
  }
  assert.ok(Object.hasOwn(proto, '__proto__') && Object.hasOwn(p.extra, '__proto__'))
  const saved = await (await register(draft('HID5', { players: [p] }))).text()
  assert.ok(!saved.includes('polluted'), saved)
  assert.equal(({} as { polluted?: string }).polluted, undefined)
})

test('PDF receipts cannot carry scripts or exhaust the server', async () => {
  assert.equal((await stage(await pdf())).status, 200)
  const script = (d: PDFDocument) => {
    const action = d.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') })
    d.catalog.set(PDFName.of('AA'), d.context.obj({ WC: d.context.register(action) }))
  }
  assert.equal((await stage(await pdf(script))).status, 400, 'script inside a compressed object')
  const plain = (await pdf(script, false)).toString('latin1')
  const disguised = plain.replaceAll('/JavaScript', '/J#61vaScript').replaceAll('/JS', '/J#53')
  assert.equal((await stage(Buffer.from(disguised, 'latin1'))).status, 400, 'disguised name')
  // 300 KB that unpacks to 300 MB.
  const bomb = deflateSync(Buffer.alloc(300_000_000, 32), { level: 9 })
  const file = Buffer.concat([
    Buffer.from(
      '%PDF-1.5\n1 0 obj\n<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length ' +
        bomb.length +
        '>>\nstream\n',
    ),
    bomb,
    Buffer.from('\nendstream\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF'),
  ])
  const before = process.memoryUsage.rss()
  assert.equal((await stage(file)).status, 400)
  const grown = (process.memoryUsage.rss() - before) / 1e6
  assert.ok(grown < 150, 'memory grew by ' + grown.toFixed(0) + ' MB')
})

test('public answers never contain private data', async () => {
  const entry = await (await register(draft('PRIV1'))).json()
  for (const action of ['catalog', 'photos']) {
    const text = await (await call(action)).text()
    for (const secret of ['PRIV1', entry.access, entry.id, 'signingKey', '"logins"', '"fees"'])
      assert.ok(!text.includes(secret), action + ' ' + secret)
  }
  const many = (n: number) => call('savedReceipts', { ids: Array(121).fill('X' + n) })
  const statuses = []
  for (let i = 0; i < 40; i++) statuses.push((await many(i)).status)
  assert.ok(statuses.includes(429), 'thousands of enrollment numbers a minute can be checked')
})

test('one network cannot block everyone else’s receipt uploads', { skip: !url }, async () => {
  const large = async () =>
    Buffer.concat([
      await pdf(),
      Buffer.from('\n%'),
      Buffer.from(randomBytes(940_000).toString('hex')),
    ])
  const sent = []
  for (let i = 0; i < 48; i++)
    sent.push((await stage(await large(), '203.0.113.' + (i % 2))).status)
  const student = await stage(await large(), '198.51.100.77')
  assert.equal(student.status, 200, 'uploads are blocked: ' + sent)
  const { upload } = await student.json()
  for (let i = 0; i < 25; i++) await stage(await large(), '203.0.113.' + (i % 2))
  const d = draft('FLOOD1')
  d.players[0].extra.branch = 'Civil Engineering'
  const res = await call('register', { draft: d, revision: 1, proofs: [{ upload }] })
  assert.equal(res.status, 200, await res.text())
})
