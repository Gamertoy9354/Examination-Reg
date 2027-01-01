import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import sharp from 'sharp'
import { PDFDocument } from 'pdf-lib'
import { localStore } from '../server/local.js'
import { handler } from '../server/handler.js'
import { database } from '../server/store.js'
import { confirmed } from '../src/domain.js'

test('only verified, identity-bound payments confirm rosters and photo access is isolated', async (t) => {
  const db = process.env.SW_FEE_TEST_DATABASE_URL
    ? database(process.env.SW_FEE_TEST_DATABASE_URL)
    : localStore(mkdtempSync(join(tmpdir(), 'fee-test-')))
  const server = createServer(handler(db, 'test-secret', true))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const url = 'http://127.0.0.1:' + addr.port + '/api/sports'
  const call = async (action: string, data: object = {}, cookie = '', status = 200) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ action, ...data }),
    })
    assert.equal(r.status, status, action + ' ' + (r.status === status ? '' : await r.text()))
    return r
  }
  const login = await call('login', { password: 'test-secret' })
  const admin = login.headers.get('set-cookie')!.split(';')[0]
  const data = (
    await sharp({ create: { width: 40, height: 50, channels: 3, background: 'green' } })
      .png()
      .toBuffer()
  ).toString('base64')
  const stage = async (v = data) => (await call('stage', { data: v })).json()
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const pdfData = Buffer.from(await pdf.save()).toString('base64')
  await call('stage', { data: 'ZmFrZQ==' }, '', 400)
  const draft = (sportId: string, id = 'ST1', name = 'Riya Shah') => ({
    sportId,
    team: '',
    division: 'Girls',
    answers: { phone: '0000000000', email: 'student@example.com' },
    players: [{ id, name, extra: { branch: 'Pharmacy', class: '24', section: 'B', shirt: 'M' } }],
    reserves: [],
  })
  const register = (d: object, proof: object, status = 200) =>
    call('register', { draft: d, revision: 1, proofs: [proof] }, '', status)
  await call('register', { draft: draft('sport-5'), revision: 1 }, '', 400)
  const entry = await (await register(draft('sport-5'), await stage())).json()
  const key = { id: entry.id, access: entry.access }
  assert.equal(confirmed(entry), false)
  await call('status', { id: entry.id, access: 'wrong' }, '', 404)
  const code = entry.fees[0].code
  await register(draft('sport-6', 'ST2'), { code }, 400)
  await register(draft('sport-6', 'ST2'), await stage(), 409)
  await register(draft('sport-6', 'ST1', 'Other Student'), { code }, 400)
  await register(draft('sport-5', 'ST-1'), { code }, 409)
  const second = await (await register(draft('sport-6'), { code })).json()
  const office = async () => (await call('office', {}, admin)).json()
  const file = (await office()).fees[0].file
  await call('receipt', { file }, '', 401)
  await call('teamReceipts', key, '', 401)
  const manifest = async (id: string) => (await call('teamReceipts', { id }, admin)).json()
  assert.equal((await manifest(entry.id))[0].file, file)
  assert.equal((await fetch(url + '?photo=' + file)).status, 404)
  assert.equal((await call('receipt', { file }, admin)).headers.get('content-type'), 'image/jpeg')
  await call('reviewFee', { file, decision: 'reject', reason: 'Unreadable' }, admin)
  assert.equal((await (await call('status', key)).json()).fees[0].status, 'rejected')
  await call('replace', { ...key, index: 0, proof: await stage(pdfData) })
  const next = (await office()).fees[0].file
  await call('receipt', { file }, admin, 404)
  const approve = { decision: 'approve', file: next, checked: true, reference: 'ERP-001' }
  await call('reviewFee', approve, '', 401)
  await call('reviewFee', { ...approve, checked: false }, admin, 400)
  await call('reviewFee', approve, admin)
  const current = await manifest(entry.id)
  assert.deepEqual(current, await manifest(second.id))
  assert.equal(current[0].file, next)
  assert.equal(current[0].reference, approve.reference)
  assert.equal(current[0].mime, 'application/pdf')
  assert.ok(!JSON.stringify(current).includes(code))
  assert.ok(!JSON.stringify(current).includes(key.access))
  for (const e of [entry, second])
    assert.ok(confirmed(await (await call('status', { id: e.id, access: e.access })).json()))
  assert.ok(confirmed(await (await register(draft('sport-7'), await stage(pdfData))).json()))
  // The captain's existing payment covers only her own spot on the cricket roster.
  const cricketRoster = Array.from({ length: 15 }, (_, i) => ({
    id: 'ST' + (i + 1),
    name: i === 0 ? 'Riya Shah' : 'Student ' + (i + 1),
    extra: { branch: 'Pharmacy', class: '24', section: 'B', shirt: 'L', phone: '0000000000' },
  }))
  const cricket = {
    sportId: 'sport-0',
    team: 'Sample Cricket',
    division: 'Girls',
    answers: { email: 'student@example.com' },
    players: cricketRoster.slice(0, 11),
    reserves: cricketRoster.slice(11),
  }
  const proofCount = await register(cricket, { code }, 400)
  assert.match((await proofCount.json()).error, /Every participant/)
  const duplicate = await call(
    'register',
    { draft: cricket, revision: 1, proofs: Array(15).fill({ code }) },
    '',
    400,
  )
  assert.match((await duplicate.json()).error, /Student 2/)
  assert.equal((await db.read()).counts['sport-0'] ?? 0, 0)
  assert.equal((await office()).fees.length, 1)
  const pending = await (
    await register(draft('sport-8', 'ST2', 'Another Student'), await stage())
  ).json()
  await call(
    'reviewFee',
    { ...approve, file: (await office()).fees[1].file, reference: 'erp001' },
    admin,
    409,
  )
  await call('cancelPending', { id: pending.id }, admin)
  await call('cancelPending', key, admin, 400)
  const sportId = 'sport-0'
  const { password } = await (await call('rotate', { sportId }, admin)).json()
  await call('photoLogin', { sportId: 'sport-1', password }, '', 401)
  const login2 = await call('photoLogin', { sportId, password })
  const photo = login2.headers.get('set-cookie')!.split(';')[0]
  await call('admin', {}, photo, 401)
  await call('receipt', { file: next }, photo, 401)
  await call('teamReceipts', key, photo, 401)
  const edit = {
    id: entry.id,
    version: 0,
    revision: 1,
    draft: draft('sport-5', 'ST1', 'Riya M Shah'),
    proofs: [null],
  }
  for (const action of ['editEntry', 'deleteEntry', 'restoreEntry']) {
    await call(action, edit, '', 401)
    await call(action, edit, photo, 401)
  }
  await call('editEntry', edit, admin)
  await call('editEntry', edit, admin, 409)
  await call('teamReceipts', { id: entry.id, version: 0 }, admin, 409)
  await call('replace', { ...key, index: 0, version: 0 }, '', 409)
  const updated = await (await call('status', key)).json()
  assert.equal(updated.players[0].name, 'Riya M Shah')
  assert.equal(updated.fees[0].code, code)
  assert.equal((await manifest(entry.id))[0].file, next)
  await call('editEntry', { ...edit, version: 1, draft: draft('sport-5', 'NEW') }, admin, 400)
  await call('deleteEntry', { id: entry.id, version: 1 }, admin)
  await call('status', key, '', 404)
  assert.equal((await db.read()).counts['sport-5'], 0)
  assert.ok(
    confirmed(await (await call('status', { id: second.id, access: second.access })).json()),
  )
  await call('restoreEntry', { id: entry.id, version: 2 }, admin)
  assert.ok(confirmed(await (await call('status', key)).json()))
  assert.equal((await db.read()).counts['sport-5'], 1)
  await call('deleteEntry', { id: entry.id, version: 3 }, admin)
  const again = await (await register(draft('sport-5'), { code })).json()
  await call('restoreEntry', { id: entry.id, version: 4 }, admin, 409)
  const switched = await (
    await call(
      'editEntry',
      {
        ...edit,
        id: again.id,
        draft: draft('sport-5', 'ST2', 'Another Student'),
        proofs: [{ code: pending.fees[0].code }],
      },
      admin,
    )
  ).json()
  await call('status', { id: again.id, access: again.access }, '', 404)
  const changed = await (await call('status', { id: again.id, access: switched.newAccess })).json()
  assert.equal(changed.fees[0].status, 'pending')
  assert.equal(changed.fees[0].id, 'ST2')
  await call('restoreEntry', { id: entry.id, version: 4 }, admin)
  assert.equal((await db.read()).counts['sport-5'], 2)
  await call('reviewFee', approve, photo, 401)
  await call('uploadPhoto', { sportId: 'sport-1', data }, photo, 403)
  await call('uploadPhoto', { sportId, data: pdfData }, photo, 400)
  const { id } = await (await call('uploadPhoto', { sportId, data }, photo)).json()
  assert.equal((await fetch(url + '?photo=' + id)).headers.get('content-type'), 'image/jpeg')
  assert.equal((await (await call('photos')).json())[0].sportId, sportId)
  await call('rotate', { sportId }, admin)
  await call('uploadPhoto', { sportId, data }, photo, 403)
  await call('removePhoto', { id }, admin)
  assert.equal((await fetch(url + '?photo=' + id)).status, 404)
  for (const action of ['catalog', 'photos']) {
    const body = await (await call(action)).text()
    for (const secret of [password, code, key.access, next, 'student@example.com', 'signingKey'])
      assert.ok(!body.includes(secret))
  }
})
