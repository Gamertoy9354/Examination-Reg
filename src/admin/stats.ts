import { enrollment, participants, size, split, type Config, type Entry } from '../domain'
import { dayOf, today, type Student } from './data'

// Every list of numbers follows the order of the event's categories, such as Boys then Girls.
export type Line = {
  key: string
  name: string
  detail: string
  // False where a sport has no such category, for example boys in Kho-Kho.
  offered: boolean[]
  entries: number[]
  people: number[]
  today: number
  students: number
}
export const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

function line(key: string, name: string, entries: Entry[], groups: string[]): Line {
  const now = today()
  const by = groups.map((g) => entries.filter((e) => e.division === g))
  return {
    key,
    name,
    detail: '',
    offered: groups.map(() => true),
    entries: by.map((list) => list.length),
    people: by.map((list) => sum(list.map((e) => participants(e).length))),
    today: entries.filter((e) => dayOf(e) === now).length,
    students: new Set(entries.flatMap((e) => participants(e).map((p) => enrollment(p.id)))).size,
  }
}
// Pass only the entries that should count. The groups must cover every category they use.
export function statistics(entries: Entry[], config: Config, groups: string[]) {
  const sections = new Map<string, { lines: Line[]; entries: Entry[] }>()
  const add = (category: string, own: Entry[], row: Line) => {
    const section = sections.get(category) || { lines: [], entries: [] }
    section.lines.push(row)
    section.entries.push(...own)
    sections.set(category, section)
  }
  for (const s of config.sports) {
    const own = entries.filter((e) => e.sportId === s.id)
    if (s.hidden && !own.length) continue
    const divisions = split(s.divisions)
    const row = line(s.id, s.name, own, groups)
    row.detail = size(s) + (s.limit ? ', limit ' + s.limit : '')
    row.offered = groups.map((g, i) => divisions.includes(g) || row.entries[i] > 0)
    add(s.category, own, row)
  }
  return {
    sections: [...sections].map(([name, { lines, entries }]) => ({
      name,
      lines,
      total: line(name, name + ' total', entries, groups),
    })),
    total: line('all', 'All sports', entries, groups),
  }
}
export type Share = { name: string; groups: number[]; students: number; places: number }
// Each student counts once. Someone entered in two categories appears in both of them.
export function breakdown(people: Student[], by: (s: Student) => string, groups: string[]) {
  const all = new Map<string, Share>()
  for (const s of people) {
    const name = by(s) || 'Not given'
    const row = all.get(name) || { name, groups: groups.map(() => 0), students: 0, places: 0 }
    row.students++
    row.places += s.entries.length
    groups.forEach((g, i) => {
      if (s.entries.some(({ entry }) => entry.division === g)) row.groups[i]++
    })
    all.set(name, row)
  }
  return [...all.values()]
}
