// Uses an isolated local store by default. SW_TEST_DATABASE_URL must point at a disposable empty database.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
process.env.SW_LOCAL_DIR = mkdtempSync(join(tmpdir(), 'sports-test-'))
// Never inherit production Supabase credentials when running the test suite.
process.env.SUPABASE_DB_URL = ''
process.env.POSTGRES_URL = ''
process.env.DATABASE_URL = process.env.SW_TEST_DATABASE_URL || ''
process.env.ADMIN_PASSWORD = 'testing-only-admin'
const app = await createServer({ server: { host: '127.0.0.1' } })
await app.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 920 } })
const errors = []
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
  await page.locator('.sport').first().waitFor()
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
  await page.locator('.sport').filter({ hasText: 'Cricket' }).click()
  await label('Category').selectOption('Boys')
  await label('Team name').fill('Bardoli XI (sample)')
  await label('Mobile number').fill('0000000000')
  await label('CricHeroes Name').fill('Dev_Test')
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
  await page.screenshot({ path: 'tmp/captain.png', fullPage: true })
  await click('Continue to roster')
  assert.equal(await label('Year').count(), 0)
  for (const name of ['Department', 'Class', 'Division', 'Mobile number', 'CricHeroes Name'])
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
          '00000000' + String(i + 2).padStart(2, '0'),
          i === 2 ? 'Kunal Test With A Long Profile Name' : 'test_cricket_' + (i + 2),
        ].join('\t'),
      )
      .join('\n'),
  )
  await click('Fill roster')
  await click('Review entry')
  await page.getByText('Division · NA').first().waitFor()
  await page.getByText('Class · 25').first().waitFor()
  await page.getByRole('checkbox').check()
  await click('Submit registration')
  await page.getByText('Registration confirmed').waitFor()
  await download('Download team PDF', 'sample-cricket-team')
  await download('Detailed receipt PDF', 'sample-cricket-receipt')
  await page.getByText('All sports', { exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.sport').filter({ hasText: 'Chess' }).click()
  assert.equal(await label('CricHeroes Name').count(), 0)
  await label('Category').selectOption('Girls')
  await label('Phone number').fill('0000000000')
  await label('Email address').fill('student@example.org')
  await label('Full name').fill('Nisha Shah')
  await label('Enrollment number').fill('TEST020')
  await label('Department').selectOption('Building and Construction Technology')
  assert.equal(await label('Year').count(), 0)
  await label('Class').selectOption('26')
  await label('Division').selectOption('NA')
  await page.screenshot({ path: 'tmp/form.png', fullPage: true })
  await click('Review entry')
  await page.getByRole('checkbox').check()
  await click('Submit registration')
  await page.getByText('Registration confirmed').waitFor()
  // Fill the other four outdoor lists in the isolated test database.
  const api = new URL('/api/sports', app.resolvedUrls.local[0]).href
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
    const res = await page.request.post(api, { data: { action: 'register', draft, revision } })
    assert.equal(res.status(), 200, await res.text())
  }
  await page.getByRole('link', { name: 'Admin' }).click()
  await label('Admin password').fill(process.env.ADMIN_PASSWORD)
  await click('Sign in')
  await page.getByText(/6 entries/).waitFor()
  await page.setViewportSize({ width: 1280, height: 900 })
  await download('All sports PDF', 'sample-all-sports')
  await download('Team sheets PDF', 'sample-outdoor-teams')
  await label('Sport for list').selectOption({ label: 'Cricket' })
  await download('Sport PDF', 'sample-cricket')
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
  assert.equal(errors.length, 0)
  console.log(
    'PASS: five outdoor rosters, paste, individual, admin, new sport, rule, five PDF downloads.',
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
