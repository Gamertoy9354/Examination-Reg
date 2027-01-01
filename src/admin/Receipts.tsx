import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, Eye, X } from 'lucide-react'
import { Alert } from '../common'
import { enrollment, when } from '../domain'
import { receiptBlob } from '../Payments'
import { studentFound, type Fee, type Student } from './data'

const filename = (f: Fee) =>
  'ERP-' + f.id.replace(/\W/g, '-') + (f.mime === 'application/pdf' ? '.pdf' : '.jpg')
function save(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}
export async function downloadReceipt(f: Fee) {
  const url = URL.createObjectURL(await receiptBlob(f))
  save(url, filename(f))
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
const bytes = (n: number) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB'

export type Viewing = { list: Fee[]; index: number }
export const NoReceipt = ({ exempt }: { exempt: boolean }) => (
  <span className={'adm-status' + (exempt ? ' off' : '')}>
    {exempt ? 'Not required' : 'Missing'}
  </span>
)
export function ReceiptViewer({
  viewing: { list, index },
  show,
  close,
}: {
  viewing: Viewing
  show: (v: Viewing) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fee = list[index]
  const [url, set] = useState('')
  const [error, fail] = useState('')
  const pdf = fee.mime === 'application/pdf'
  useEffect(() => dialog.current?.showModal(), [])
  useEffect(() => {
    let link = ''
    let current = true
    set('')
    fail('')
    receiptBlob(fee)
      .then((blob) => {
        if (!current) return
        link = URL.createObjectURL(
          new Blob([blob], { type: pdf ? 'application/pdf' : 'image/jpeg' }),
        )
        set(link)
      })
      .catch((e) => current && fail((e as Error).message))
    return () => {
      current = false
      if (link) URL.revokeObjectURL(link)
    }
  }, [fee.file])
  const step = (delta: number) => show({ list, index: (index + delta + list.length) % list.length })
  return (
    <dialog
      ref={dialog}
      className="receipt-viewer"
      aria-label={'Receipt for ' + fee.name}
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      onKeyDown={(e) => {
        if (list.length < 2) return
        if (e.key === 'ArrowLeft') step(-1)
        if (e.key === 'ArrowRight') step(1)
      }}
    >
      <div className="viewer-head">
        <div>
          <strong>{fee.name}</strong>
          <small>
            {fee.id}, submitted {when(fee.submitted)} IST, {bytes(fee.size)}
          </small>
        </div>
        {list.length > 1 && (
          <div className="stepper">
            <button aria-label="Previous receipt" onClick={() => step(-1)}>
              <ChevronLeft size={20} />
            </button>
            <span>
              {index + 1} of {list.length}
            </span>
            <button aria-label="Next receipt" onClick={() => step(1)}>
              <ChevronRight size={20} />
            </button>
          </div>
        )}
        {/* Phones cannot show a PDF inside a page. */}
        {pdf && url && (
          <a className="secondary" href={url} target="_blank" rel="noopener">
            <ExternalLink size={16} /> Open PDF
          </a>
        )}
        <button className="secondary" disabled={!url} onClick={() => save(url, filename(fee))}>
          <Download size={16} /> Download
        </button>
        <button className="icon" aria-label="Close receipt" onClick={() => dialog.current?.close()}>
          <X size={20} />
        </button>
      </div>
      <div className="viewer-body">
        {error ? (
          <Alert message={error} />
        ) : !url ? (
          <p>Loading receipt…</p>
        ) : pdf ? (
          <iframe src={url + '#navpanes=0&view=FitH'} title={'Receipt for ' + fee.name} />
        ) : (
          <img src={url} alt={'ERP receipt for ' + fee.name} />
        )}
      </div>
    </dialog>
  )
}

export function Payments({
  fees,
  students,
  view,
}: {
  fees: Fee[]
  students: Map<string, Student>
  view: (v: Viewing) => void
}) {
  const [search, query] = useState(''),
    [error, fail] = useState(''),
    [busy, work] = useState(''),
    [limit, more] = useState(50)
  const text = search.trim().toLowerCase()
  const rows = [...fees]
    .reverse()
    .map((fee) => ({ fee, student: students.get(enrollment(fee.id)) }))
    .filter(
      ({ fee, student }) =>
        [fee.name, fee.id, fee.reference].join(' ').toLowerCase().includes(text) ||
        (student && studentFound(student, text)),
    )
  return (
    <section className="adm-card">
      <div className="adm-list-head">
        <h3>
          {fees.length} {fees.length === 1 ? 'receipt' : 'receipts'} saved
        </h3>
        <input
          aria-label="Search payments"
          placeholder="Name, enrollment, team or sport"
          value={search}
          onChange={(e) => {
            query(e.target.value)
            more(50)
          }}
        />
      </div>
      <p className="adm-note">
        One receipt covers a student in every sport. Receipts are stored for your records and are
        not checked against ERP.
      </p>
      <Alert message={error} />
      {!rows.length ? (
        <p className="adm-empty">
          {fees.length
            ? 'No receipt matches this search.'
            : 'Receipts appear here once students register.'}
        </p>
      ) : (
        <div className="adm-scroll">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Registered in</th>
                <th>Submitted (IST)</th>
                <th>File</th>
                <th>
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map(({ fee, student }, i) => (
                <tr key={fee.file}>
                  <td data-label="Student">
                    <strong>{fee.name}</strong>
                    <small>{fee.id}</small>
                  </td>
                  <td data-label="Registered in">
                    {student?.entries.map(({ entry }) => entry.sport).join(', ') ||
                      'No current registration'}
                  </td>
                  <td data-label="Submitted">{when(fee.submitted)}</td>
                  <td data-label="File">
                    {fee.mime === 'application/pdf' ? 'PDF' : 'Image'}, {bytes(fee.size)}
                  </td>
                  <td className="adm-actions">
                    <button
                      className="secondary"
                      onClick={() => view({ list: rows.map((r) => r.fee), index: i })}
                    >
                      <Eye size={16} /> View
                    </button>
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={async () => {
                        work(fee.file)
                        fail('')
                        try {
                          await downloadReceipt(fee)
                        } catch (e) {
                          fail((e as Error).message)
                        } finally {
                          work('')
                        }
                      }}
                    >
                      <Download size={16} />{' '}
                      {busy === fee.file ? 'Downloading…' : 'Download receipt'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > limit && (
        <button className="secondary" onClick={() => more(limit + 100)}>
          Show more, {rows.length - limit} left
        </button>
      )}
    </section>
  )
}
