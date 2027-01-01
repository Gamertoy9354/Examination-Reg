import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { localStore } from '../server/local.js'
import { handler, validAdminPassword } from '../server/handler.js'
import { database } from '../server/store.js'
import { defaults } from '../src/defaults.js'
import postgres from 'postgres'
import sharp from 'sharp'
test('admin password requires at least four characters', () => {
  assert.equal(validAdminPassword(undefined), false)
  assert.equal(validAdminPassword(''), false)
  assert.equal(validAdminPassword('123'), false)
  assert.equal(validAdminPassword('1234'), true)
  assert.equal(validAdminPassword('longer-password'), true)
})
test('private data, competing submissions, normalized enrollment, stale forms and cross-sport limits', async (t) => {
  const db = process.env.SW_API_TEST_DATABASE_URL
    ? database(process.env.SW_API_TEST_DATABASE_URL)
    : localStore(mkdtempSync(join(tmpdir(), 'kaushalya-')))
  const server = createServer(handler(db, 'test-password', true))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/sports'
  const call = (action: string, data: object = {}, cookie = '') =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ action, ...data }),
    })
  assert.equal((await call('page')).status, 401)
  assert.equal((await call('save', { config: defaults })).status, 401)
  assert.equal((await call('login', { password: 'invalid' })).status, 401)
  const login = await call('login', { password: 'test-password' })
  const cookie = login.headers.get('set-cookie')!.split(';')[0]
  assert.equal((await call('admin', {}, cookie)).status, 200)
  const draft = {
    team: '',
    sportId: 'sport-5',
    players: [
      {
        name: 'Test',
        id: 'ex-123',
        extra: { branch: 'Information Technology', class: '25', section: 'NA', shirt: 'M' },
      },
    ],
    reserves: [],
    answers: { email: 'test@example.org', phone: '0000000000' },
    division: 'Girls',
  }
  const data = (
    await sharp({ create: { width: 70, height: 60, channels: 3, background: 'red' } })
      .png()
      .toBuffer()
  ).toString('base64')
  const proof = await (await call('stage', { data })).json()
  const send = (d: object, revision = 1) =>
    call('register', { draft: d, revision, proofs: [proof] })
  assert.equal((await send({ ...draft, division: 'Other' })).status, 400)
  assert.equal((await send({ ...draft, answers: {} })).status, 400)
  for (const invalid of [
    { branch: 'IT' },
    { class: '27' },
    { section: 'D' },
    { section: '' },
    { shirt: '' },
    { shirt: 'Other' },
    { shirt: 'Other:   ' },
    { shirt: 'XXXS' },
  ]) {
    const student = draft.players[0]
    const players = [{ ...student, extra: { ...student.extra, ...invalid } }]
    assert.equal((await send({ ...draft, players })).status, 400)
  }
  const results = await Promise.all([send(draft), send(draft), send(draft)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
  const publicData = await (await call('catalog')).json()
  assert.equal(publicData.counts['sport-5'], 1)
  assert.equal(JSON.stringify(publicData).includes('test@example.org'), false)
  const entries = (await (await call('page', {}, cookie)).json()).entries
  assert.equal(entries.length, 1)
  assert.equal(entries[0].players[0].id, 'EX-123')
  assert.deepEqual(entries[0].players[0].extra, draft.players[0].extra)
  const config = { ...defaults, maxSports: 1 }
  assert.equal((await call('save', { config, revision: 1 }, cookie)).status, 200)
  assert.equal((await call('save', { config, revision: 1 }, cookie)).status, 409)
  const other = { ...draft, sportId: 'sport-6' }
  assert.equal((await send(other)).status, 409)
  assert.match((await (await send(other, 2)).json()).error, /maximum/)
  assert.equal(
    (await call('save', { config: { ...config, open: false }, revision: 2 }, cookie)).status,
    200,
  )
  assert.match((await (await send(other, 3)).json()).error, /closed/)
  if (process.env.SW_API_TEST_DATABASE_URL) {
    const url = process.env.SW_API_TEST_DATABASE_URL
    const sql = postgres(url, { prepare: false })
    try {
      // A fresh server instance must not reset the catalog or lose entries.
      const afterRestart = await database(url).read()
      assert.equal(afterRestart.config.open, false)
      assert.equal(afterRestart.counts['sport-5'], 1)
      const [flags] = await sql`
        select count(*)::int as protected from pg_class
        where relnamespace=to_regnamespace('sports_week') and relkind='r' and relrowsecurity`
      assert.equal(flags.protected, 4)
      const [row] = await sql`select sport, division, captain from sports_week.registrations`
      assert.deepEqual([row.sport, row.division, row.captain], ['Chess', 'Girls', 'Test'])
    } finally {
      await sql.end()
    }
  }
})
