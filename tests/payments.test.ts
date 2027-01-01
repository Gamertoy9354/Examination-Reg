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

test('identity-bound receipts immediately confirm rosters and photo access is isolated', async (t) => {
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
  const civil = 'Civil Engineering'
  const draft = (sportId: string, id = 'ST1', name = 'Riya Shah', branch = civil, year = '24') => ({
    sportId,
    team: '',
    division: 'Girls',
    answers: { phone: '0000000000', email: 'student@example.com' },
    players: [{ id, name, extra: { branch, class: year, section: 'B', shirt: 'M' } }],
    reserves: [],
  })
  const register = (d: object, proof: object, status = 200) =>
    call('register', { draft: d, revision: 1, proofs: [proof] }, '', status)
  await call('register', { draft: draft('sport-5'), revision: 1 }, '', 400)
  const entry = await (await register(draft('sport-5'), await stage())).json()
  const key = { id: entry.id, access: entry.access }
  assert.equal(confirmed(entry), true)
  await call('status', { id: entry.id, access: 'wrong' }, '', 404)
  const code = entry.fees[0].code
  await register(draft('sport-6', 'ST2'), { code }, 400)
  await register(draft('sport-6', 'ST2'), await stage(), 409)
  const saved = async (ids: unknown, status = 200) =>
    (await call('savedReceipts', { ids }, '', status)).json()
  assert.deepEqual(await saved(['st-1', 'ST/1', 'ST2', '']), { saved: ['ST1'] })
  await saved('ST1', 400)
  await saved(Array(122).fill('ST1'), 400)
  await register(draft('sport-5', 'ST-1'), { code }, 409)
  // The same enrollment reuses its receipt without an upload or a code.
  const second = await (
    await call('register', { draft: draft('sport-6'), revision: 1, proofs: [null] })
  ).json()
  assert.ok(confirmed(second))
  // A fresh photo of the receipt must not block the student or be stored twice.
  const retake = await stage(
    (
      await sharp({ create: { width: 44, height: 50, channels: 3, background: 'blue' } })
        .png()
        .toBuffer()
    ).toString('base64'),
  )
  const third = await (await register(draft('sport-9', 'ST-1', 'Riya S'), retake)).json()
  assert.ok(confirmed(third))
  assert.equal(third.fees[0].name, 'Riya S')
  assert.equal(await db.file(retake.upload, 'receipt'), undefined)
  const office = async () => (await call('office', {}, admin)).json()
  const file = (await office()).fees[0].file
  await call('receipt', { file }, '', 401)
  await call('teamReceipts', key, '', 401)
  const manifest = async (id: string) => (await call('teamReceipts', { id }, admin)).json()
  assert.equal((await manifest(entry.id))[0].file, file)
  assert.equal((await fetch(url + '?photo=' + file)).status, 404)
  assert.equal((await call('receipt', { file }, admin)).headers.get('content-type'), 'image/jpeg')
  const next = file
  await call('reviewFee', { file, decision: 'reject' }, admin, 404)
  assert.equal(entry.fees[0].status, 'received')
  await db.write(async (_s, _m, o) => {
    o.fees[0].status = 'pending'
    return {}
  })
  assert.ok(confirmed(await (await call('status', key)).json()))
  const current = await manifest(entry.id)
  assert.deepEqual(current, await manifest(second.id))
  assert.deepEqual(current, await manifest(third.id))
  assert.equal(current[0].file, next)
  assert.equal(current[0].mime, 'image/jpeg')
  assert.ok(!JSON.stringify(current).includes(code))
  assert.ok(!JSON.stringify(current).includes(key.access))
  for (const e of [entry, second])
    assert.ok(confirmed(await (await call('status', { id: e.id, access: e.access })).json()))
  assert.ok(confirmed(await (await register(draft('sport-7'), await stage())).json()))
  // The captain's existing payment covers only her own spot on the cricket roster.
  const cricketRoster = Array.from({ length: 15 }, (_, i) => ({
    id: 'ST' + (i + 1),
    name: i === 0 ? 'Riya Shah' : 'Student ' + (i + 1),
    extra: { branch: civil, class: '24', section: 'B', shirt: 'L', phone: '0000000000' },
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
  const other = await (
    await register(draft('sport-8', 'ST2', 'Another Student'), await stage(pdfData))
  ).json()
  assert.ok(confirmed(other))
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
  await call('replace', { ...key, index: 0, version: 0 }, '', 401)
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
        proofs: [{ code: other.fees[0].code }],
      },
      admin,
    )
  ).json()
  await call('status', { id: again.id, access: again.access }, '', 404)
  const changed = await (await call('status', { id: again.id, access: switched.newAccess })).json()
  assert.equal(changed.fees[0].status, 'received')
  assert.equal(changed.fees[0].id, 'ST2')
  await call('restoreEntry', { id: entry.id, version: 4 }, admin)
  assert.equal((await db.read()).counts['sport-5'], 2)
  await call('uploadPhoto', { sportId: 'sport-1', data }, photo, 403)
  await call('uploadPhoto', { sportId, data: pdfData }, photo, 400)
  const { id } = await (await call('uploadPhoto', { sportId, data }, photo)).json()
  assert.equal((await fetch(url + '?photo=' + id)).headers.get('content-type'), 'image/jpeg')
  assert.equal((await (await call('photos')).json())[0].sportId, sportId)
  await call('rotate', { sportId }, admin)
  await call('uploadPhoto', { sportId, data }, photo, 403)
  await call('removePhoto', { id }, admin)
  assert.equal((await fetch(url + '?photo=' + id)).status, 404)
  // Pharmacy students and class 23 register without a receipt. Everyone else still needs one.
  const before = (await office()).fees.length
  const free = async (id: string, branch: string, year: string, status = 200) =>
    (
      await call(
        'register',
        { draft: draft('sport-9', id, 'Exempt', branch, year), revision: 1, proofs: [null] },
        '',
        status,
      )
    ).json()
  const pharmacist = await free('EX1', 'Pharmacy', '26')
  assert.ok(confirmed(pharmacist))
  assert.deepEqual(pharmacist.fees, [])
  assert.ok(confirmed(await free('EX2', civil, '23')))
  assert.match((await free('EX3', civil, '24', 400)).error, /attach your ERP receipt/)
  assert.equal((await office()).fees.length, before)
  assert.deepEqual(await manifest(pharmacist.id), [])
  const change = (branch: string, version: number, proof: unknown, status = 200) =>
    call(
      'editEntry',
      {
        id: pharmacist.id,
        version,
        revision: 1,
        draft: draft('sport-9', 'EX1', 'Exempt', branch, '26'),
        proofs: [proof],
      },
      admin,
      status,
    )
  await change('Pharmacy', 0, null)
  await change(civil, 1, null, 400)
  const fresh = await sharp({ create: { width: 48, height: 50, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  await change(civil, 1, await stage(fresh.toString('base64')))
  assert.equal((await manifest(pharmacist.id)).length, 1)
  // A receipt that is already linked stays linked if the student later becomes exempt.
  await change('Pharmacy', 2, null)
  assert.equal((await manifest(pharmacist.id)).length, 1)
  // An open dashboard receives only what changed after the number it already has.
  const live = async (since: unknown, status = 200) =>
    (await call('live', { since }, admin, status)).json()
  const { changes } = await (await call('admin', {}, admin)).json()
  assert.ok(changes > 0)
  assert.deepEqual(await live(changes), { changes })
  for (const bad of [-1, 1.5, '1', undefined, 2 ** 31]) await live(bad, 400)
  await call('live', { since: 0 }, '', 401)
  const edited = await live(changes - 1)
  assert.deepEqual(
    edited.entries.map((e: { id: string }) => e.id),
    [pharmacist.id],
  )
  assert.equal(edited.changes, changes)
  assert.deepEqual(
    edited.fees.map((f: { id: string }) => f.id),
    ['EX1'],
  )
  assert.ok(confirmed(edited.entries[0]))
  const everything = await live(0)
  const listed = await (await call('page', { before: '' }, admin)).json()
  const byId = (list: { id: string }[]) => [...list].sort((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(byId(everything.entries), byId(listed.entries))
  for (const secret of ['feeKeys', '"access"', '"hash"', 'signingKey', code])
    assert.ok(!JSON.stringify(everything).includes(secret), secret)
  // Only the exempt players on a mixed roster may leave their receipt out.
  const mixed = {
    ...cricket,
    players: cricket.players.map((p, i) => ({
      ...p,
      id: 'MX' + i,
      extra: { ...p.extra, ...(i === 1 ? {} : { branch: 'Pharmacy' }) },
    })),
    reserves: cricket.reserves.map((p, i) => ({
      ...p,
      id: 'MR' + i,
      extra: { ...p.extra, class: '23' },
    })),
  }
  const none = Array(15).fill(null)
  const refused = await call('register', { draft: mixed, revision: 1, proofs: none }, '', 400)
  assert.match((await refused.json()).error, /^Student 2 /)
  const own = await sharp({ create: { width: 52, height: 50, channels: 3, background: 'pink' } })
    .png()
    .toBuffer()
  const proofs = [null, await stage(own.toString('base64')), ...none.slice(2)]
  const team = await (await call('register', { draft: mixed, revision: 1, proofs })).json()
  assert.ok(confirmed(team))
  assert.deepEqual(
    team.fees.map((f: { id: string; name: string }) => [f.id, f.name]),
    [['MX1', 'Student 2']],
  )
  assert.equal((await manifest(team.id))[0].id, 'MX1')
  for (const action of ['catalog', 'photos']) {
    const body = await (await call(action)).text()
    for (const secret of [password, code, key.access, next, 'student@example.com', 'signingKey'])
      assert.ok(!body.includes(secret))
  }
})
