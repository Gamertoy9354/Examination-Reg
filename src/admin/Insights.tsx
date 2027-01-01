import { useMemo } from 'react'
import type { Config, Entry } from '../domain'
import { daily, shirtCounts, today, type Student } from './data'

// Fixed by position in the event's category list, so filtering never changes a category's color.
export const swatch = (i: number) => 'var(--cat-' + (i > 2 ? 'rest' : i) + ')'
export const plural = (n: number, one: string, many = one + 's') =>
  n.toLocaleString('en-IN') + ' ' + (n === 1 ? one : many)

export function Days({ entries, note }: { entries: Entry[]; note: string }) {
  const now = today()
  const days = useMemo(() => daily(entries), [entries, now])
  const peak = Math.max(1, ...days.map((d) => d.n))
  const first = days.findIndex((d) => d.n === peak)
  const recent = days.reduce((n, d) => n + d.n, 0)
  return (
    <section className="adm-card">
      <h3>Last 14 days</h3>
      <p className="adm-note">
        {plural(recent, 'entry', 'entries')} {note}
      </p>
      <div className="adm-days" role="list">
        {days.map((d, i) => (
          <div
            key={d.key}
            role="listitem"
            tabIndex={0}
            aria-label={d.label + ', ' + plural(d.n, 'entry', 'entries')}
            data-tip={d.label + ', ' + plural(d.n, 'entry', 'entries')}
            data-edge={i < 4 ? 'left' : i > 9 ? 'right' : undefined}
          >
            {recent > 0 && i === first && <b>{d.n}</b>}
            <i style={{ height: (d.n / peak) * 74 + 'px' }} />
          </div>
        ))}
      </div>
      <div className="adm-axis">
        <span>{days[0].label}</span>
        <span>Today</span>
      </div>
    </section>
  )
}

export function Insights({
  config,
  groups,
  scope,
  selection,
  people,
  sport,
  pick,
}: {
  config: Config
  groups: string[]
  // Entries under every filter except sport, so the other sports stay comparable.
  scope: Entry[]
  selection: Entry[]
  people: Student[]
  sport: string
  pick: (sportId: string) => void
}) {
  const rows = useMemo(
    () =>
      config.sports
        .map((s) => {
          const list = scope.filter((e) => e.sportId === s.id)
          return {
            s,
            total: list.length,
            parts: groups
              .map((g, i) => ({ g, i, n: list.filter((e) => e.division === g).length }))
              .filter((p) => p.n),
          }
        })
        .filter(({ s, total }) => total || !s.hidden)
        .sort((a, b) => b.total - a.total),
    [scope, config, groups],
  )
  const most = Math.max(1, ...rows.map((r) => r.total))
  const shown = groups
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => scope.some((e) => e.division === g))
  const sizes = useMemo(() => shirtCounts(people), [people])
  const largest = Math.max(1, ...sizes.map((s) => s.n))
  return (
    <aside className="adm-rail" aria-label="Summary of the filtered registrations">
      <section className="adm-card">
        <h3>Entries by sport</h3>
        <p className="adm-note">Choose a sport to filter the list.</p>
        {shown.length > 1 && (
          <ul className="adm-legend">
            {shown.map(({ g, i }) => (
              <li key={g}>
                <i style={{ background: swatch(i) }} />
                {g}
              </li>
            ))}
          </ul>
        )}
        <div className="adm-bars">
          {rows.map(({ s, total, parts }) => (
            <button
              key={s.id}
              aria-pressed={sport === s.id}
              aria-label={
                s.name + ', ' + (parts.map((p) => p.n + ' ' + p.g).join(', ') || 'no entries')
              }
              data-tip={parts.map((p) => p.g + ' ' + p.n).join(', ') || 'No entries yet'}
              onClick={() => pick(sport === s.id ? '' : s.id)}
            >
              <span>{s.name}</span>
              <span className="adm-track">
                {parts.map((p) => (
                  <i
                    key={p.g}
                    style={{ width: (p.n / most) * 100 + '%', background: swatch(p.i) }}
                  />
                ))}
              </span>
              <b>{total}</b>
            </button>
          ))}
        </div>
      </section>
      <Days entries={selection} note="submitted in this selection." />
      <section className="adm-card">
        <h3>T-shirt sizes</h3>
        <p className="adm-note">
          {plural(people.length, 'student')} in this selection, each counted once.
        </p>
        <dl className="adm-sizes">
          {sizes.map(({ size, n }) => (
            <div key={size}>
              <dt>{size}</dt>
              <dd>
                <span className="adm-track">
                  <i style={{ width: (n / largest) * 100 + '%', background: 'var(--cat-0)' }} />
                </span>
                <b>{n}</b>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </aside>
  )
}
