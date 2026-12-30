import { test } from 'node:test'
import assert from 'node:assert/strict'
import { academicFields, defaults, departments, makeSport } from '../src/defaults.js'
import { fresh, updateCarnivalBrand, upgradeForms } from '../server/store.js'
import {
  closed,
  configProblem,
  configSchema,
  problem,
  type Sport,
  type Draft,
  type Rule,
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
    s.fields = s.fields.slice(0, 4)
    s.fields[2].kind = 'text'
    s.fields[2].options = ''
  }
  state.counts['sport-4'] = 7
  assert.equal(upgradeForms(state), true)
  assert.equal(state.revision, 2)
  assert.equal(state.counts['sport-4'], 7)
  assert.equal(departments.length, 14)
  assert.equal(configProblem(configSchema.parse(state.config)), undefined)
  for (const s of [...state.config.sports, makeSport('new')]) {
    assert.deepEqual(
      s.fields.filter((f) => f.scope === 'member'),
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
      year: i === 2 ? '1st' : '3rd',
      class: '24',
      section: 'A',
    },
  })
  return {
    team: 'The team',
    division: 'Girls',
    sportId: s.id,
    players: Array.from({ length: s.min }, person),
    reserves: Array.from({ length: s.rmin }, (_, i) => person(null, s.min + i)),
    answers: { email: 'captain@example.org', phone: '0000000000' },
  }
}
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
    field: 'year',
    group: 'starters',
    op: 'min',
    n: 2,
    value: '1st',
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
  d.players[4].extra.year = '1st'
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
