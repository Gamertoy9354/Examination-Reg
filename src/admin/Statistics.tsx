import { useMemo, useRef } from 'react'
import { lastExemptClass, participants, when, type Config, type Entry } from '../domain'
import { categories, solo, sorted, title, type Filters, type Student } from './data'
import { Days, plural, swatch } from './Insights'
import { breakdown, statistics, sum, type Line, type Share } from './stats'

// Briefly marks a figure that changed while the page was open.
function Count({ n, quiet }: { n: number; quiet?: boolean }) {
  const first = useRef(n)
  return (
    <span
      key={n}
      className={n !== first.current ? 'adm-changed' : quiet && !n ? 'adm-zero' : undefined}
    >
      {n.toLocaleString('en-IN')}
    </span>
  )
}
function Split({ values, most, groups }: { values: number[]; most: number; groups: string[] }) {
  return (
    <span className="adm-track" aria-hidden="true">
      {values.map(
        (n, i) =>
          !!n && (
            <i
              key={groups[i]}
              style={{ width: (n / most) * 100 + '%', background: swatch(i) }}
              title={groups[i] + ', ' + n}
            />
          ),
      )}
    </span>
  )
}
function Shares({
  heading,
  note,
  first,
  rows,
  groups,
  pick,
}: {
  heading: string
  note: string
  first: string
  rows: Share[]
  groups: string[]
  pick?: (name: string) => void
}) {
  const most = Math.max(1, ...rows.map((r) => sum(r.groups)))
  return (
    <section className="adm-card">
      <h3>{heading}</h3>
      <p className="adm-note">{note}</p>
      <div className="adm-scroll">
        <table className="adm-stats">
          <thead>
            <tr>
              <th scope="col">{first}</th>
              {groups.map((g, i) => (
                <th scope="col" key={g}>
                  <i className="adm-dot" style={{ background: swatch(i) }} />
                  {g}
                </th>
              ))}
              <th scope="col">Students</th>
              <th className="adm-split">
                <span className="sr">Comparison</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">
                  {pick && r.name !== 'Not given' ? (
                    <button onClick={() => pick(r.name)}>{r.name}</button>
                  ) : (
                    r.name
                  )}
                </th>
                {r.groups.map((n, i) => (
                  <td key={groups[i]}>
                    <Count n={n} quiet />
                  </td>
                ))}
                <td className="strong">
                  <Count n={r.students} />
                </td>
                <td className="adm-split">
                  <Split values={r.groups} most={most} groups={groups} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function Statistics({
  config,
  entries,
  students,
  find,
  open,
}: {
  config: Config
  // Active registrations only.
  entries: Entry[]
  students: Map<string, Student>
  find: (f: Partial<Filters>) => void
  open: (e: Entry) => void
}) {
  const groups = useMemo(() => categories(config, entries), [config, entries])
  const { sections, total } = useMemo(
    () => statistics(entries, config, groups),
    [entries, config, groups],
  )
  const people = useMemo(() => [...students.values()], [students])
  const departments = useMemo(
    () =>
      breakdown(people, (s) => s.department, groups).sort(
        (a, b) => b.students - a.students || a.name.localeCompare(b.name),
      ),
    [people, groups],
  )
  const order = (a: Share, b: Share) => a.name.localeCompare(b.name, undefined, { numeric: true })
  const years = useMemo(
    () => breakdown(people, (s) => s.year && 'Class ' + s.year, groups).sort(order),
    [people, groups],
  )
  const load = useMemo(
    () => breakdown(people, (s) => plural(s.entries.length, 'sport'), groups).sort(order),
    [people, groups],
  )
  const recent = useMemo(() => sorted(entries, 'newest').slice(0, 8), [entries])
  const fees = [
    ['Receipt saved', people.filter((s) => s.fee).length],
    ['Not required', people.filter((s) => !s.fee && s.exempt).length],
    ['Missing', people.filter((s) => !s.fee && !s.exempt).length],
  ] as const
  const most = Math.max(1, ...sections.flatMap((s) => s.lines.map((l) => sum(l.people))))
  const both = people.filter((s) => new Set(s.entries.map((e) => e.entry.division)).size > 1).length

  const cells = (l: Line, sport?: string) => (
    <>
      {l.entries.map((n, i) => (
        <td key={groups[i]} className={i ? undefined : 'start'}>
          {!l.offered[i] ? (
            <span className="adm-zero" title={'No ' + groups[i] + ' category in this sport'}>
              –
            </span>
          ) : n ? (
            <button
              aria-label={l.name + ', ' + groups[i] + ', ' + n + '. Show these entries'}
              onClick={() => find({ sport: sport || '', category: groups[i] })}
              disabled={!sport && l !== total}
            >
              <Count n={n} />
            </button>
          ) : (
            <Count n={n} quiet />
          )}
        </td>
      ))}
      <td className="strong">
        <Count n={sum(l.entries)} />
      </td>
      {l.people.map((n, i) => (
        <td key={groups[i]} className={i ? undefined : 'start'}>
          {l.offered[i] ? <Count n={n} quiet /> : <span className="adm-zero">–</span>}
        </td>
      ))}
      <td className="strong">
        <Count n={sum(l.people)} />
      </td>
      <td className="start">{l.today ? <Count n={l.today} /> : <Count n={0} quiet />}</td>
    </>
  )
  return (
    <div className="adm-layout">
      <div className="adm-main">
        <section className="adm-card">
          <h3>Registrations by sport</h3>
          <p className="adm-note">
            An entry is one team or one individual. Participants counts everyone on those rosters,
            so a student in three sports counts three times. Deleted entries are left out. Choose a
            sport or a count to see its registrations.
          </p>
          <div className="adm-scroll">
            <table className="adm-stats sports">
              <thead>
                <tr>
                  <th scope="col" rowSpan={2}>
                    Sport
                  </th>
                  <th scope="colgroup" colSpan={groups.length + 1} className="start">
                    Entries
                  </th>
                  <th scope="colgroup" colSpan={groups.length + 1} className="start">
                    Participants
                  </th>
                  <th scope="col" rowSpan={2} className="start">
                    New today
                  </th>
                  <th rowSpan={2} className="adm-split">
                    <span className="sr">Comparison of participants</span>
                  </th>
                </tr>
                <tr>
                  {['entries', 'people'].map((kind) =>
                    [...groups, 'Total'].map((g, i) => (
                      <th scope="col" key={kind + g} className={i ? undefined : 'start'}>
                        {kind === 'people' && i < groups.length && (
                          <i className="adm-dot" style={{ background: swatch(i) }} />
                        )}
                        {g}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              {sections.map((s) => (
                <tbody key={s.name}>
                  <tr className="section">
                    <th scope="rowgroup" colSpan={groups.length * 2 + 5}>
                      {s.name}
                    </th>
                  </tr>
                  {s.lines.map((l) => (
                    <tr key={l.key}>
                      <th scope="row">
                        <button onClick={() => find({ sport: l.key })}>{l.name}</button>
                        <small>{l.detail}</small>
                      </th>
                      {cells(l, l.key)}
                      <td className="adm-split">
                        <Split values={l.people} most={most} groups={groups} />
                      </td>
                    </tr>
                  ))}
                  <tr className="subtotal">
                    <th scope="row">{s.total.name}</th>
                    {cells(s.total)}
                    <td className="adm-split">{plural(s.total.students, 'different student')}</td>
                  </tr>
                </tbody>
              ))}
              <tfoot>
                <tr>
                  <th scope="row">{total.name}</th>
                  {cells(total)}
                  <td className="adm-split">{plural(total.students, 'different student')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
        <Shares
          heading="Students by department"
          note="Each student counts once, however many sports they play."
          first="Department"
          rows={departments}
          groups={groups}
          pick={(department) => find({ department })}
        />
        <div className="adm-pair">
          <Shares
            heading="Students by class"
            note="Each student counts once."
            first="Class"
            rows={years}
            groups={groups}
          />
          <Shares
            heading="Sports per student"
            note={
              people.length
                ? 'On average ' + (sum(total.people) / people.length).toFixed(1) + ' sports each.'
                : 'Filled in once students register.'
            }
            first="Plays in"
            rows={load}
            groups={groups}
          />
        </div>
      </div>
      <aside className="adm-rail" aria-label="More statistics">
        <section className="adm-card">
          <h3>Latest registrations</h3>
          {recent.length ? (
            <ul className="adm-feed">
              {recent.map((e) => (
                <li key={e.id}>
                  <button onClick={() => open(e)}>{title(e)}</button>
                  <p>
                    {e.sport}, {e.division}
                    {!solo(e) && ', ' + participants(e).length + ' students'}
                  </p>
                  <small>{when(e.created)}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="adm-note">New registrations appear here as students submit them.</p>
          )}
        </section>
        <Days entries={entries} note="submitted across all sports." />
        <section className="adm-card">
          <h3>Fee receipts</h3>
          <p className="adm-note">
            Each student counts once. Pharmacy and class {lastExemptClass} or older are exempt.
          </p>
          <dl className="adm-fees">
            {fees.map(([name, n]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <Count n={n} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
        {both > 0 && (
          <p className="adm-note">
            {plural(both, 'student is', 'students are')} entered in more than one category, such as
            both {groups.slice(0, 2).join(' and ')}. They count in each, so those columns can add up
            to more than the student total.
          </p>
        )}
      </aside>
    </div>
  )
}
