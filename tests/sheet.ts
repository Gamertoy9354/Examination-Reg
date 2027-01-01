// The 2026 carnival sheet as registrations, used to check the admin statistics against known totals.
import { defaults } from '../src/defaults.js'
import { participants, type Entry, type Person } from '../src/domain.js'

// Sport, boys’ entries, girls’ entries, total participants
export const sheet = [
  ['Cricket', 33, 8, 615],
  ['Volleyball', 29, 4, 396],
  ['Kabaddi', 19, 3, 264],
  ['Tug of War', 20, 11, 310],
  ['Kho-Kho', 0, 6, 72],
  ['Badminton', 327, 173, 500],
  ['Carrom', 283, 93, 376],
  ['Chess', 182, 35, 217],
  ['Table Tennis', 106, 24, 130],
  ['100 Meter Race', 173, 71, 244],
  ['400 Meter Relay Race', 33, 13, 184],
  ['Shot Put', 84, 41, 125],
  ['Discus Throw', 50, 11, 61],
] as const
export const sheetTotals = { Outdoor: 1657, Indoor: 1223, Athletics: 614 }

export function sheetEntries(now = Date.now()): Entry[] {
  const branches = ['Mechanical Engineering', 'Civil Engineering', 'Pharmacy', 'IMBA/MBA']
  const all: Entry[] = []
  for (const [name, boys, girls] of sheet) {
    const sport = defaults.sports.find((s) => s.name === name)!
    for (const [division, count] of [
      ['Boys', boys],
      ['Girls', girls],
    ] as const) {
      let next = 0
      const person = (): Person => {
        const n = next++
        return {
          name: division + ' Student ' + n,
          id: (division === 'Boys' ? 'B' : 'G') + String(n).padStart(4, '0'),
          extra: { branch: branches[n % 4], class: String(23 + (n % 3)), section: 'A', shirt: 'M' },
        }
      }
      for (let i = 0; i < count; i++) {
        const time = now - (all.length + 1) * 600000
        all.push({
          id: time + '-' + String(all.length).padStart(12, '0'),
          access: 'sheet',
          version: 0,
          created: new Date(time).toISOString(),
          sportId: sport.id,
          sport: sport.name,
          category: sport.category,
          notes: '',
          team: sport.teamName ? division + ' team ' + (i + 1) : '',
          division,
          answers: { phone: '0000000000', email: 'student@example.org' },
          labels: Object.fromEntries(sport.fields.map((f) => [f.id, f.label])),
          players: Array.from({ length: sport.min }, person),
          reserves: Array.from({ length: sport.rmin }, person),
        })
      }
    }
  }
  return all
}
export const places = (entries: Entry[]) => entries.reduce((n, e) => n + participants(e).length, 0)
