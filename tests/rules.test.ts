import { test } from 'node:test'
import assert from 'node:assert/strict'
import { academicFields, defaults, departments, makeSport } from '../src/defaults.js'
import { fresh, updateCarnivalBrand, upgradeForms } from '../server/store.js'
import { displayedEntry } from '../server/handler.js'
import {
  closed,
  configProblem,
  configSchema,
  problem,
  type Sport,
  type Draft,
  type Rule,
  usesTeamSheet,
} from '../src/domain.js'
test('upgrade the original event labels once while retaining organizer settings', () => {
  const state = structuredClone(fresh())
  state.config.event = 'Kaushalya'
  state.config.title = 'Sports Week 2026'
  state.config.dates = 'February'
  state.counts['sport-1'] = 3
  assert.equal(updateCarnivalBrand(state), true)
  assert.equal(state.config.event, 'RNGPIT Sports Carnival 2k27')
  assert.equal(state.config.title, 'RNGPIT Sports Carnival 2027')
  assert.equal(state.config.dates, 'February')
  assert.equal(state.counts['sport-1'], 3)
  assert.equal(updateCarnivalBrand(state), false)
  assert.equal(state.revision, 2)
  state.config.title = 'College finals'
  state.config.event = 'Kaushalya'
  updateCarnivalBrand(state)
  assert.equal(state.config.title, 'College finals')
})
test('academic dropdowns upgrade saved sports once and are included in new sports', () => {
  const state = structuredClone(fresh())
  delete state.formVersion
  for (const s of state.config.sports) {
    Reflect.deleteProperty(s, 'teamSheet')
    s.fields = structuredClone(defaults.sports[5].fields.slice(0, 3))
    s.fields[2].kind = 'text'
    s.fields[2].options = ''
  }
  state.counts['sport-4'] = 7
  assert.equal(upgradeForms(state), true)
  assert.equal(state.revision, 2)
  assert.equal(state.counts['sport-4'], 7)
  assert.equal(departments.length, 16)
  assert.equal(configProblem(configSchema.parse(state.config)), undefined)
  for (const s of [...state.config.sports, makeSport('new')]) {
    assert.deepEqual(
      s.fields.filter((f) => ['branch', 'class', 'section'].includes(f.id)),
      academicFields(),
    )
  }
  state.config.sports[0].fields[2].options = 'Edited by admin'
  assert.equal(upgradeForms(state), false)
  assert.equal(state.config.sports[0].fields[2].options, 'Edited by admin')
})
const demo = (s: Sport): Draft => {
  const person = (_: unknown, i: number) => ({
    name: 'Test ' + i,
    id: 'EX' + i,
    extra: {
      branch: 'Information Technology',
      class: i === 2 ? '26' : '24',
      section: 'A',
      shirt: 'L',
      ...(usesTeamSheet(s) ? { phone: '0000000000' } : {}),
      ...(s.teamSheet === 'cricket' ? { cricheroes: 'Test ' + i } : {}),
    },
  })
  return {
    team: 'The team',
    division: 'Girls',
    sportId: s.id,
    players: Array.from({ length: s.min }, person),
    reserves: Array.from({ length: s.rmin }, (_, i) => person(null, s.min + i)),
    answers: { email: 'captain@example.org', ...(usesTeamSheet(s) ? {} : { phone: '0000000000' }) },
  }
}
test('existing forms lose Year once and retain custom fields, rules and committee edits', () => {
  const state = structuredClone(fresh())
  state.formVersion = 1
  Reflect.deleteProperty(state.config, 'committee')
  const s = state.config.sports[5]
  s.fields[2].options = 'Custom department'
  s.fields.push({ ...s.fields[3], id: 'year', label: 'Year', options: '1st, 2nd' })
  const rule: Rule = { field: 'year', op: 'same', group: 'everyone', n: 0, value: '', division: '' }
  s.rules = [rule, { ...rule, field: 'class' }]
  assert.equal(upgradeForms(state), true)
  assert.equal(
    s.fields[2].options,
    'Custom department, Production Technology, Industrial Chemistry, Wealth Management',
  )
  assert.deepEqual(
    s.fields.map((f) => f.id),
    ['phone', 'email', 'branch', 'class', 'section', 'shirt'],
  )
  assert.deepEqual(
    s.rules.map((r) => r.field),
    ['class'],
  )
  assert.equal(state.config.committee.length, 6)
  assert.equal(configProblem(configSchema.parse(state.config)), undefined)
  state.config.committee = []
  assert.equal(upgradeForms(state), false)
  assert.deepEqual(state.config.committee, [])
  assert.equal(state.revision, 2)
})
test('version 2 migration enables the correct team forms and preserves department customizations', () => {
  const state = structuredClone(fresh())
  state.formVersion = 2
  for (const s of state.config.sports) {
    Reflect.deleteProperty(s, 'teamSheet')
    s.fields = structuredClone(defaults.sports[5].fields)
    s.fields[2].options = 'Custom course, Production Technology'
  }
  assert.equal(upgradeForms(state), true)
  for (const [i, s] of state.config.sports.entries()) {
    assert.equal(s.teamSheet, i === 0 ? 'cricket' : i < 5 ? 'outdoor' : 'standard')
    assert.equal(
      s.fields.find((f) => f.id === 'branch')?.options,
      'Custom course, Production Technology, Industrial Chemistry, Wealth Management',
    )
    assert.equal(s.fields.find((f) => f.id === 'phone')?.scope, i < 5 ? 'member' : 'entry')
    assert.equal(
      s.fields.some((f) => f.id === 'cricheroes'),
      i === 0,
    )
  }
  assert.equal(upgradeForms(state), false)
  assert.equal(state.revision, 2)
  assert.equal(configProblem(configSchema.parse(state.config)), undefined)
})
test('all sports require a size for every participant, including reserves and non-playing captains', () => {
  const state = structuredClone(fresh())
  state.formVersion = 4
  for (const sport of state.config.sports)
    sport.fields = sport.fields.filter((f) => f.id !== 'shirt')
  assert.ok(upgradeForms(state))
  assert.equal(upgradeForms(state), false)
  for (const s of [...state.config.sports, makeSport('new')]) {
    const fields = s.fields.filter((f) => f.id === 'shirt')
    assert.equal(fields.length, 1)
    assert.equal(fields[0].options, 'S, M, L, XL, XXL, Other')
    const d = demo(s)
    const person = d.reserves.at(-1) ?? d.players.at(-1)!
    delete person.extra.shirt
    assert.match(problem(s, d)!, /T-shirt size/)
    for (const size of ['Other', 'Other:', 'Other:    ', 'Other:Other', 'Other:---']) {
      person.extra.shirt = size
      assert.match(problem(s, d)!, /custom T-shirt/)
    }
    for (const size of ['S', 'M', 'L', 'XL', 'XXL', 'Other:3XL', 'Other:XS']) {
      person.extra.shirt = size
      assert.equal(problem(s, d), undefined)
    }
    d.leader = { ...structuredClone(d.players[0]), id: 'LEAD' }
    delete d.leader.extra.shirt
    assert.match(problem({ ...s, separate: true }, d)!, /T-shirt size/)
  }
})
test('outdoor players need mobile numbers and the CricHeroes ID is optional', () => {
  for (const s of defaults.sports.slice(0, 5)) {
    const d = demo(s)
    const last = d.reserves.at(-1) ?? d.players.at(-1)!
    last.extra.phone = 'bad'
    assert.match(problem(s, d)!, /Mobile number/)
    last.extra.phone = '0000000000'
    delete last.extra.cricheroes
    assert.equal(problem(s, d), undefined)
  }
})
test('old registrations omit Year from views and exports without changing the saved entry', () => {
  const sport = defaults.sports[0]
  const d = demo(sport)
  d.leader = { name: 'Captain', id: 'LEAD', extra: { year: '1st', class: '25' } }
  d.players[0].extra.year = '2nd'
  d.reserves[0].extra.year = '3rd'
  const entry = {
    ...d,
    labels: { year: 'Year', class: 'Class' },
    id: 'old',
    sport: sport.name,
    category: sport.category,
    created: '',
    notes: '',
  }
  const shown = displayedEntry(entry)
  assert.doesNotMatch(JSON.stringify(shown), /"year"/)
  assert.equal(shown.leader?.extra.class, '25')
  assert.equal(entry.players[0].extra.year, '2nd')
})
test('notice, including reserves, girls-only Kho-Kho and four runners', () => {
  assert.equal(configProblem(configSchema.parse(defaults)), undefined)
  assert.deepEqual(
    defaults.sports.map((s) => [s.min, s.rmin]),
    [
      [11, 4],
      [6, 6],
      [7, 5],
      [10, 0],
      [9, 3],
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
      [4, 0],
      [1, 0],
      [1, 0],
    ],
  )
  for (const sport of defaults.sports) assert.equal(problem(sport, demo(sport)), undefined)
  const kho = defaults.sports[4]
  assert.match(problem(kho, { ...demo(kho), division: 'Boys' })!, /category/)
  const cricket = defaults.sports[0]
  const d = demo(cricket)
  d.reserves.pop()
  assert.match(problem(cricket, d)!, /Roster/)
  assert.equal(problem({ ...cricket, rmin: 0 }, d), undefined)
  d.reserves[0].id = d.players[0].id
  assert.match(problem({ ...cricket, rmin: 0 }, d)!, /different enrollment/)
})
test('new eligibility conditions can be combined by category and roster group', () => {
  const s = defaults.sports[0],
    d = demo(s)
  const rule: Rule = {
    field: 'class',
    group: 'starters',
    op: 'min',
    n: 2,
    value: '26',
    division: 'Girls',
  }
  const rules: Rule[] = [rule, { ...rule, field: 'branch', op: 'same', group: 'everyone' }]
  const sport = { ...s, rules }
  assert.match(problem(sport, d)!, /At least/)
  const conditional = {
    ...sport,
    rules: [{ ...rule, condition: { field: 'format', value: 'Junior' } }],
    fields: [
      ...s.fields,
      {
        id: 'format',
        scope: 'entry' as const,
        label: 'Format',
        kind: 'choice' as const,
        options: 'Junior, Senior',
        required: true,
      },
    ],
  }
  assert.match(
    problem(conditional, { ...d, answers: { ...d.answers, format: 'Junior' } })!,
    /At least/,
  )
  assert.equal(
    problem(conditional, { ...d, answers: { ...d.answers, format: 'Senior' } }),
    undefined,
  )
  assert.equal(problem(sport, { ...d, division: 'Boys' }), undefined)
  d.players[4].extra.class = '26'
  assert.equal(problem(sport, d), undefined)
  d.reserves[0].extra.branch = 'Civil Engineering'
  assert.match(problem(sport, d)!, /All the same/)
  assert.ok(configProblem({ ...defaults, sports: [{ ...sport, fields: [] }] }))
})
test('deadline uses IST, with capacity, closure and hiding enforced', () => {
  const s = defaults.sports[0]
  assert.match(closed({ ...defaults, deadline: '2001-01-01T12:30' }), /Deadline/)
  assert.equal(closed({ ...defaults, deadline: '2099-01-01T12:30' }), '')
  assert.equal(closed(defaults, { ...s, limit: 2 }, 2), 'Event full')
  assert.ok(closed(defaults, { ...s, hidden: true }))
  assert.ok(closed({ ...defaults, open: false }))
})
