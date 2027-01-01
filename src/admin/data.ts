import {
  confirmed,
  enrollment,
  exempt,
  leader,
  participants,
  shirtText,
  split,
  usesTeamSheet,
  type Config,
  type Entry,
  type Payment,
  type Person,
  type Photo,
} from '../domain'

export type Fee = Omit<Payment, 'code' | 'hash'>
export type Office = { fees: Fee[]; photos: Photo[]; accounts: string[] }
export type Filters = {
  search: string
  sport: string
  category: string
  department: string
  sort: string
  deleted: boolean
  missing: boolean
}
export const noFilters: Filters = {
  search: '',
  sport: '',
  category: '',
  department: '',
  sort: 'newest',
  deleted: false,
  missing: false,
}
export type Student = {
  key: string
  id: string
  name: string
  department: string
  year: string
  classroom: string
  shirt: string
  phone: string
  entries: { entry: Entry; role: string }[]
  fee?: Fee
  exempt: boolean
}

export const title = (e: Entry) => e.team || leader(e).name
export const solo = (e: Entry) => e.players.length === 1 && !e.leader && !e.reserves.length
export const shirt = (p: Person) => shirtText(p.extra.shirt || '').toUpperCase()

export function role(e: Entry, index: number, teamList: boolean) {
  if (index === 0) return solo(e) ? 'Participant' : 'Captain'
  const player = index + (e.leader ? 0 : 1)
  if (player > e.players.length) return 'Reserve ' + (player - e.players.length)
  return teamList && index === 1 ? 'Vice-captain' : 'Player ' + player
}
export function teamList(c: Config, e: Entry) {
  const sport = c.sports.find((s) => s.id === e.sportId)
  return !!sport && usesTeamSheet(sport)
}
// Organizers can rename or add questions, so fall back to the label saved with the entry.
function answer(e: Entry, id: string, label: RegExp) {
  for (const values of [e.answers, leader(e).extra]) {
    if (values[id]) return values[id]
    const key = Object.keys(values).find((k) => values[k] && label.test(e.labels[k] || ''))
    if (key) return values[key]
  }
  return ''
}
export const contact = (e: Entry) => ({
  phone: answer(e, 'phone', /phone|mobile/i),
  email: answer(e, 'email', /e-?mail/i),
})
export const feeMap = (fees: Fee[]) => new Map(fees.map((f) => [enrollment(f.id), f]))

const words = (e: Entry) =>
  [
    e.id,
    e.team,
    e.sport,
    e.division,
    ...Object.values(e.answers),
    ...participants(e).flatMap((p) => [
      p.name,
      p.id,
      enrollment(p.id),
      ...Object.values(p.extra).map(shirtText),
    ]),
  ]
    .join(' ')
    .toLowerCase()
const index = new WeakMap<Entry, string>()
function matches(text: string, search: string) {
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word))
}
export function found(e: Entry, search: string) {
  let text = index.get(e)
  if (text === undefined) index.set(e, (text = words(e)))
  return matches(text, search)
}
export const studentFound = (s: Student, search: string) =>
  matches(
    [
      s.name,
      s.id,
      s.key,
      s.department,
      s.classroom,
      s.shirt,
      s.phone,
      ...s.entries.flatMap(({ entry }) => [entry.sport, entry.team, entry.division, entry.id]),
    ]
      .join(' ')
      .toLowerCase(),
    search,
  )

// Apply everything except the search and sport, which the sport chart needs to ignore.
export const scoped = (entries: Entry[], f: Filters) =>
  entries.filter(
    (e) =>
      !!e.deleted === f.deleted &&
      (!f.missing || needsReceipt(e)) &&
      (!f.category || e.division === f.category) &&
      (!f.department || participants(e).some((p) => p.extra.branch === f.department)),
  )
const order: Record<string, (a: Entry, b: Entry) => number> = {
  newest: (a, b) => b.created.localeCompare(a.created),
  oldest: (a, b) => a.created.localeCompare(b.created),
  name: (a, b) => title(a).localeCompare(title(b), undefined, { numeric: true }),
  sport: (a, b) => a.sport.localeCompare(b.sport) || a.division.localeCompare(b.division),
}
export const sorted = (entries: Entry[], by: string) => [...entries].sort(order[by] || order.newest)

export function students(entries: Entry[], c: Config, fees: Map<string, Fee>): Student[] {
  const all = new Map<string, Student>()
  for (const entry of [...entries].sort(order.newest)) {
    const list = teamList(c, entry)
    for (const [i, p] of participants(entry).entries()) {
      const key = enrollment(p.id)
      let s = all.get(key)
      if (!s) {
        s = {
          key,
          id: p.id,
          name: p.name,
          department: '',
          year: '',
          classroom: '',
          shirt: '',
          phone: '',
          entries: [],
          fee: fees.get(key),
          exempt: true,
        }
        all.set(key, s)
      }
      // The newest answer wins and older entries fill in whatever it left out.
      s.department ||= p.extra.branch || ''
      s.year ||= p.extra.class || ''
      s.classroom ||= [p.extra.class, p.extra.section].filter(Boolean).join(' ')
      s.shirt ||= shirt(p)
      // One entry that needs a receipt is enough to ask for it.
      s.exempt &&= exempt(p)
      s.phone ||= p.extra.phone || (i === 0 ? contact(entry).phone : '')
      s.entries.push({ entry, role: role(entry, i, list) })
    }
  }
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
}
export function shirtCounts(list: Student[]) {
  const sizes = ['S', 'M', 'L', 'XL', 'XXL']
  const counts = new Map<string, number>()
  for (const s of list) counts.set(s.shirt || '', (counts.get(s.shirt || '') || 0) + 1)
  const rank = (v: string) => (v === '' ? 99 : sizes.includes(v) ? sizes.indexOf(v) : 50)
  return [...counts]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }))
    .map(([size, n]) => ({ size: size || 'Not given', n }))
}
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
export const today = () => day.format(new Date())
export const dayOf = (e: Entry) => day.format(new Date(e.created))
export function daily(entries: Entry[], days = 14) {
  const counts = new Map<string, number>()
  for (const e of entries) counts.set(dayOf(e), (counts.get(dayOf(e)) || 0) + 1)
  const end = Date.parse(today() + 'T00:00:00Z')
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(end - (days - 1 - i) * 86400000)
    const key = date.toISOString().slice(0, 10)
    return {
      key,
      n: counts.get(key) || 0,
      label: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    }
  })
}
export const categories = (c: Config, entries: Entry[]) => [
  ...new Set([...c.sports.flatMap((s) => split(s.divisions)), ...entries.map((e) => e.division)]),
]
// Count only entries that hold a place in the event.
export const active = (e: Entry) => !e.deleted && !e.cancelled
export const needsReceipt = (e: Entry) => active(e) && !confirmed(e)
