import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileArchive,
  Mail,
  Pencil,
  Phone,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Alert, Art, Export } from '../common'
import {
  confirmed,
  exempt,
  enrollment,
  participants,
  registrationStatus,
  shirtText,
  when,
  type Config,
  type Entry,
} from '../domain'
import { NoReceipt, type Viewing } from './Receipts'
import { contact, role, solo, teamList, title, type Fee, type Student } from './data'

export function StatusTag({ e }: { e: Entry }) {
  return (
    <span
      className={'adm-status' + (confirmed(e) ? ' ok' : e.deleted || e.cancelled ? ' off' : '')}
    >
      {registrationStatus(e)}
    </span>
  )
}
function TeamReceipts({ entry, teamList }: { entry: Entry; teamList: boolean }) {
  const [progress, report] = useState('')
  const [error, fail] = useState('')
  async function download() {
    fail('')
    report('Preparing receipts…')
    try {
      const { exportTeamReceipts } = await import('../receiptExport')
      await exportTeamReceipts(entry, teamList, report)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      report('')
    }
  }
  return (
    <>
      <button
        className="secondary"
        disabled={!!progress}
        onClick={download}
        title="Every receipt plus an Excel checklist. Keep this download private."
      >
        <FileArchive size={17} /> {progress || 'Team receipts ZIP'}
      </button>
      {error && <Alert message={error} />}
    </>
  )
}

export function Detail({
  entry: e,
  list,
  config,
  fees,
  students,
  busy,
  error,
  open,
  edit,
  toggle,
  view,
  close,
}: {
  entry: Entry
  list: Entry[]
  config: Config
  fees: Map<string, Fee>
  students: Map<string, Student>
  busy: boolean
  error: string
  open: (e: Entry) => void
  edit: (e: Entry) => void
  toggle: (e: Entry) => void
  view: (v: Viewing) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  useEffect(() => {
    body.current?.scrollTo(0, 0)
  }, [e.id])
  const sport = config.sports.find((s) => s.id === e.sportId)
  const official = teamList(config, e)
  const people = participants(e)
  const at = list.findIndex((x) => x.id === e.id)
  const { phone, email } = contact(e)
  const receipts = people.flatMap((p) => fees.get(enrollment(p.id)) ?? [])
  const expected = people.filter((p) => !exempt(p) || fees.has(enrollment(p.id))).length
  const columns = Object.keys(e.labels).filter((k) => people.some((p) => p.extra[k]))
  const answers = Object.entries(e.answers).filter(([, v]) => v)
  return (
    <dialog
      ref={dialog}
      className="adm-drawer"
      aria-labelledby="adm-detail-title"
      onClose={close}
      onClick={(ev) => ev.target === ev.currentTarget && dialog.current?.close()}
    >
      <div className="adm-drawer-bar">
        <div className="stepper">
          <button
            aria-label="Previous registration"
            disabled={at < 1}
            onClick={() => open(list[at - 1])}
          >
            <ChevronLeft size={20} />
          </button>
          <span>{at < 0 ? 'Registration' : at + 1 + ' of ' + list.length}</span>
          <button
            aria-label="Next registration"
            disabled={at < 0 || at >= list.length - 1}
            onClick={() => open(list[at + 1])}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <button
          className="icon"
          aria-label="Close registration"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
        </button>
      </div>
      <div className="adm-drawer-body" ref={body}>
        <div className="adm-drawer-head">
          {sport && <Art i={sport.art} />}
          <div>
            <h2 id="adm-detail-title">{title(e)}</h2>
            <p>
              {e.sport}, {e.division}
            </p>
            <StatusTag e={e} />
          </div>
        </div>
        <Alert message={error} />
        <div className="adm-drawer-actions">
          {!e.deleted && sport && (
            <button className="secondary" disabled={busy} onClick={() => edit(e)}>
              <Pencil size={16} /> Edit registration
            </button>
          )}
          {phone && (
            <a className="secondary" href={'tel:' + phone.replace(/[^+\d]/g, '')}>
              <Phone size={16} /> {phone}
            </a>
          )}
          {email && (
            <a className="secondary" href={'mailto:' + encodeURIComponent(email).replace('%40', '@')}>
              <Mail size={16} /> {email}
            </a>
          )}
        </div>
        <dl className="adm-facts">
          <div>
            <dt>Submitted</dt>
            <dd>{when(e.created)} IST</dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd>{e.id}</dd>
          </div>
          <div>
            <dt>Roster</dt>
            <dd>
              {solo(e)
                ? 'Individual'
                : e.players.length +
                  ' players' +
                  (e.reserves.length ? ' and ' + e.reserves.length + ' reserves' : '') +
                  (e.leader ? ', captain not playing' : '')}
            </dd>
          </div>
          {answers.map(([k, v]) => (
            <div key={k}>
              <dt>{e.labels[k] || k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="adm-list-head">
          <h3>{solo(e) ? 'Participant' : 'Roster of ' + people.length}</h3>
          <span>
            {expected
              ? receipts.length + ' of ' + expected + ' receipts saved'
              : 'No receipt required'}
          </span>
        </div>
        <div className="adm-scroll">
          <table className="adm-table adm-roster">
            <thead>
              <tr>
                <th>Student</th>
                <th>Role</th>
                {columns.map((k) => (
                  <th key={k}>{e.labels[k]}</th>
                ))}
                <th>Also in</th>
                <th>Receipt</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p, i) => {
                const fee = fees.get(enrollment(p.id))
                const others = students
                  .get(enrollment(p.id))
                  ?.entries.filter((x) => x.entry.id !== e.id)
                return (
                  <tr key={p.id}>
                    <td data-label="Student">
                      <strong>{p.name}</strong>
                      <small>{p.id}</small>
                    </td>
                    <td data-label="Role">{role(e, i, official)}</td>
                    {columns.map((k) => (
                      <td key={k} data-label={e.labels[k]}>
                        {k === 'shirt' ? shirtText(p.extra[k] || '') : p.extra[k] || ''}
                      </td>
                    ))}
                    <td data-label="Also in">
                      {others?.length ? (
                        <span className="adm-links">
                          {others.map(({ entry }) => (
                            <button key={entry.id} onClick={() => open(entry)}>
                              {entry.sport}
                            </button>
                          ))}
                        </span>
                      ) : (
                        'Only this'
                      )}
                    </td>
                    <td data-label="Receipt">
                      {fee ? (
                        <button
                          className="secondary"
                          aria-label={'View receipt for ' + p.name}
                          onClick={() => view({ list: receipts, index: receipts.indexOf(fee) })}
                        >
                          <Eye size={16} /> View
                        </button>
                      ) : (
                        <NoReceipt exempt={exempt(p)} />
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <h3>Downloads</h3>
        <div className="adm-drawer-actions">
          {confirmed(e) && <Export config={config} entries={[e]} receipt />}
          {!e.deleted && !!e.fees?.length && !solo(e) && (
            <TeamReceipts key={e.id} entry={e} teamList={official} />
          )}
          {!confirmed(e) && <p className="adm-note">PDFs are available for confirmed entries.</p>}
        </div>
        <div className="adm-danger">
          <p>
            {e.deleted
              ? 'Restoring checks capacity and duplicate entries again.'
              : 'Deleting removes this entry from reports and frees its place. You can restore it later.'}
          </p>
          <button
            className={e.deleted ? 'secondary' : 'secondary danger-button'}
            disabled={busy}
            onClick={() => toggle(e)}
          >
            {e.deleted ? <Undo2 size={16} /> : <Trash2 size={16} />}
            {e.deleted ? 'Restore registration' : 'Delete registration'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
