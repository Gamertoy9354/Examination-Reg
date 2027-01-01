import { z } from 'zod'
// Control characters cannot be stored, and direction overrides can make text read as something else.
export const visible = (v: string) => v.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ')
const typed = (max: number, min = 0) =>
  z.string().max(1000).transform(visible).pipe(z.string().trim().min(min).max(max))
const label = z.string().trim().min(1).max(60)
const key = z
  .string()
  .regex(/^[a-zA-Z0-9-]{1,60}$/)
  .refine((v) => !(v in Object.prototype))
const count = z.number().int().min(0).max(60)
const field = z.object({
  id: key,
  label,
  kind: z.enum(['text', 'number', 'choice', 'email', 'tel']),
  required: z.boolean(),
  scope: z.enum(['member', 'entry']),
  options: z.string().max(1000),
})
export const operators = {
  min: 'At least',
  max: 'At most',
  exact: 'Exactly',
  same: 'All the same',
  unique: 'All different',
  gte: 'Minimum value',
  lte: 'Maximum value',
  only: 'Must equal',
}
const rule = z.object({
  field: key,
  op: z.enum(['min', 'max', 'exact', 'same', 'unique', 'gte', 'lte', 'only']),
  value: z.string().trim().max(120),
  n: z.number().int().min(0).max(120),
  group: z.enum(['everyone', 'starters', 'reserves', 'leader']),
  division: z.string().max(60),
  condition: z.object({ field: key, value: z.string().trim().min(1).max(120) }).optional(),
})
const sport = z.object({
  id: key,
  name: label,
  category: label,
  art: z.number().int().min(0).max(15),
  teamSheet: z.enum(['standard', 'outdoor', 'cricket']),
  open: z.boolean(),
  hidden: z.boolean(),
  min: count.min(1),
  max: count.min(1),
  rmin: count,
  rmax: count,
  divisions: z.string().trim().min(1).max(300),
  separate: z.boolean(),
  teamName: z.boolean(),
  unique: z.boolean(),
  limit: z.number().int().min(0).max(100000),
  notes: z.string().trim().max(1000),
  fields: z.array(field).max(24),
  rules: z.array(rule).max(50),
})
export const configSchema = z.object({
  college: label,
  event: label,
  title: label,
  dates: z.string().trim().max(80),
  deadline: z.string().refine((v) => !v || Number.isFinite(Date.parse(v + '+05:30'))),
  open: z.boolean(),
  maxSports: z.number().int().min(0).max(200),
  instructions: z.string().max(1500),
  committee: z.array(z.object({ name: label, role: z.string().trim().min(1).max(100) })).max(50),
  sports: z.array(sport).max(200),
})
export type Config = z.infer<typeof configSchema>
export type Sport = z.infer<typeof sport>
export type Field = z.infer<typeof field>
export type Rule = z.infer<typeof rule>
export type Values = Record<string, string>
export type Person = { name: string; id: string; extra: Values }
export type Draft = {
  sportId: string
  division: string
  team: string
  answers: Values
  leader?: Person
  players: Person[]
  reserves: Person[]
}
export type Entry = Draft & {
  version?: number
  // The change number of the last write, so an open dashboard can ask for newer ones only.
  seq?: number
  deleted?: boolean
  access?: string
  feeKeys?: string[]
  fees?: StudentFee[]
  cancelled?: boolean
  id: string
  created: string
  sport: string
  category: string
  labels: Values
  notes: string
}
export type StudentFee = {
  id: string
  name: string
  code: string
  status: 'received' | 'pending' | 'approved' | 'rejected'
  reason?: string
}
export type Payment = StudentFee & {
  file: string
  hash: string
  reference?: string
  submitted: string
  reviewed?: string
  size: number
  mime: string
}
export type ReceiptRecord = Omit<Payment, 'code'>
export type Photo = { id: string; sportId: string; caption: string; size: number }
export const participants = (e: Draft) => [
  ...(e.leader ? [e.leader] : []),
  ...e.players,
  ...e.reserves,
]
export const enrollment = (id: string) => id.toUpperCase().replace(/[-/]/g, '')
// Pharmacy students and classes of 23 or older do not pay the event fee, so they need no receipt.
export const lastExemptClass = 23
export function exempt(p: Person) {
  const year = /^(?:20)?(\d\d)$/.exec((p.extra.class || '').trim())?.[1]
  return (
    /\bpharmacy\b/i.test(p.extra.branch || '') || (year !== undefined && +year <= lastExemptClass)
  )
}
export const feeOf = (e: Entry, p: Person) =>
  e.fees?.find((f) => enrollment(f.id) === enrollment(p.id))
export const confirmed = (e: Entry) =>
  !e.deleted && !e.cancelled && participants(e).every((p) => exempt(p) || feeOf(e, p))
export const registrationStatus = (e: Entry) =>
  e.deleted ? 'Deleted' : e.cancelled ? 'Cancelled' : confirmed(e) ? 'Confirmed' : 'Receipt missing'
export type Catalog = {
  config: Config
  revision: number
  counts: Record<string, number>
  changes?: number
}
export const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
export const individual = (s: Sport) => s.max === 1 && !s.rmax && !s.separate
export const leader = (d: Draft) => d.leader || d.players[0]
export const roster = (d: Draft) => [...d.players, ...d.reserves]
export const usesTeamSheet = (s: Sport) => s.teamSheet === 'outdoor' || s.teamSheet === 'cricket'
export const customShirt = (f: Field) =>
  f.id === 'shirt' && f.kind === 'choice' && split(f.options).includes('Other')
export const shirtText = (value: string) => value.replace(/^Other:\s*/i, '').trim()
export const when = (date: string) =>
  new Date(date).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })
export function closed(c: Config, s?: Sport, total = 0) {
  if (!c.open || s?.hidden || s?.open === false) return 'Registration closed'
  if (c.deadline && Date.now() > Date.parse(c.deadline + '+05:30')) return 'Deadline passed'
  if (s?.limit && total >= s.limit) return 'Event full'
  return ''
}
const range = (a: number, b: number) => (a === b ? String(a) : a + '–' + b)
export function size(s: Sport) {
  return individual(s)
    ? 'Individual'
    : range(s.min, s.max) +
        ' player' +
        (s.max === 1 ? '' : 's') +
        (s.rmax ? ' + ' + range(s.rmin, s.rmax) + ' reserve' + (s.rmax === 1 ? '' : 's') : '')
}
export function describe(s: Sport, r: Rule) {
  const name = s.fields.find((f) => f.id === r.field)?.label || 'Field'
  const text = ['min', 'max', 'exact'].includes(r.op)
    ? operators[r.op] + ' ' + r.n + ' with ' + name + ' = ' + r.value
    : name + ' • ' + operators[r.op] + (r.op === 'unique' || r.op === 'same' ? '' : ' ' + r.value)
  const ifText = r.condition
    ? 'If ' +
      s.fields.find((f) => f.id === r.condition?.field)?.label +
      ' = ' +
      r.condition.value +
      ', '
    : ''
  return (r.division ? r.division + ' / ' : '') + ifText + r.group + ' — ' + text
}
function unique(items: string[]) {
  return new Set(items.map((i) => i.toLowerCase())).size === items.length
}
export function configProblem(c: Config) {
  if (!unique(c.sports.map((s) => s.id)) || !unique(c.sports.map((s) => s.name)))
    return 'Use distinct sport names and IDs.'
  for (const s of c.sports) {
    if (s.min > s.max || s.rmin > s.rmax) return 'Minimum counts cannot exceed the maximum.'
    const divisions = split(s.divisions)
    if (!divisions.length || !unique(divisions) || divisions.some((x) => x.length > 60))
      return 'Enter distinct categories, separated by commas.'
    if (!unique(s.fields.map((f) => f.id)) || !unique(s.fields.map((f) => f.label)))
      return 'Give each question a unique label.'
    for (const f of s.fields)
      if (
        f.kind === 'choice' &&
        (!split(f.options).length ||
          !unique(split(f.options)) ||
          split(f.options).some((v) => v.length > 120))
      )
        return 'Enter distinct choices for ' + f.label
    for (const r of s.rules) {
      const f = s.fields.find((f) => f.id === r.field && f.scope === 'member')
      if (r.condition) {
        const trigger = s.fields.find((f) => f.id === r.condition?.field && f.scope === 'entry')
        if (
          !trigger ||
          (trigger.kind === 'choice' && !split(trigger.options).includes(r.condition.value))
        )
          return 'Check the entry question and answer used in your rule.'
      }
      if (!f || (r.division && !divisions.includes(r.division)))
        return 'Select an existing member field and category for each rule.'
      if (!['same', 'unique'].includes(r.op)) {
        if (!r.value) return 'Enter a comparison value for ' + f.label
        if (['gte', 'lte'].includes(r.op)) {
          if (!Number.isFinite(Number(r.value))) return 'Enter a numeric comparison value.'
        } else if (f.kind === 'choice' && !split(f.options).includes(r.value))
          return 'Use an existing choice for ' + f.label
      }
      if (r.group === 'reserves' && !s.rmax) return 'Enable reserves or remove the reserve rule.'
    }
  }
}
export function checkRules(s: Sport, d: Draft) {
  for (const r of s.rules) {
    if (r.division && r.division !== d.division) continue
    if (
      r.condition &&
      d.answers[r.condition.field]?.trim().toLowerCase() !== r.condition.value.toLowerCase()
    )
      continue
    const people = {
      everyone: roster(d),
      starters: d.players,
      reserves: d.reserves,
      leader: [leader(d)],
    }[r.group]
    const vals = people.map((p) => (p.extra[r.field] || '').trim().toLowerCase())
    const n = vals.filter(
      (v) =>
        v === r.value.toLowerCase() ||
        (r.field === 'shirt' && r.value === 'Other' && v.startsWith('other:')),
    ).length
    const ok = {
      min: n >= r.n,
      max: n <= r.n,
      exact: n === r.n,
      only: n === vals.length,
      same: new Set(vals).size <= 1 && !vals.includes(''),
      unique: unique(vals) && !vals.includes(''),
      gte: vals.every((v) => v && +v >= +r.value),
      lte: vals.every((v) => v && +v <= +r.value),
    }
    if (!ok[r.op]) return 'Rule not met for ' + describe(s, r)
  }
}
const answers = z.record(key, typed(120))
const person = z.object({
  name: typed(90, 1),
  id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/-]{1,40}$/)
    .transform((v) => v.toUpperCase()),
  extra: answers,
})
export const draftSchema = z.object({
  sportId: key,
  team: typed(90),
  division: label,
  leader: person.optional(),
  players: z.array(person).min(1).max(60),
  reserves: z.array(person).max(60),
  answers,
})
function fieldError(fields: Field[], a: Values) {
  if (Object.keys(a).some((k) => !fields.find((f) => f.id === k)))
    return 'Form changed. Reload this page.'
  for (const f of fields) {
    const v = a[f.id]
    if (!v) {
      if (f.required) return 'Enter ' + f.label
      continue
    }
    if (customShirt(f) && (v === 'Other' || v.startsWith('Other:'))) {
      const size = shirtText(v)
      if (
        !/[\p{L}\p{N}]/u.test(size) ||
        /^other\b/i.test(size) ||
        size.length > 30 ||
        /[\r\n\t]/.test(size)
      )
        return 'Enter your custom T-shirt size, for example 3XL.'
      continue
    }
    if (
      (f.kind === 'choice' && !split(f.options).includes(v)) ||
      (f.kind === 'email' &&
        !/^[^\s@?&%<>"(),:;\\[\]]+@[\p{L}\p{N}.-]+\.[\p{L}\p{N}-]+$/u.test(v)) ||
      (f.kind === 'number' && !Number.isFinite(+v)) ||
      (f.kind === 'tel' && (!/^\+?[0-9 ()-]{7,22}$/.test(v) || v.replace(/\D/g, '').length < 7))
    )
      return 'Check ' + f.label + '.'
  }
}
export function problem(s: Sport, d: Draft) {
  if (d.sportId !== s.id || !split(s.divisions).includes(d.division))
    return 'Choose a valid category.'
  if (s.teamName && !d.team) return 'Enter a team name.'
  if (
    s.separate !== !!d.leader ||
    d.players.length < s.min ||
    d.players.length > s.max ||
    d.reserves.length < s.rmin ||
    d.reserves.length > s.rmax
  )
    return 'Roster must match ' + size(s) + '.'
  const people = d.leader ? [d.leader, ...roster(d)] : roster(d)
  if (people.some((p) => !enrollment(p.id)) || !unique(people.map((p) => enrollment(p.id))))
    return 'Each student must have a different enrollment number.'
  const error = fieldError(
    s.fields.filter((f) => f.scope === 'entry'),
    d.answers,
  )
  if (error) return error
  for (const p of people) {
    const e = fieldError(
      s.fields.filter((f) => f.scope === 'member'),
      p.extra,
    )
    if (e) return p.name + ' — ' + e
  }
  return checkRules(s, d)
}
