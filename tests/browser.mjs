// Uses an isolated local store by default. SW_TEST_DATABASE_URL must point at a disposable empty database.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import ExcelJS from 'exceljs'
process.env.SW_LOCAL_DIR = mkdtempSync(join(tmpdir(), 'sports-test-'))
// Never inherit production Supabase credentials when running the test suite.
process.env.SUPABASE_DB_URL = ''
process.env.POSTGRES_URL = ''
process.env.DATABASE_URL = process.env.SW_TEST_DATABASE_URL || ''
process.env.ADMIN_PASSWORD = 'testing-only-admin'
// SW_BUILT runs the same checks on the production build with its security headers.
const app = process.env.SW_BUILT
  ? await (await import('./built.mjs')).builtServer(5330)
  : await createServer({ server: { host: '127.0.0.1' } })
await app.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 920 } })
const admin = await browser.newContext()
const api = new URL('/api/sports', app.resolvedUrls.local[0]).href
const post = async (action, body = {}) => {
  const r = await admin.request.post(api, { data: { action, ...body } })
  assert.equal(r.status(), 200, await r.text())
  return r.json()
}
let serial = 0
const png = () =>
  sharp({
    create: { width: 80, height: 80, channels: 3, background: { r: ++serial * 4, g: 100, b: 10 } },
  })
    .png()
    .toBuffer()
const attach = async (n) => {
  assert.equal(await page.locator('input[type=file]').count(), n)
  for (let i = 0; i < n; i++)
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'sample-' + i + '.png', mimeType: 'image/png', buffer: await png() })
}
const errors = []
page.on('console', (m) => {
  if (/content security policy/i.test(m.text())) {
    console.error(m.text())
    errors.push(m.text())
  }
})
page.on('pageerror', (e) => {
  errors.push(e)
  console.error(e)
})
page.setDefaultTimeout(8000)
const label = (s) => page.getByLabel(s, { exact: false })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const download = async (name, file) => {
  const pending = page.waitForEvent('download', { timeout: 15000 })
  await click(name)
  await (await pending).saveAs('output/pdf/' + file + '.pdf')
}
mkdirSync('output/pdf', { recursive: true })
mkdirSync('tmp', { recursive: true })
try {
  await page.goto(app.resolvedUrls.local[0])
  if (Date.now() < Date.parse('2027-01-04T16:00:00+05:30')) {
    await page.getByRole('dialog', { name: 'Registration deadline' }).waitFor()
    await click('Got it')
    await page.locator('.deadline-banner').getByText('04/01/2027 · 4:00 PM IST').waitFor()
  }
  await page.locator('.sport').first().waitFor()
  await page.locator('.fee-notice').screenshot({ path: 'tmp/fee.png' })
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.feature-image img').evaluate((img) => img.decode())
  assert.match(await page.title(), /RNGPIT Sports Carnival 2k27/)
  assert.equal(await page.locator('h1').textContent(), 'RNGPIT Sports Carnival 2027')
  assert.equal(await page.locator('.committee li').count(), 6)
  await page.locator('.committee').screenshot({ path: 'tmp/committee.png' })
  await page.screenshot({ path: 'tmp/catalog.png', fullPage: true })
  await click('Previous photo')
  assert.match(await page.locator('.feature-label').innerText(), /21 \/ 21/)
  await click('Next photo')
  await click('All 21 photos')
  assert.equal(await page.locator('.album-grid button').count(), 21)
  await page.locator('.album-grid button').first().click()
  const seen = new Set()
  for (let i = 0; i < 21; i++) {
    const photo = page.locator('dialog figure img')
    await photo.evaluate((img) => img.decode())
    seen.add(await photo.getAttribute('src'))
    await page.keyboard.press('ArrowRight')
  }
  assert.equal(seen.size, 21)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  const feature = page.locator('.feature-image')
  await feature.dispatchEvent('touchstart', {
    touches: [{ identifier: 1, clientX: 285, clientY: 400 }],
  })
  await feature.dispatchEvent('touchend', {
    changedTouches: [{ identifier: 1, clientX: 105, clientY: 402 }],
  })
  assert.match(await page.locator('.feature-label').innerText(), /02 \/ 21/)
  await feature.click()
  await click('Close gallery')
  await page.setViewportSize({ width: 1280, height: 920 })
  await click('Indoor')
  assert.equal(await page.locator('.sport').count(), 4)
  await click('All sports')
  // Check every other team form, including the relay without a printed team sheet.
  const initial = await (await page.request.post(api, { data: { action: 'catalog' } })).json()
  for (const sport of initial.config.sports.filter((s) => s.max > 1 && s.name !== 'Cricket')) {
    await page.locator('.sport').filter({ hasText: sport.name }).click()
    await label('Category').selectOption(sport.divisions.split(',')[0])
    await label('Team name').fill('Mech 24 A')
    await label('Captain email').fill('captain@example.org')
    await page.locator('input[type=tel]').fill('0000000000')
    await label('Full name').fill('Test Captain')
    await label('Enrollment number').fill('TEST001')
    await label('Department').selectOption('Mechanical Engineering')
    await label('Class').selectOption('24')
    await label('Division').selectOption('A')
    await label('T-shirt size').selectOption('S')
    await click('Use payment code')
    await label('Payment code for Test Captain').fill('SAMPLE')
    await click('Continue to roster')
    await page.getByText('Paste roster from a spreadsheet').waitFor()
    assert.equal(
      await page.locator('section.panel .member-proof input[type=file]').count(),
      sport.min + sport.rmin - 1,
    )
    await page.getByText('All sports', { exact: true }).click()
  }
  await page.locator('.sport').filter({ hasText: 'Cricket' }).click()
  await label('Category').selectOption('Boys')
  await label('Team name').fill('Bardoli XI (sample)')
  await label('Mobile number').fill('0000000000')
  assert.equal(await label('CricHeroes ID').getAttribute('required'), null)
  await label('Captain email').fill('captain@example.org')
  await label('Full name').fill('Dev Patel')
  await label('Enrollment number').fill('TEST001')
  const departments = await label('Department').locator('option').allTextContents()
  assert.equal(departments.length, 17)
  assert.deepEqual(departments.slice(-2), ['Industrial Chemistry', 'Wealth Management'])
  await label('Department').selectOption('Computer Science and Engineering')
  assert.equal(await label('Year').count(), 0)
  await label('Class').selectOption('25')
  await label('Division').selectOption('B')
  assert.deepEqual((await label('T-shirt size').locator('option').allTextContents()).slice(1), [
    'S',
    'M',
    'L',
    'XL',
    'XXL',
    'Other',
  ])
  await label('T-shirt size').selectOption('Other')
  await click('Continue to roster')
  await label('Specify your T-shirt size').fill('XS')
  await page.getByRole('combobox', { name: 'T-shirt size' }).selectOption('XL')
  assert.equal(await label('Specify your T-shirt size').count(), 0)
  await click('Continue to roster')
  assert.equal(
    await label('Receipt for Dev Patel').evaluate((el) => el.validity.valueMissing),
    true,
  )
  await click('Use payment code')
  await label('Payment code for Dev Patel').fill('SAMPLE')
  await click('Attach receipt')
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Test receipt TEST001')
  const buffer = Buffer.from(await pdf.save())
  await label('Receipt for Dev Patel').setInputFiles({
    name: 'captain.pdf',
    mimeType: 'application/pdf',
    buffer,
  })
  await label('Enrollment number').fill('TEST009')
  assert.equal(await label('Receipt for Dev Patel').count(), 1)
  await label('Enrollment number').fill('test001')
  await page.getByText('captain.pdf').waitFor()
  await page.screenshot({ path: 'tmp/captain.png', fullPage: true })
  await click('Continue to roster')
  assert.equal(await label('Year').count(), 0)
  for (const name of [
    'Department',
    'Class',
    'Division',
    'T-shirt size',
    'Mobile number',
    'CricHeroes ID',
  ])
    assert.equal(await label(name).count(), 14)
  await page.locator('summary').click()
  const names = [
    'Arjun Desai',
    'Krish Shah',
    'Kunal Patel',
    'Vihaan Rana',
    'Devansh Mehta',
    'Yash Parmar',
    'Aryan Mishra',
    'Om Joshi',
    'Neel Sharma',
    'Raj Shah',
    'Varun Desai',
    'Rahul Patel',
    'Mihir Shah',
    'Naman Joshi',
  ]
  await label('Roster rows').fill('Test\tTEST002\tCivil\t24\tA')
  await click('Fill roster')
  await page
    .getByText(/Row 1.*Department choice/)
    .first()
    .waitFor()
  await label('Roster rows').fill(
    names
      .map((v, i) =>
        [
          v,
          'TEST' + String(i + 2).padStart(3, '0'),
          departments[i + 1],
          '24',
          ['A', 'B', 'C', 'na'][i % 4],
          i === 13 ? '3XL' : ['s', 'M', 'L', 'XL', 'XXL'][i % 5],
          '00000000' + String(i + 2).padStart(2, '0'),
          i === 2 ? '6700090901' : 'test_cricket_' + (i + 2),
        ].join('\t'),
      )
      .join('\n'),
  )
  await click('Fill roster')
  assert.equal(await label('Specify your T-shirt size').inputValue(), '3XL')
  const vice = page.locator('section.panel').filter({ hasText: 'Vice-captain' })
  await vice.screenshot({ path: 'tmp/member-proof.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await vice.screenshot({ path: 'tmp/mobile-proof.png' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1280, height: 920 })
  // The reserve from Pharmacy pays no fee, so the other 13 are the only ones asked for a receipt.
  await attach(13)
  await click('Review entry')
  await page.getByText('Division · NA').first().waitFor()
  await page.getByText('Class · 25').first().waitFor()
  await page.getByText('T-shirt size · 3XL', { exact: true }).waitFor()
  assert.equal(await page.locator('input[type=file]').count(), 0)
  await page.getByText(/14 individual payments/).waitFor()
  assert.equal(await page.locator('.proof-label').count(), 14)
  await click('Back')
  assert.equal(await page.locator('.member-proof').count(), 13)
  assert.equal(await page.locator('input[type=file]').count(), 0)
  await click('Review entry')
  await page.getByRole('checkbox').check()
  await click('Submit registration')
  await page.getByText('Registration confirmed').waitFor({ timeout: 30000 })
  assert.equal(await page.getByText('Received', { exact: true }).count(), 14)
  await post('login', { password: process.env.ADMIN_PASSWORD })
  assert.equal((await post('office')).fees.length, 14)
  await download('Download team PDF', 'sample-cricket-team')
  await download('Detailed receipt PDF', 'sample-cricket-receipt')
  await page.getByText('All sports', { exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.sport').filter({ hasText: 'Chess' }).click()
  assert.equal(await label('CricHeroes ID').count(), 0)
  await label('Category').selectOption('Girls')
  await label('Phone number').fill('0000000000')
  await label('Email address').fill('student@example.org')
  await label('Full name').fill('Nisha Shah')
  await label('Enrollment number').fill('TEST020')
  await label('Department').selectOption('Building and Construction Technology')
  assert.equal(await label('Year').count(), 0)
  await label('Class').selectOption('26')
  await label('Division').selectOption('NA')
  await label('T-shirt size').selectOption('Other')
  await label('Specify your T-shirt size').fill('XS')
  await page.screenshot({ path: 'tmp/form.png', fullPage: true })
  await click('Review entry')
  await attach(1)
  await page.getByRole('checkbox').check()
  await click('Submit registration')
  await page.getByText('Registration confirmed', { exact: true }).waitFor()
  // Fill the other four outdoor lists in the isolated test database.
  const { config, revision } = await (
    await page.request.post(api, { data: { action: 'catalog' } })
  ).json()
  for (const [index, s] of config.sports.slice(1, 5).entries()) {
    assert.equal(s.teamSheet, 'outdoor')
    assert.ok(!s.fields.some((f) => f.id === 'cricheroes'))
    const person = (i) => ({
      name: i === 0 ? 'Riya Shah' : names[i - 1],
      id: 'TEST' + (index + 1) + String(i + 1).padStart(3, '0'),
      extra: {
        branch: departments[15 + (index % 2)],
        class: '25',
        section: 'A',
        shirt: 'M',
        phone: '00000' + (index + 1) + String(i + 1).padStart(4, '0'),
      },
    })
    const draft = {
      team: 'Sample ' + s.name,
      sportId: s.id,
      division: 'Girls',
      answers: { email: 'captain@example.org' },
      players: Array.from({ length: s.min }, (_, i) => person(i)),
      reserves: Array.from({ length: s.rmin }, (_, i) => person(i + s.min)),
    }
    const proofs = []
    for (const p of [...draft.players, ...draft.reserves])
      proofs.push(await post('stage', { data: (await png()).toString('base64') }))
    const res = await page.request.post(api, {
      data: { action: 'register', draft, revision, proofs },
    })
    assert.equal(res.status(), 200, await res.text())
  }
  await page.getByRole('link', { name: 'Admin' }).click()
  await label('Admin password').fill(process.env.ADMIN_PASSWORD)
  await click('Sign in')
  await page.locator('.adm-stats.sports').waitFor()
  await click('Registrations')
  const filters = page.locator('.adm-filters')
  const shown = page.locator('.adm-list-head [role=status]')
  const row = (hasText) => page.locator('.adm-entries tbody tr').filter({ hasText })
  const closeEntry = () => click('Close registration')
  await shown.getByText('6 entries', { exact: true }).waitFor()
  // One search reaches every teammate, and punctuation in an enrollment number does not matter.
  await filters.getByLabel('Search registrations').fill('vihaan test005')
  await shown.getByText('1 entry', { exact: true }).waitFor()
  await row('Bardoli XI').waitFor()
  await click('Clear all')
  await click('Students')
  await shown.getByText('62 students', { exact: true }).waitFor()
  await click('Entries')
  await page.setViewportSize({ width: 1280, height: 900 })
  await click('Payments')
  await label('Search payments').fill('TEST020')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Receipt for Nisha Shah' })
    .locator('img')
    .evaluate((img) => img.decode())
  await click('Close receipt')
  const receipt = page.waitForEvent('download')
  await click('Download receipt')
  assert.match((await receipt).suggestedFilename(), /ERP-TEST020/)
  assert.equal(await page.getByText('Approve payment').count(), 0)
  await click('Registrations')
  await click('Refresh')
  await page.getByText(/Reports include 6 confirmed/).waitFor()
  const cricketRow = row('Bardoli XI')
  await cricketRow.click()
  await page.getByText('14 of 14 receipts saved').waitFor()
  await click('View receipt for Dev Patel')
  await page.locator('.receipt-viewer iframe').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('dialog', { name: 'Receipt for Arjun Desai' }).waitFor()
  await click('Close receipt')
  const corrupt = async (route) => {
    if (route.request().postDataJSON().action !== 'receipt') return route.continue()
    return route.fulfill({ contentType: 'application/pdf', body: 'truncated' })
  }
  await page.route(api, corrupt)
  await click('Team receipts ZIP')
  await page.getByText(/Receipt verification failed for/).waitFor({ timeout: 15000 })
  await page.unroute(api, corrupt)
  const zipDownload = page.waitForEvent('download', { timeout: 30000 })
  await click('Team receipts ZIP')
  const archive = await zipDownload
  assert.match(archive.suggestedFilename(), /Cricket_Boys_Bardoli_XI.*receipts.zip/)
  const zip = await JSZip.loadAsync(readFileSync(await archive.path()), { checkCRC32: true })
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await zip.file('Verification.xlsx').async('nodebuffer'))
  const verification = workbook.worksheets[0]
  assert.equal(verification.rowCount, 19)
  assert.equal(zip.file(/^receipts\//).length, 14)
  assert.equal(verification.getCell('E19').value, 'Not required')
  assert.equal(verification.getCell('J19').value, '')
  const { fees } = await post('office')
  for (let i = 0; i < 14; i++) {
    const row = verification.getRow(i + 5)
    const id = 'TEST' + String(i + 1).padStart(3, '0')
    assert.equal(row.getCell(3).value, id)
    assert.equal(row.getCell(4).value, i === 0 ? 'Dev Patel' : names[i - 1])
    assert.equal(row.getCell(5).value, 'received')
    assert.equal(row.getCell(6).value, '')
    const filename = row.getCell(10).value
    assert.ok(filename.includes(id))
    const data = await zip.file('receipts/' + filename).async('nodebuffer')
    if (i === 0) assert.deepEqual(data, buffer)
    const file = fees.find((f) => f.id === id).file
    const saved = await admin.request.post(api, { data: { action: 'receipt', file } })
    assert.deepEqual(data, await saved.body())
  }
  assert.equal(verification.getCell('B6').value, 'Vice-captain')
  assert.equal(verification.getCell('B19').value, 'Reserve 4')
  await closeEntry()
  await page.screenshot({ path: 'tmp/reports.png' })
  await download('All sports PDF', 'sample-all-sports')
  await download('Team sheets PDF', 'sample-outdoor-teams')
  for (const group of ['', 'Girls', 'Boys']) {
    await filters.getByLabel('Category').selectOption(group)
    const dl = page.waitForEvent('download')
    await click('Excel report')
    const path = 'output/pdf/sample-' + (group || 'combined') + '.xlsx'
    await (await dl).saveAs(path)
    const book = new ExcelJS.Workbook()
    await book.xlsx.readFile(path)
    assert.deepEqual(
      book.worksheets.map((w) => w.name),
      ['Overview', ...(group ? [group] : ['Boys', 'Girls'])],
    )
    if (group) {
      assert.equal(book.getWorksheet(group).rowCount - 3, group === 'Boys' ? 15 : 47)
      const sheet = book.getWorksheet(group)
      const sizeColumn = sheet.getRow(3).values.indexOf('T-shirt size')
      assert.ok(sizeColumn > 0)
      const sizes = sheet.getColumn(sizeColumn).values.slice(4)
      assert.equal(sizes.filter(Boolean).length, group === 'Boys' ? 15 : 47)
      assert.ok(sizes.includes(group === 'Boys' ? '3XL' : 'XS'))
      const fee = sheet.getColumn(sheet.getRow(3).values.indexOf('₹200 fee')).values.slice(4)
      assert.equal(fee.filter((v) => v === 'Not required').length, group === 'Boys' ? 1 : 0)
      await download('All sports PDF', 'sample-' + group)
    }
  }
  await filters.getByLabel('Category').selectOption('')
  await filters.locator('select').first().selectOption({ label: 'Cricket' })
  await download('Sport PDF', 'sample-cricket')
  await cricketRow.click()
  await click('Edit registration')
  assert.equal(await label('Specify your T-shirt size').inputValue(), '3XL')
  await label('Team name').fill('Mech 24 A')
  await label('Full name').nth(1).fill('Arjun Kumar Desai')
  await label('Specify your T-shirt size').fill('4XL')
  assert.equal(await page.locator('input[type=file]').count(), 0)
  await click('Save registration')
  await page.getByText('Registration saved.').waitFor()
  const updated = row('Mech 24 A')
  await updated.click()
  const roster = page.locator('.adm-roster')
  await roster.getByText('4XL', { exact: true }).waitFor()
  await roster.locator('tr').filter({ hasText: 'Arjun Kumar Desai' }).getByText('TEST002').waitFor()
  await page.getByText(/Reports include 1 confirmed/).waitFor()
  page.once('dialog', (dialog) => dialog.accept())
  await click('Delete registration')
  await page.getByText('Registration moved to Deleted.').waitFor()
  assert.equal(await updated.count(), 0)
  await page.getByText(/Reports include 0 confirmed/).waitFor()
  await click('Deleted (1)')
  await updated.click()
  await click('Restore registration')
  await page.getByText('Registration restored.').waitFor()
  await click('Entries')
  await updated.waitFor()
  await page.getByText(/Reports include 1 confirmed/).waitFor()
  await filters.locator('select').first().selectOption({ label: 'Chess' })
  await row('Nisha Shah').click()
  await click('Edit registration')
  await label('Email address').fill('fixed@example.org')
  await click('Save registration')
  await page.getByText('Registration saved.').waitFor()
  await row('Nisha Shah').getByText('fixed@example.org').waitFor()
  await click('Event settings')
  assert.equal(await label('Member name').count(), 6)
  await click('Add member')
  await label('Member name').last().fill('Sample Officer')
  await label('Role').last().fill('Coordinator')
  await click('Save changes')
  await page.getByText(/Changes saved/).waitFor()
  await click('Sports & rules')
  await click('Add sport')
  await label('Sport name').fill('Football')
  await label('Minimum starters').fill('5')
  await label('Maximum starters').fill('6')
  await click('Add rule')
  await label('Member field').selectOption({ label: 'Department' })
  await click('Save changes')
  await page.getByText(/Changes saved/).waitFor()
  await click('Photos')
  await label('Manage album').selectOption({ label: 'Chess' })
  await click('Create photo login')
  await page.locator('.hint code').waitFor()
  const pw = await page.locator('.hint code').innerText()
  await click('Sign out')
  await page.getByText('All sports', { exact: true }).click()
  await page.getByText('Sample Officer').waitFor()
  await page.getByRole('link', { name: 'Guidelines', exact: true }).click()
  await page.getByText('Sample Officer').waitFor()
  await page.getByText('All sports', { exact: true }).click()
  await page.locator('.sport').filter({ hasText: 'Football' }).click()
  await label('Class').waitFor()
  assert.equal(await label('Year').count(), 0)
  await page.getByText(/All the same/).waitFor()
  await page.getByRole('link', { name: 'Photo contributor sign in' }).click()
  await label('Assigned sport').selectOption({ label: 'Chess' })
  await label('Photo password').fill(pw)
  await click('Sign in to upload')
  await label('Choose photos').setInputFiles({
    name: 'photo.jpg',
    mimeType: 'image/jpeg',
    buffer: await sharp('public/highlights/2026/0087.webp').jpeg().toBuffer(),
  })
  await label('Caption').fill('Opening day')
  await click('Publish photos')
  await page.getByText(/Published to the Chess/).waitFor()
  await label('Choose photos').setInputFiles({
    name: 'match.jpg',
    mimeType: 'image/jpeg',
    buffer: await sharp('public/highlights/2026/0254.webp').jpeg().toBuffer(),
  })
  await label('Caption').fill('A tense opening round')
  await click('Publish photos')
  await page.locator('.photo-grid').getByText('A tense opening round').waitFor()
  await click('Sign out')
  await page.getByText('All sports', { exact: true }).click()
  await page.getByText('Opening day').waitFor()
  await page
    .locator('.photo-grid img')
    .first()
    .evaluate((img) => img.decode())
  await page.locator('.live-photos').screenshot({ path: 'tmp/live-photos.png' })
  await page.locator('.sport').filter({ hasText: 'Chess' }).click()
  const album = page.locator('.sport-album')
  const caption = album.locator('.sport-caption')
  await caption.getByText('A tense opening round').waitFor()
  await album.locator('.sport-enlarge img').evaluate((img) => img.decode())
  await album.screenshot({ path: 'tmp/chess-gallery.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'tmp/chess-mobile.png' })
  await label('Full name').fill('Example Student')
  await click('Next photo')
  await caption.getByText('Opening day').waitFor()
  await click('Enlarge photo — Opening day')
  await page.keyboard.press('ArrowLeft')
  await page
    .locator('dialog[open] figcaption')
    .getByText(/A tense opening round/)
    .waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await label('Full name').inputValue(), 'Example Student')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.equal((await post('photos', { sportId: 'sport-0' })).length, 0)
  const chessPhotos = await post('photos', { sportId: 'sport-5' })
  assert.equal(chessPhotos.length, 2)
  for (const { id } of chessPhotos) {
    await post('removePhoto', { id })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    if (id === chessPhotos[0].id) await caption.getByText('Opening day').waitFor()
  }
  await album.waitFor({ state: 'detached' })
  await page.locator('.intro').waitFor()
  assert.equal(await label('Full name').inputValue(), 'Example Student')
  assert.equal(errors.length, 0)
  console.log(
    'PASS: five outdoor rosters, payments, private receipts, category Excel and PDF exports, photo publishing and rules.',
  )
} catch (e) {
  console.error(e, (await page.locator('body').innerText()).slice(-650))
  await page.screenshot({ path: 'tmp/browser-failure.png' })
  process.exitCode = 1
} finally {
  await browser.close()
  await app.close()
  process.exit(process.exitCode || 0)
}
