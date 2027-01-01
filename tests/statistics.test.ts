import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/defaults.js'
import { breakdown, statistics, sum } from '../src/admin/stats.js'
import { categories, students } from '../src/admin/data.js'
import { places, sheet, sheetEntries, sheetTotals } from './sheet.js'

test('statistics reproduce the 2026 carnival sheet', () => {
  const entries = sheetEntries()
  const groups = categories(defaults, entries)
  assert.deepEqual(groups, ['Boys', 'Girls'])
  const { sections, total } = statistics(entries, defaults, groups)
  const lines = sections.flatMap((s) => s.lines)
  assert.equal(lines.length, sheet.length)
  for (const [name, boys, girls, people] of sheet) {
    const line = lines.find((l) => l.name === name)!
    assert.deepEqual(line.entries, [boys, girls], name)
    assert.equal(sum(line.people), people, name)
  }
  assert.deepEqual(
    Object.fromEntries(sections.map((s) => [s.name, sum(s.total.people)])),
    sheetTotals,
  )
  assert.equal(sum(total.people), 3494)
  assert.equal(sum(total.people), places(entries))
  assert.equal(sum(total.entries), entries.length)
  assert.equal(sum(sections.map((s) => s.total.today)), total.today)
  assert.deepEqual(lines.find((l) => l.name === 'Kho-Kho')!.offered, [false, true])
  // The same people play several sports: 495 boys fill cricket and 173 girls fill badminton.
  assert.equal(total.students, 495 + 173)
  const people = students(entries, defaults, new Map())
  assert.equal(people.length, total.students)
  for (const by of ['department', 'year'] as const) {
    const rows = breakdown(people, (s) => s[by], groups)
    assert.equal(sum(rows.map((r) => r.students)), people.length)
    assert.equal(sum(rows.map((r) => r.places)), 3494)
    for (const r of rows) assert.equal(sum(r.groups), r.students)
  }
})

test('statistics keep hidden sports with entries, new categories and odd enrollment formats', () => {
  const config = structuredClone(defaults)
  const [chess, other] = sheetEntries().filter((e) => e.sport === 'Chess')
  config.sports.find((s) => s.name === 'Chess')!.hidden = true
  config.sports.find((s) => s.name === 'Carrom')!.hidden = true
  other.division = 'Mixed'
  other.players[0].id = 'b-0000'
  const entries = [chess, other]
  const groups = categories(config, entries)
  assert.deepEqual(groups, ['Boys', 'Girls', 'Mixed'])
  const { sections, total } = statistics(entries, config, groups)
  const lines = sections.flatMap((s) => s.lines)
  assert.deepEqual(lines.find((l) => l.name === 'Chess')!.entries, [1, 0, 1])
  assert.ok(!lines.some((l) => l.name === 'Carrom'))
  assert.equal(total.students, 1)
  assert.equal(sum(total.people), 2)
  const rows = breakdown(students(entries, config, new Map()), (s) => s.department, groups)
  assert.deepEqual(rows[0].groups, [1, 0, 1])
  assert.equal(rows[0].students, 1)
})
