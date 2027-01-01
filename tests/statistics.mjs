// The statistics page must match the 2026 sheet and follow new registrations without a refresh.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'sports-stats-'))
process.env.SW_LOCAL_DIR = dir
// Never inherit production Supabase credentials when running the test suite.
process.env.SUPABASE_DB_URL = process.env.POSTGRES_URL = process.env.DATABASE_URL = ''
process.env.ADMIN_PASSWORD = 'testing-only-admin'
const app = await createServer({
  cacheDir: join(dir, 'vite'),
  server: { host: '127.0.0.1', port: 5310 },
})
const { sheet, sheetEntries, sheetTotals } = await app.ssrLoadModule('/tests/sheet.ts')
const { fresh, emptyOffice } = await app.ssrLoadModule('/server/store.ts')
const entries = sheetEntries()
const counts = {}
for (const e of entries) counts[e.sportId] = (counts[e.sportId] || 0) + 1
writeFileSync(
  join(dir, 'registrations.json'),
  JSON.stringify({ state: { ...fresh(), counts }, entries, office: emptyOffice(), files: {} }),
)
await app.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', (e) => errors.push(e))
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const url = app.resolvedUrls.local[0]
const api = url + 'api/sports'
let pages = 0
page.on('request', (r) => {
  if (r.url() === api && r.postDataJSON().action === 'page') pages++
})
const visitor = await browser.newContext()
const post = async (action, data) => {
  const res = await visitor.request.post(api, { data: { action, ...data } })
  assert.equal(res.status(), 200, await res.text())
  return res.json()
}
const table = page.locator('.adm-stats.sports')
const numbers = async (name) =>
  (
    await table
      .locator('tr:not(.section)')
      .filter({ has: page.getByRole('rowheader', { name }) })
      .locator('td:not(.adm-split)')
      .allInnerTexts()
  ).map((v) => Number(v.replace(/,/g, '').replace('–', '0')))
// Columns: boys, girls and total entries, then boys, girls and total participants, then today.
const until = (name, at, n) =>
  page.waitForFunction(
    ([name, at, n]) => {
      const row = [...document.querySelectorAll('.adm-stats.sports tr:not(.section)')].find((r) =>
        r.querySelector('th')?.innerText.startsWith(name),
      )
      return row?.querySelectorAll('td')[at].innerText.replace(/,/g, '') === String(n)
    },
    [name, at, n],
  )
try {
  await page.goto(url + '#admin', { timeout: 30000 })
  if (Date.now() < Date.parse('2027-01-04T16:00:00+05:30'))
    await page
      .getByRole('button', { name: 'Got it' })
      .click({ timeout: 3000 })
      .catch(() => {})
  await page.getByLabel('Admin password').fill(process.env.ADMIN_PASSWORD)
  await click('Sign in')
  await table.waitFor({ timeout: 30000 })
  for (const [name, boys, girls, people] of sheet) {
    const row = await numbers(new RegExp('^' + name))
    assert.deepEqual([...row.slice(0, 3), row[5]], [boys, girls, boys + girls, people], name)
  }
  for (const [name, people] of Object.entries(sheetTotals))
    assert.equal((await numbers(name + ' total'))[5], people)
  assert.equal((await numbers('All sports'))[5], 3494)
  await page.screenshot({ path: join(dir, 'desktop.png'), fullPage: true })

  // A student registers elsewhere. The open page follows without reloading the other entries.
  const loaded = pages
  const before = await numbers('All sports')
  const draft = (id) => ({
    sportId: 'sport-5',
    team: '',
    division: 'Girls',
    answers: { phone: '0000000000', email: 'student@example.org' },
    players: [
      {
        name: 'Live Student',
        id,
        extra: { branch: 'Pharmacy', class: '26', section: 'A', shirt: 'M' },
      },
    ],
    reserves: [],
  })
  await post('register', { draft: draft('LIVE1'), revision: 1, proofs: [null] })
  await until('Chess', 1, 36)
  await until('All sports', 5, 3495)
  const after = await numbers('All sports')
  assert.deepEqual(
    after.map((n, i) => n - before[i]),
    [0, 1, 1, 0, 1, 1, 1],
  )
  assert.ok((await page.locator('.adm-changed').count()) > 0)
  await page.screenshot({ path: join(dir, 'live.png') })
  await page.locator('.adm-feed').getByRole('button', { name: 'Live Student' }).click()
  page.once('dialog', (d) => d.accept())
  await click('Delete registration')
  await page.getByText('Registration moved to Deleted.').waitFor()
  await until('All sports', 5, 3494)

  // A second organizer deletes and restores an entry. This page follows both.
  const other = (await browser.newContext()).request
  const admin = async (action, data = {}) => {
    const res = await other.post(api, { data: { action, ...data } })
    assert.equal(res.status(), 200, await res.text())
    return res.json()
  }
  await admin('login', { password: process.env.ADMIN_PASSWORD })
  const team = entries.find((e) => e.sport === 'Cricket')
  const again = pages
  await admin('deleteEntry', { id: team.id, version: 0 })
  await until('Cricket', 5, 600)
  await admin('restoreEntry', { id: team.id, version: 1 })
  await until('Cricket', 5, 615)
  assert.equal(pages, again)
  assert.ok(loaded < again)

  // Losing the connection keeps the figures and recovers by itself.
  await page.route(api, (r) => r.abort())
  await page.getByText(/Connection lost/).waitFor()
  assert.equal((await numbers('All sports'))[5], 3494)
  await page.unroute(api)
  await page.getByText(/^Live\./).waitFor()

  // Counts lead to the registrations behind them.
  await table.getByRole('button', { name: /^Badminton, Girls, 173/ }).click()
  await page.locator('.adm-list-head [role=status]').getByText('173 entries').waitFor()
  await click('Statistics')
  await page.setViewportSize({ width: 390, height: 844 })
  await table.waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.screenshot({ path: join(dir, 'phone.png') })
  await table.screenshot({ path: join(dir, 'phone-table.png') })

  // A rule change made elsewhere must still be caught when this organizer saves an open form.
  await page.setViewportSize({ width: 1500, height: 1000 })
  await click('Event settings')
  const { config, revision } = await admin('admin')
  await admin('save', { config, revision })
  await page.waitForTimeout(6000)
  await click('Save changes')
  await page
    .getByText(/Someone changed the rules/)
    .first()
    .waitFor()
  assert.equal(errors.length, 0)
  console.log('PASS: statistics match the sheet and update live. Screens in ' + dir)
} catch (e) {
  console.error(e, (await page.locator('body').innerText()).slice(0, 900))
  await page.screenshot({ path: join(dir, 'failure.png') })
  console.error(dir)
  process.exitCode = 1
} finally {
  await browser.close()
  await app.close()
  process.exit(process.exitCode || 0)
}
