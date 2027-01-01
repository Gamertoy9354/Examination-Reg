import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Copy, LogOut, Pencil, Plus, RefreshCw, ShieldCheck } from 'lucide-react'
import { Alert, Art, Back, Input, RequestError, request } from '../common'
import { participants, size, type Catalog, type Entry, type Sport } from '../domain'
import { makeSport } from '../defaults'
import { Editor } from '../Editor'
import { ManagePhotos } from '../Photos'
import { Registration } from '../Registration'
import { Detail } from './Detail'
import { Payments, ReceiptViewer, type Viewing } from './Receipts'
import { Registrations, useFiltered } from './Registrations'
import { Statistics } from './Statistics'
import {
  active,
  dayOf,
  feeMap,
  needsReceipt,
  noFilters,
  solo,
  students,
  title,
  today,
  type Fee,
  type Filters,
  type Office,
} from './data'
import './admin.css'

const empty: Office = { fees: [], photos: [], accounts: [] }
const tabs = [
  'Statistics',
  'Registrations',
  'Payments',
  'Photos',
  'Sports & rules',
  'Event settings',
]
const interval = 5000
type Live = { changes: number; more?: boolean; state?: Catalog; entries: Entry[]; fees: Fee[] }
const clock = () =>
  new Date().toLocaleTimeString('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' })

export default function Dashboard() {
  const [state, update] = useState<Catalog>()
  const [office, setOffice] = useState(empty)
  const [entries, set] = useState<Entry[]>([])
  const [pw, password] = useState(''),
    [error, fail] = useState(''),
    [busy, working] = useState(true),
    [message, note] = useState(''),
    [updated, stamp] = useState(''),
    [offline, lose] = useState(false)
  // Checked with every update so that “today” moves on at midnight.
  const [, date] = useState(today)
  const [tab, choose] = useState(tabs[0]),
    [edit, open] = useState<Sport | 'settings'>(),
    [editing, editEntry] = useState<Entry>(),
    [newLink, link] = useState(''),
    [filters, filter] = useState<Filters>(noFilters),
    [detail, show] = useState(''),
    [viewing, view] = useState<Viewing>()
  const latest = useRef(0)
  const seen = useRef(0)

  function signOut(reason = '') {
    latest.current++
    update(undefined)
    set([])
    setOffice(empty)
    filter(noFilters)
    show('')
    view(undefined)
    link('')
    note('')
    lose(false)
    fail(reason)
  }
  // Keep what is on screen when a request fails, unless the session has ended.
  function report(e: unknown) {
    if (e instanceof RequestError && e.status === 401 && state)
      signOut('Your session has ended. Sign in again to continue.')
    else fail((e as Error).message)
  }
  async function refresh(login?: FormEvent) {
    login?.preventDefault()
    const turn = ++latest.current
    fail('')
    working(true)
    try {
      if (login) await request('login', { password: pw })
      password('')
      const [data, files] = await Promise.all([
        request<Catalog>('admin'),
        request<Office>('office'),
      ])
      const all: Entry[] = []
      let before = ''
      do {
        const page: { entries: Entry[]; next: string } = await request('page', { before })
        all.push(...page.entries)
        before = page.next
      } while (before)
      if (turn !== latest.current) return
      update(data)
      setOffice(files)
      set(all)
      stamp(clock())
      // Anything saved while the pages were loading is newer than this and arrives next.
      seen.current = data.changes || 0
      lose(false)
    } catch (e) {
      if (turn !== latest.current) return
      // On arrival an expired session simply shows the sign in form.
      if (login || state || (e as RequestError).status !== 401) report(e)
    } finally {
      if (turn === latest.current) working(false)
    }
  }
  useEffect(() => {
    refresh()
  }, [])
  // Fetch only what changed since the last check and merge it into the lists.
  async function pull(stopped: () => boolean) {
    const turn = latest.current
    const stale = () => stopped() || turn !== latest.current
    try {
      let more: boolean | undefined
      do {
        const next = await request<Live>('live', { since: seen.current })
        if (stale()) return
        if (next.state) {
          const changed = new Map(next.entries.map((e) => [e.id, e]))
          const files = new Set(next.fees.map((f) => f.file))
          update(next.state)
          setOffice((o) => ({
            ...o,
            fees: [...o.fees.filter((f) => !files.has(f.file)), ...next.fees],
          }))
          set((old) => {
            const merged = old.map((e) => changed.get(e.id) || e)
            const known = new Set(old.map((e) => e.id))
            return [...next.entries.filter((e) => !known.has(e.id)), ...merged]
          })
          stamp(clock())
        }
        seen.current = next.changes
        more = next.more
      } while (more)
      date(today())
      lose(false)
    } catch (e) {
      if (stale()) return
      if (e instanceof RequestError && e.status === 401)
        signOut('Your session has ended. Sign in again to continue.')
      else lose(true)
    }
  }
  // Pause while a form is open, so saving it still detects changes made by someone else.
  const idle = !!state && !edit && !editing && !busy
  useEffect(() => {
    if (!idle) return
    let stop = false
    let running = false
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      if (running) return
      clearTimeout(timer)
      running = true
      if (!document.hidden) await pull(() => stop)
      running = false
      if (!stop) timer = setTimeout(check, interval)
    }
    timer = setTimeout(check, interval)
    document.addEventListener('visibilitychange', check)
    return () => {
      stop = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [idle])

  const filtered = useFiltered(entries, filters)
  const fees = useMemo(() => feeMap(office.fees), [office.fees])
  const live = useMemo(() => entries.filter(active), [entries])
  const people = useMemo(
    () =>
      new Map((state ? students(live, state.config, fees) : []).map((s) => [s.key, s] as const)),
    [live, state, fees],
  )

  if (!state)
    return (
      <form onSubmit={refresh} className="panel login stack">
        <ShieldCheck size={36} />
        <h2>Admin sign in</h2>
        <p>Manage sports, rules and registration reports.</p>
        <a className="secondary" href="#upload">
          Photo contributor sign in
        </a>
        <Input label="Admin password" required type="password" value={pw} set={password} />
        <Alert message={error} />
        <button className="primary" disabled={busy}>
          {busy ? 'Checking…' : 'Sign in'}
        </button>
        <Back />
      </form>
    )
  const c = state.config
  function clear() {
    link('')
    note('')
    fail('')
  }
  function editor(target?: Sport | 'settings') {
    clear()
    open(target)
    window.scrollTo(0, 0)
  }
  function changeEditor(entry?: Entry) {
    clear()
    show('')
    editEntry(entry)
    window.scrollTo(0, 0)
  }
  const editingSport = c.sports.find((s) => s.id === editing?.sportId)
  if (editing && editingSport)
    return (
      <Registration
        key={editing.id}
        data={state}
        s={editingSport}
        edit={{
          entry: editing,
          cancel: () => changeEditor(),
          saved: async (access) => {
            changeEditor()
            if (access) link(location.href.split('#')[0] + '#status/' + editing.id + '/' + access)
            await refresh()
            note('Registration saved.')
          },
        }}
      />
    )
  if (edit)
    return (
      <Editor
        initial={edit === 'settings' ? undefined : edit}
        config={c}
        cancel={() => editor()}
        save={async (config) => {
          update(await request<Catalog>('save', { config, revision: state.revision }))
          editor()
          note('Changes saved. New registrations use the updated rules.')
        }}
      />
    )
  async function toggleDeleted(e: Entry) {
    if (
      !e.deleted &&
      !confirm(
        'Delete ' +
          title(e) +
          ' from ' +
          e.sport +
          '? This removes the registration from reports and frees active slots. You can restore it from Deleted. Payments are kept.',
      )
    )
      return
    clear()
    working(true)
    try {
      await request(e.deleted ? 'restoreEntry' : 'deleteEntry', {
        id: e.id,
        version: e.version ?? 0,
      })
      show('')
      await refresh()
      note(e.deleted ? 'Registration restored.' : 'Registration moved to Deleted.')
    } catch (error) {
      report(error)
    } finally {
      working(false)
    }
  }
  const current = entries.find((e) => e.id === detail)
  const missing = live.filter(needsReceipt).length
  const score = [
    ['Participants', live.reduce((n, e) => n + participants(e).length, 0)],
    ['Students', people.size],
    ['Entries', live.length],
    ['Teams', live.filter((e) => !solo(e)).length],
    ['Entries today', live.filter((e) => dayOf(e) === today()).length],
    ['Missing receipts', missing],
  ] as const
  return (
    <div className="adm">
      <section className="adm-board" aria-label="Event totals">
        <div className="adm-board-top">
          <div>
            <h2>Event admin</h2>
            <p className={'adm-live' + (offline ? ' lost' : '')}>
              {busy
                ? 'Updating…'
                : offline
                  ? 'Connection lost. Retrying. Figures are from ' + updated + ' IST'
                  : 'Live. Last change received ' + updated + ' IST'}
            </p>
          </div>
          <button className="secondary" disabled={busy} onClick={() => (clear(), refresh())}>
            <RefreshCw size={16} /> {busy ? 'Loading…' : 'Refresh'}
          </button>
          <button
            className="secondary"
            onClick={async () => {
              try {
                await request('logout')
                signOut()
              } catch (e) {
                report(e)
              }
            }}
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
        <dl className="adm-score">
          {score.map(([name, n]) => (
            <div key={name} className={name === 'Missing receipts' && n ? 'alerting' : undefined}>
              <dt>{name}</dt>
              <dd>
                {name === 'Missing receipts' && n ? (
                  <button
                    aria-label={'Show ' + n + ' entries with missing receipts'}
                    onClick={() => {
                      clear()
                      choose('Registrations')
                      filter({ ...noFilters, missing: true })
                    }}
                  >
                    {n.toLocaleString('en-IN')}
                  </button>
                ) : (
                  n.toLocaleString('en-IN')
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="adm-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              clear()
              if (t === 'Event settings') editor('settings')
              else choose(t)
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <Alert message={error} />
      {message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
      {newLink && (
        <div className="panel stack">
          <strong>The old status link has been disabled.</strong>
          <label>
            Save this new private link for the current captain or participant before leaving this
            page.
            <input readOnly value={newLink} onFocus={(e) => e.target.select()} />
          </label>
          <button
            className="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(newLink)
                note('Private link copied.')
              } catch {
                fail('Select and copy the link manually.')
              }
            }}
          >
            <Copy size={16} /> Copy private link
          </button>
        </div>
      )}
      {tab === 'Statistics' ? (
        <Statistics
          config={c}
          entries={live}
          students={people}
          find={(f) => {
            clear()
            filter({ ...noFilters, ...f })
            choose('Registrations')
            window.scrollTo(0, 0)
          }}
          open={(e) => {
            fail('')
            show(e.id)
          }}
        />
      ) : tab === 'Registrations' ? (
        <Registrations
          config={c}
          entries={entries}
          fees={fees}
          filters={filters}
          set={filter}
          filtered={filtered}
          open={(e) => {
            fail('')
            show(e.id)
          }}
          view={view}
        />
      ) : tab === 'Payments' ? (
        <Payments fees={office.fees} students={people} view={view} />
      ) : tab === 'Photos' ? (
        <ManagePhotos {...office} sports={c.sports} refresh={refresh} />
      ) : (
        <section className="adm-card">
          <div className="adm-list-head">
            <h3>{c.sports.length} sports</h3>
            <button className="primary" onClick={() => editor(makeSport(crypto.randomUUID()))}>
              <Plus size={18} /> Add sport
            </button>
          </div>
          {c.sports.map((s) => {
            const count = live.filter((e) => e.sportId === s.id).length
            return (
              <div className="list-item" key={s.id}>
                <div className="row">
                  <Art i={s.art} />
                  <div>
                    <b>{s.name}</b>{' '}
                    <span className={'adm-status' + (s.hidden || !s.open ? ' off' : ' ok')}>
                      {s.hidden ? 'Hidden' : s.open ? 'Open' : 'Closed'}
                    </span>
                    <p>
                      {s.category}, {size(s)}. {count}
                      {s.limit ? ' of ' + s.limit : ''} {count === 1 ? 'entry' : 'entries'},{' '}
                      {s.rules.length} custom {s.rules.length === 1 ? 'rule' : 'rules'}.
                    </p>
                  </div>
                </div>
                <div className="row">
                  <button
                    className="icon"
                    title="Duplicate"
                    aria-label={'Duplicate ' + s.name}
                    onClick={() =>
                      editor({ ...s, name: s.name + ' copy', id: crypto.randomUUID() })
                    }
                  >
                    <Copy size={18} />
                  </button>
                  <button
                    className="secondary"
                    aria-label={'Edit ' + s.name}
                    onClick={() => editor(s)}
                  >
                    <Pencil size={15} /> Edit
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}
      {current && (
        <Detail
          entry={current}
          list={filtered.visible}
          config={c}
          fees={fees}
          students={people}
          busy={busy}
          error={error}
          open={(e) => {
            fail('')
            show(e.id)
          }}
          edit={changeEditor}
          toggle={toggleDeleted}
          view={view}
          close={() => show('')}
        />
      )}
      {viewing && <ReceiptViewer viewing={viewing} show={view} close={() => view(undefined)} />}
    </div>
  )
}
