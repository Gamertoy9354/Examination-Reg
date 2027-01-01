import { useEffect, useState, type FormEvent } from 'react'
import {
  Copy,
  FileArchive,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Alert, Art, Back, Export, Input, Select, request } from './common'
import {
  individual,
  leader,
  roster,
  size,
  when,
  usesTeamSheet,
  type Catalog,
  type Entry,
  type Sport,
} from './domain'
import { makeSport } from './defaults'
import { Registration, Summary } from './Registration'
import { Editor } from './Editor'
import { FeeQueue } from './Payments'
import { ManagePhotos } from './Photos'
import { confirmed, registrationStatus, split, type Payment, type Photo } from './domain'
function TeamReceipts({ entry, teamList }: { entry: Entry; teamList: boolean }) {
  const [progress, report] = useState('')
  const [error, fail] = useState('')
  async function download() {
    fail('')
    report('Preparing receipts…')
    try {
      const { exportTeamReceipts } = await import('./receiptExport')
      await exportTeamReceipts(entry, teamList, report)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      report('')
    }
  }
  return (
    <div className="stack">
      <button className="secondary" disabled={!!progress} onClick={download}>
        <FileArchive size={17} /> {progress || 'Team receipts ZIP'}
      </button>
      <small>
        Includes each student’s receipt and an Excel verification checklist. Keep this download
        private.
      </small>
      {error && <Alert message={error} />}
    </div>
  )
}
export default function Admin() {
  const [office, setOffice] = useState<{ fees: Payment[]; photos: Photo[]; accounts: string[] }>({
    fees: [],
    photos: [],
    accounts: [],
  })
  const [category, pick] = useState('')
  const [state, update] = useState<Catalog>()
  const [pw, password] = useState(''),
    [error, fail] = useState(''),
    [busy, working] = useState(true),
    [message, note] = useState('')
  const [tab, choose] = useState('Registrations'),
    [edit, open] = useState<Sport | 'settings'>()
  const [entries, set] = useState<Entry[]>([]),
    [editing, editEntry] = useState<Entry>(),
    [deleted, showDeleted] = useState(false),
    [newLink, link] = useState(''),
    [filter, select] = useState(''),
    [search, query] = useState('')
  async function refresh(login?: FormEvent) {
    login?.preventDefault()
    link('')
    fail('')
    note('')
    working(true)
    try {
      if (login) await request('login', { password: pw })
      password('')
      const data = await request<Catalog>('admin')
      setOffice(await request('office'))
      const all: Entry[] = []
      let before = ''
      do {
        const page: { entries: Entry[]; next: string } = await request('page', { before })
        all.push(...page.entries)
        before = page.next
      } while (before)
      update(data)
      set(all)
    } catch (e) {
      update(undefined)
      if (login || (e as Error).message.indexOf('Please sign in') === -1) fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  useEffect(() => {
    refresh()
  }, [])
  function editor(target?: Sport | 'settings') {
    open(target)
    note('')
    window.scrollTo(0, 0)
  }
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
  const editingSport = c.sports.find((s) => s.id === editing?.sportId)
  function changeEditor(entry?: Entry) {
    editEntry(entry)
    link('')
    fail('')
    note('')
    window.scrollTo(0, 0)
  }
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
            await refresh()
            note('Registration saved.')
            if (access) link(location.href.split('#')[0] + '#status/' + editing.id + '/' + access)
          },
        }}
      />
    )
  async function toggleDeleted(e: Entry) {
    if (
      !e.deleted &&
      !confirm(
        'Delete ' +
          (e.team || leader(e).name) +
          ' from ' +
          e.sport +
          '? This removes the registration from reports and frees active slots. You can restore it from Deleted. Payments are kept.',
      )
    )
      return
    working(true)
    try {
      await request(e.deleted ? 'restoreEntry' : 'deleteEntry', {
        id: e.id,
        version: e.version ?? 0,
      })
      await refresh()
      note(e.deleted ? 'Registration restored.' : 'Registration moved to Deleted.')
    } catch (error) {
      fail((error as Error).message)
    } finally {
      working(false)
      window.scrollTo(0, 0)
    }
  }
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
  const filtered = entries.filter(
    (e) =>
      !!e.deleted === deleted &&
      (!filter || filter === e.sportId) &&
      (!category || category === e.division),
  )
  const ready = filtered.filter(confirmed)
  const visible = filtered.filter((e) =>
    [e.id, e.team, e.sport, leader(e).name, ...roster(e).flatMap((p) => [p.name, p.id])]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  return (
    <>
      <div className="between">
        <h2>Event admin</h2>
        <button
          className="secondary"
          onClick={async () => {
            try {
              await request('logout')
              link('')
              update(undefined)
              set([])
              setOffice({ fees: [], photos: [], accounts: [] })
              query('')
              note('')
            } catch (e) {
              fail((e as Error).message)
            }
          }}
        >
          <LogOut size={16} />
          Sign out
        </button>
      </div>
      <div className="tabs">
        {['Registrations', 'Payments', 'Photos', 'Sports & rules', 'Event settings'].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              link('')
              note('')
              if (t === 'Event settings') editor('settings')
              else choose(t)
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <Alert message={error} />
      {message && <p className="hint">{message}</p>}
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
      {tab === 'Payments' ? (
        <FeeQueue fees={office.fees} refresh={refresh} />
      ) : tab === 'Photos' ? (
        <ManagePhotos {...office} sports={c.sports} refresh={refresh} />
      ) : tab === 'Registrations' ? (
        <>
          <section className="panel stack">
            <div className="tabs">
              <button aria-pressed={!deleted} onClick={() => showDeleted(false)}>
                Current
              </button>
              <button aria-pressed={deleted} onClick={() => showDeleted(true)}>
                Deleted ({entries.filter((e) => e.deleted).length})
              </button>
            </div>
            <div className="between">
              <h3>
                {filtered.length} entries · {filtered.reduce((n, e) => n + roster(e).length, 0)}{' '}
                player slots
              </h3>
              <button className="secondary" disabled={busy} onClick={() => refresh()}>
                <RefreshCw size={16} />
                {busy ? 'Loading…' : 'Refresh'}
              </button>
            </div>
            <div className="grid">
              <Select
                label="Report category"
                value={category}
                set={pick}
                options={{
                  '': 'All categories',
                  ...Object.fromEntries(
                    [
                      ...new Set([
                        ...c.sports.flatMap((s) => split(s.divisions)),
                        ...entries.map((e) => e.division),
                      ]),
                    ].map((v) => [v, v]),
                  ),
                }}
              />
              <Select
                label="Sport for list and PDF"
                options={{
                  '': 'All sports',
                  ...Object.fromEntries(c.sports.map((s) => [s.id, s.name])),
                }}
                value={filter}
                set={select}
              />
              <Input
                label="Search list"
                value={search}
                set={query}
                placeholder="Student, enrollment, team or reference"
              />
            </div>
            {!deleted && (
              <div className="row wrap-row">
                <Export config={c} entries={ready} sportId={filter} category={category} />
                <small>
                  Reports include {ready.length} confirmed entries for the selected category and
                  sport. Search only filters the list.
                </small>
              </div>
            )}
          </section>
          {!visible.length && <p>No registrations found.</p>}
          {visible.map((e) => {
            const sport = c.sports.find((s) => s.id === e.sportId)
            const teamList = !!sport && usesTeamSheet(sport)
            return (
              <details className="panel" key={e.id}>
                <summary>
                  <span className={'status-label' + (confirmed(e) ? ' paid' : '')}>
                    {registrationStatus(e)}
                  </span>
                  {e.sport} · {e.division} · {e.team || leader(e).name} · {when(e.created)} IST
                </summary>
                <p>Reference · {e.id}</p>
                <div className="row wrap-row">
                  {!e.deleted && sport && (
                    <button className="secondary" disabled={busy} onClick={() => changeEditor(e)}>
                      <Pencil size={16} /> Edit registration
                    </button>
                  )}
                  <button
                    className={e.deleted ? 'secondary' : 'danger'}
                    disabled={busy}
                    onClick={() => toggleDeleted(e)}
                  >
                    {e.deleted ? (
                      <>
                        <Undo2 size={16} />
                        Restore registration
                      </>
                    ) : (
                      <>
                        <Trash2 size={16} />
                        Delete registration
                      </>
                    )}
                  </button>
                </div>
                <Summary e={e} teamList={teamList} />
                {!e.deleted &&
                  !!e.fees?.length &&
                  (e.fees.length > 1 || (sport && !individual(sport))) && (
                    <TeamReceipts entry={e} teamList={teamList} />
                  )}
                {confirmed(e) ? (
                  <Export config={c} entries={[e]} receipt />
                ) : (
                  !e.deleted &&
                  !e.cancelled && (
                    <>
                      <p>
                        {e.fees
                          ?.filter((f) => f.status !== 'approved')
                          .map((f) => f.name + ' · ' + f.status)
                          .join(', ')}
                      </p>
                      <button
                        className="danger"
                        onClick={async () => {
                          if (
                            confirm(
                              'Cancel this unconfirmed registration and release its roster slots?',
                            )
                          )
                            try {
                              await request('cancelPending', { id: e.id, version: e.version ?? 0 })
                              await refresh()
                            } catch (e) {
                              fail((e as Error).message)
                            }
                        }}
                      >
                        Cancel unconfirmed registration
                      </button>
                    </>
                  )
                )}
              </details>
            )
          })}
        </>
      ) : (
        <>
          <div className="between">
            <h3>{c.sports.length} sports</h3>
            <button className="primary" onClick={() => editor(makeSport(crypto.randomUUID()))}>
              <Plus size={18} />
              Add sport
            </button>
          </div>
          <section className="panel">
            {c.sports.map((s) => (
              <div className="list-item" key={s.id}>
                <div className="row">
                  <Art i={s.art} />
                  <div>
                    <b>
                      {s.name} · {s.hidden ? 'Hidden' : s.open ? 'Open' : 'Closed'}
                    </b>
                    <p>
                      {s.category} · {size(s)} · {s.rules.length} custom rules
                    </p>
                  </div>
                </div>
                <div className="row">
                  <button
                    title="Duplicate"
                    aria-label={'Duplicate ' + s.name}
                    onClick={() =>
                      editor({ ...s, name: s.name + ' copy', id: crypto.randomUUID() })
                    }
                  >
                    <Copy size={18} />
                  </button>
                  <button className="secondary" onClick={() => editor(s)}>
                    <Pencil size={15} />
                    Edit
                  </button>
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  )
}
