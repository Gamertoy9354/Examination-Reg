import { useMemo, useState } from 'react'
import { ChevronRight, Eye, Search, X } from 'lucide-react'
import { Export, Select } from '../common'
import { confirmed, leader, participants, when, type Config, type Entry } from '../domain'
import { StatusTag } from './Detail'
import { Insights } from './Insights'
import type { Viewing } from './Receipts'
import {
  active,
  categories,
  contact,
  found,
  noFilters,
  scoped,
  solo,
  sorted,
  studentFound,
  students as group,
  title,
  type Fee,
  type Filters,
} from './data'

export function useFiltered(entries: Entry[], filters: Filters) {
  const scope = useMemo(() => scoped(entries, filters), [entries, filters])
  const selection = useMemo(
    () => scope.filter((e) => !filters.sport || e.sportId === filters.sport),
    [scope, filters.sport],
  )
  const visible = useMemo(
    () =>
      sorted(
        selection.filter((e) => found(e, filters.search)),
        filters.sort,
      ),
    [selection, filters.search, filters.sort],
  )
  return { scope, selection, visible }
}

export function Registrations({
  config,
  entries,
  fees,
  filters,
  set,
  filtered: { scope, selection, visible },
  open,
  view,
}: {
  config: Config
  entries: Entry[]
  fees: Map<string, Fee>
  filters: Filters
  set: (f: Filters) => void
  filtered: ReturnType<typeof useFiltered>
  open: (e: Entry) => void
  view: (v: Viewing) => void
}) {
  const [mode, choose] = useState<'entries' | 'students'>('entries')
  const [limit, more] = useState(50)
  const change = (f: Partial<Filters>) => {
    set({ ...filters, ...f })
    more(50)
  }
  const groups = useMemo(() => categories(config, entries), [config, entries])
  const departments = useMemo(
    () =>
      [...new Set(entries.flatMap((e) => participants(e).map((p) => p.extra.branch)))]
        .filter(Boolean)
        .sort(),
    [entries],
  )
  // Cancelled entries stay in the list but do not count towards totals, sizes or reports.
  const live = useMemo(() => selection.filter((e) => e.deleted || active(e)), [selection])
  const people = useMemo(() => group(live, config, fees), [live, config, fees])
  const list = useMemo(
    () => people.filter((s) => studentFound(s, filters.search)),
    [people, filters.search],
  )
  // Reports cover whole rosters for a sport and category. Department and search only narrow the list.
  const ready = useMemo(
    () =>
      entries.filter(
        (e) =>
          confirmed(e) &&
          (!filters.sport || e.sportId === filters.sport) &&
          (!filters.category || e.division === filters.category),
      ),
    [entries, filters.sport, filters.category],
  )
  const total = mode === 'entries' ? visible.length : list.length
  const removed = entries.filter((e) => e.deleted).length
  const chips = [
    filters.search && { label: '“' + filters.search + '”', clear: { search: '' } },
    filters.sport && {
      label: config.sports.find((s) => s.id === filters.sport)?.name || 'Sport',
      clear: { sport: '' },
    },
    filters.category && { label: filters.category, clear: { category: '' } },
    filters.missing && { label: 'Missing receipts', clear: { missing: false } },
    filters.department && { label: filters.department, clear: { department: '' } },
  ].filter((v) => !!v)
  return (
    <>
      <section className="adm-filters" aria-label="Filters">
        <div className="adm-search">
          <Search size={19} />
          <input
            type="search"
            aria-label="Search registrations"
            placeholder="Name, enrollment, team, phone, email or reference"
            value={filters.search}
            onChange={(e) => change({ search: e.target.value })}
          />
        </div>
        <Select
          label="Sport"
          value={filters.sport}
          set={(sport) => change({ sport })}
          options={{
            '': 'All sports',
            ...Object.fromEntries(config.sports.map((s) => [s.id, s.name])),
          }}
        />
        <Select
          label="Category"
          value={filters.category}
          set={(category) => change({ category })}
          options={{ '': 'All categories', ...Object.fromEntries(groups.map((v) => [v, v])) }}
        />
        <Select
          label="Department"
          value={filters.department}
          set={(department) => change({ department })}
          options={{
            '': 'All departments',
            ...Object.fromEntries(departments.map((v) => [v, v])),
          }}
        />
        <Select
          label="Sort entries"
          value={filters.sort}
          set={(sort) => change({ sort })}
          options={{
            newest: 'Newest first',
            oldest: 'Oldest first',
            name: 'Team or name',
            sport: 'Sport',
          }}
        />
      </section>
      <div className="adm-layout">
        <div className="adm-main">
          <section className="adm-card">
            <div className="adm-list-head">
              <div className="adm-switch" role="group" aria-label="Show">
                <button
                  aria-pressed={mode === 'entries' && !filters.deleted}
                  onClick={() => {
                    choose('entries')
                    change({ deleted: false })
                  }}
                >
                  Entries
                </button>
                <button
                  aria-pressed={mode === 'students' && !filters.deleted}
                  onClick={() => {
                    choose('students')
                    change({ deleted: false })
                  }}
                >
                  Students
                </button>
                <button
                  aria-pressed={filters.deleted}
                  onClick={() => {
                    choose('entries')
                    change({ deleted: true })
                  }}
                >
                  Deleted ({removed})
                </button>
              </div>
              <strong role="status">
                {total}{' '}
                {mode === 'entries'
                  ? total === 1
                    ? 'entry'
                    : 'entries'
                  : total === 1
                    ? 'student'
                    : 'students'}
              </strong>
            </div>
            {!!chips.length && (
              <div className="adm-chips">
                {chips.map((chip) => (
                  <button
                    key={chip.label}
                    aria-label={'Remove filter ' + chip.label}
                    onClick={() => change(chip.clear)}
                  >
                    {chip.label} <X size={14} />
                  </button>
                ))}
                <button
                  className="adm-clear"
                  onClick={() =>
                    change({ ...noFilters, sort: filters.sort, deleted: filters.deleted })
                  }
                >
                  Clear all
                </button>
              </div>
            )}
            {!total ? (
              <p className="adm-empty">
                {chips.length
                  ? 'Nothing matches these filters. Remove one to see more.'
                  : filters.deleted
                    ? 'No deleted registrations.'
                    : 'Registrations appear here as soon as students submit them.'}
              </p>
            ) : mode === 'entries' ? (
              <div className="adm-scroll">
                <table className="adm-table adm-entries">
                  <thead>
                    <tr>
                      <th>Team or participant</th>
                      <th>Sport</th>
                      <th>Roster</th>
                      <th>Contact</th>
                      <th>Submitted (IST)</th>
                      <th>Status</th>
                      <th>
                        <span className="sr">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.slice(0, limit).map((e) => {
                      const { phone, email } = contact(e)
                      return (
                        <tr key={e.id} onClick={() => open(e)}>
                          <td data-label="Name">
                            <button className="adm-open">{title(e)}</button>
                            <small>{solo(e) ? leader(e).id : 'Captain ' + leader(e).name}</small>
                          </td>
                          <td data-label="Sport">
                            {e.sport}
                            <small>{e.division}</small>
                          </td>
                          <td data-label="Roster">
                            {solo(e) ? 'Individual' : participants(e).length + ' students'}
                            {!!e.reserves.length && <small>{e.reserves.length} in reserve</small>}
                          </td>
                          <td data-label="Contact">
                            <span className="adm-phone">{phone || 'No phone'}</span>
                            <small>{email}</small>
                          </td>
                          <td data-label="Submitted">{when(e.created)}</td>
                          <td data-label="Status">
                            <StatusTag e={e} />
                          </td>
                          <td className="adm-chevron">
                            <ChevronRight size={18} aria-hidden />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="adm-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Department</th>
                      <th>T-shirt</th>
                      <th>Phone</th>
                      <th>Registered in</th>
                      <th>Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(0, limit).map((s) => (
                      <tr key={s.key}>
                        <td data-label="Student">
                          <strong>{s.name}</strong>
                          <small>{s.id}</small>
                        </td>
                        <td data-label="Department">
                          {s.department || 'Not given'}
                          <small>{s.classroom}</small>
                        </td>
                        <td data-label="T-shirt">{s.shirt || 'Not given'}</td>
                        <td data-label="Phone">
                          <span className="adm-phone">{s.phone || 'Not given'}</span>
                        </td>
                        <td data-label="Registered in">
                          <span className="adm-links">
                            {s.entries.map(({ entry, role }) => (
                              <button
                                key={entry.id}
                                title={title(entry) + ', ' + role}
                                onClick={() => open(entry)}
                              >
                                {entry.sport}
                              </button>
                            ))}
                          </span>
                        </td>
                        <td data-label="Receipt">
                          {s.fee ? (
                            <button
                              className="secondary"
                              aria-label={'View receipt for ' + s.name}
                              onClick={() => view({ list: [s.fee!], index: 0 })}
                            >
                              <Eye size={16} /> View
                            </button>
                          ) : (
                            <span className="adm-status">Missing</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {total > limit && (
              <button className="secondary adm-more" onClick={() => more(limit + 100)}>
                Show more, {total - limit} left
              </button>
            )}
          </section>
          {!filters.deleted && (
            <section className="adm-card adm-export">
              <div>
                <h3>Download reports</h3>
                <p className="adm-note">
                  Reports include {ready.length} confirmed entries for the selected sport and
                  category. Search and department only filter the list.
                </p>
              </div>
              <div className="adm-drawer-actions">
                <Export
                  config={config}
                  entries={ready}
                  sportId={filters.sport}
                  category={filters.category}
                />
              </div>
            </section>
          )}
        </div>
        <Insights
          config={config}
          groups={groups}
          scope={scope.filter((e) => e.deleted || active(e))}
          selection={live}
          people={people}
          sport={filters.sport}
          pick={(sport) => change({ sport })}
        />
      </div>
    </>
  )
}
