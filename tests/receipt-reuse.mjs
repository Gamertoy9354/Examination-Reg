// Students with a saved receipt are never asked for it again. Exempt students are never asked at all.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'
const dir = mkdtempSync(join(tmpdir(), 'sports-reuse-'))
process.env.SW_LOCAL_DIR = dir
// Never inherit production Supabase credentials when running the test suite.
process.env.SUPABASE_DB_URL = process.env.POSTGRES_URL = process.env.DATABASE_URL = ''
process.env.ADMIN_PASSWORD = 'testing-only-admin'
const app = await createServer({
  cacheDir: join(dir, 'vite'),
  server: { host: '127.0.0.1', port: 5290 },
})
await app.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 920 } })
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', (e) => errors.push(e))
const label = (s) => page.getByLabel(s, { exact: false })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const files = () => page.locator('input[type=file]')
const saved = page.getByText('ERP fee receipt already saved')
const home = () => page.getByText('All sports', { exact: true }).first().click()
async function person(name, id, department = 'Mechanical Engineering', year = '25') {
  await label('Full name').fill(name)
  await label('Enrollment number').fill(id)
  await label('Department').selectOption(department)
  await label('Class').selectOption(year)
  await label('Division').selectOption('A')
  await label('T-shirt size').selectOption('M')
}
async function solo(sport, name, id, ...academic) {
  await page.locator('.sport').filter({ hasText: sport }).click()
  await label('Category').selectOption('Boys')
  await label('Phone number').fill('0000000000')
  await label('Email address').fill('student@example.org')
  await person(name, id, ...academic)
  await click('Review entry')
}
async function submit() {
  await page.getByRole('checkbox').check()
  await click('Submit registration')
  await page.getByText('Registration confirmed', { exact: true }).waitFor()
}
try {
  await page.goto(app.resolvedUrls.local[0], { timeout: 30000 })
  if (Date.now() < Date.parse('2027-01-04T16:00:00+05:30')) await click('Got it')
  await solo('Badminton', 'Test Student', '250000000001')
  await files().setInputFiles({
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: await sharp({ create: { width: 80, height: 80, channels: 3, background: 'teal' } })
      .png()
      .toBuffer(),
  })
  await submit()
  await home()
  // The second sport accepts the same enrollment, typed differently, without a file.
  await solo('Chess', 'test  student', '2500-0000-0001')
  await saved.waitFor()
  assert.equal(await files().count(), 0)
  await page.screenshot({ path: join(dir, 'solo.png') })
  await submit()
  await home()
  // In a team only the students without a saved receipt are asked for one.
  await page.locator('.sport').filter({ hasText: '400 Meter Relay' }).click()
  await label('Category').selectOption('Boys')
  await label('Team name').fill('Mech 24 A')
  await label('Captain phone').fill('0000000000')
  await label('Captain email').fill('student@example.org')
  await person('Test Student', '250000000001')
  await saved.waitFor()
  await click('Continue to roster')
  await page.getByText('Paste roster from a spreadsheet').waitFor()
  assert.equal(await files().count(), 3)
  await label('Enrollment number').first().fill('250000000099')
  await page.waitForTimeout(800)
  assert.equal(await files().count(), 3)
  // If the lookup is unavailable the upload stays offered.
  await home()
  await page.route('**/api/sports', (route) =>
    route.request().postDataJSON()?.action === 'savedReceipts' ? route.abort() : route.continue(),
  )
  await solo('Carrom', 'Test Student', '250000000001')
  await page.waitForTimeout(800)
  assert.equal(await files().count(), 1)
  await files().setInputFiles({
    name: 'retake.png',
    mimeType: 'image/png',
    buffer: await sharp({ create: { width: 90, height: 80, channels: 3, background: 'navy' } })
      .png()
      .toBuffer(),
  })
  await submit()
  await page.unroute('**/api/sports')
  // Pharmacy students and class 23 register directly, with no mention of a receipt.
  const notice = page.locator('.fee-notice')
  for (const [id, ...academic] of [
    ['250000000050', 'Pharmacy', '26'],
    ['230000000051', 'Mechanical Engineering', '23'],
  ]) {
    await home()
    await solo('Chess', 'Exempt Student', id, ...academic)
    await page.getByRole('checkbox').waitFor()
    assert.equal(await page.locator('.member-proof').count(), 0)
    assert.equal(await notice.count(), 0)
    await page.screenshot({ path: join(dir, 'exempt-' + academic[1] + '.png'), fullPage: true })
    await submit()
    assert.equal(await page.getByText('Submitted receipts').count(), 0)
    assert.equal(await page.getByText(/payment code/i).count(), 0)
  }
  // Changing the answers hides and restores the receipt for that student only.
  await home()
  await page.locator('.sport').filter({ hasText: '400 Meter Relay' }).click()
  await label('Category').selectOption('Boys')
  await label('Team name').fill('Pharmacy 24 A')
  await label('Captain phone').fill('0000000000')
  await label('Captain email').fill('student@example.org')
  await person('Exempt Captain', '250000000060', 'Pharmacy')
  assert.equal(await files().count(), 0)
  await label('Department').selectOption('Civil Engineering')
  assert.equal(await files().count(), 1)
  await label('Class').selectOption('23')
  assert.equal(await files().count(), 0)
  assert.equal(await notice.count(), 1)
  await click('Continue to roster')
  assert.equal(await files().count(), 3)
  await label('Department').first().selectOption('Pharmacy')
  assert.equal(await files().count(), 2)
  assert.equal(errors.length, 0)
  console.log(
    'PASS: saved receipts are reused across sports and teams, and exempt students skip them. Screens in ' +
      dir,
  )
} catch (e) {
  console.error(e, (await page.locator('body').innerText()).slice(-700))
  process.exitCode = 1
} finally {
  await browser.close()
  await app.close()
  process.exit(process.exitCode || 0)
}
