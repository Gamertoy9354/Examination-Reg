import { useEffect, useState } from 'react'
import { ReceiptText, CheckCircle2, Clock3, Copy } from 'lucide-react'
import { Alert, Back, Export, request } from './common'
import {
  confirmed,
  enrollment,
  participants,
  registrationStatus,
  usesTeamSheet,
  type Config,
  type Draft,
  type Entry,
  type Payment,
  type Person,
} from './domain'

export const receiptTypes = '.pdf,.png,.jpg,.jpeg'
export async function fileData(file: File, photo = false) {
  if (!file || !(photo ? /\.(png|jpe?g)$/i : /\.(pdf|png|jpe?g)$/i).test(file.name))
    throw Error('Choose a supported file.')
  if (file.size > 3000000 && !/\.pdf$/i.test(file.name)) {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1900 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return canvas.toDataURL('image/jpeg', 0.86).split(',')[1]
  }
  if (file.size > 2000000 && /\.pdf$/i.test(file.name))
    throw Error('Use a PDF no larger than 2 MB.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('Could not read this file.'))
    reader.readAsDataURL(file)
  })
}
export function FeeNotice() {
  return (
    <aside className="fee-notice">
      <ReceiptText size={27} />
      <div>
        <strong>₹200 per student · Pay once for all sports</strong>
        <p>
          Every student, including captains and reserves, must pay ₹200 individually on the ERP
          under <b>Event Registration → Sports Carnival</b>. Attach a separate receipt (PDF, PNG,
          JPEG or JPG) for each person. The organizers must verify every payment before
          confirmation. Already registered for another sport? Reuse that student’s receipt or
          private payment code.
        </p>
      </div>
    </aside>
  )
}
export type Evidence = Record<string, File | string>
export const proofKey = (p: Person) => p.id.trim().toUpperCase()
export function ReceiptInput({
  person,
  values,
  set,
}: {
  person: Person
  values: Evidence
  set: (v: Evidence) => void
}) {
  const id = proofKey(person)
  const value = values[id]
  const code = typeof value === 'string'
  const [error, fail] = useState('')
  function change(next?: File | string) {
    fail('')
    const updated = { ...values }
    if (next === undefined) delete updated[id]
    else updated[id] = next
    set(updated)
  }
  return (
    <div className="proof-row member-proof">
      <div className="between">
        <strong className="row">
          <ReceiptText size={18} /> ERP fee receipt · ₹200 *
        </strong>
        {id && (
          <button
            type="button"
            className="switch-proof"
            onClick={() => change(code ? undefined : '')}
          >
            {code ? 'Attach receipt' : 'Use payment code'}
          </button>
        )}
      </div>
      {code ? (
        <input
          key="payment-code"
          aria-label={'Payment code for ' + person.name}
          pattern=".*\S.*"
          required
          value={value}
          maxLength={32}
          placeholder="Private payment code from an earlier registration"
          onChange={(e) => change(e.target.value)}
        />
      ) : value instanceof File ? (
        <div className="between">
          <span className="row">
            <CheckCircle2 size={17} />
            {value.name}
          </span>
          <button type="button" className="switch-proof" onClick={() => change()}>
            Remove
          </button>
        </div>
      ) : (
        <input
          aria-label={'Receipt for ' + person.name}
          type="file"
          required
          disabled={!id}
          accept={receiptTypes}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            if (
              !file.size ||
              !/\.(pdf|png|jpe?g)$/i.test(file.name) ||
              (/\.pdf$/i.test(file.name) && file.size > 2000000)
            ) {
              e.target.value = ''
              fail('Choose a non-empty PDF up to 2 MB or a PNG, JPG or JPEG image.')
              return
            }
            change(file)
          }}
        />
      )}
      {error && <Alert message={error} />}
      <small>
        {!id
          ? 'Enter the enrollment number above to attach this student’s receipt.'
          : code
            ? 'Use this student’s code only if they already registered for another sport.'
            : value
              ? 'Saved privately when you submit the registration.'
              : 'PDF up to 2 MB, PNG, JPG or JPEG. Use this student’s own receipt.'}
      </small>
    </div>
  )
}
const stage = async (file: File) =>
  request<{ upload: string }>('stage', { data: await fileData(file) })
export async function proofsFor(
  d: Draft,
  values: Evidence,
  progress: (v: string) => void,
  retained?: Set<string>,
) {
  const out = []
  const people = participants(d)
  for (const [i, p] of people.entries()) {
    if (retained?.has(enrollment(p.id))) {
      out.push(null)
      continue
    }
    const v = values[proofKey(p)]
    if (!v) throw Error('Attach a receipt for ' + p.name)
    progress('Checking receipt ' + (i + 1) + ' of ' + people.length + '…')
    try {
      out.push(typeof v === 'string' ? { code: v } : await stage(v))
    } catch (e) {
      throw Error(p.name + ' — ' + (e as Error).message)
    }
  }
  return out
}
export function Status({ config, route }: { config: Config; route: string }) {
  const [, id, access] = route.split('/')
  const [entry, set] = useState<Entry>(),
    [error, fail] = useState(''),
    [busy, work] = useState(false),
    [copied, copy] = useState(false)
  async function load(file?: File, index?: number) {
    work(true)
    fail('')
    try {
      set(
        await request<Entry>(file ? 'replace' : 'status', {
          id,
          access,
          index,
          version: entry?.version ?? 0,
          proof: file ? await stage(file) : undefined,
        }),
      )
    } catch (e) {
      if (!file) set(undefined)
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  useEffect(() => {
    load()
  }, [route])
  const ok = entry && confirmed(entry)
  return (
    <div className="narrow">
      <Back />
      <Alert message={error} />
      {!entry ? (
        <button className="secondary" disabled={busy} onClick={() => load()}>
          {busy ? 'Checking…' : 'Retry'}
        </button>
      ) : (
        <>
          <section className="panel stack success">
            {ok ? <CheckCircle2 size={42} /> : <Clock3 size={40} />}
            <h2>{ok ? 'Registration confirmed' : registrationStatus(entry)}</h2>
            <strong>
              {entry.sport} · {entry.team || entry.players[0].name}
            </strong>
            <small>Reference · {entry.id}</small>
            {entry.cancelled ? (
              <p>Contact the organizers about this registration.</p>
            ) : (
              <>
                <p>
                  {ok
                    ? 'All ERP payments have been verified. Save your PDF before leaving.'
                    : 'Your registration was submitted. The organizers must verify every receipt before you can download a confirmed entry.'}
                </p>
                <p>
                  Bookmark this private page. It contains the payment codes for your participants.
                  Share each code only with its student.
                </p>
                <div className="row wrap-row">
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(location.href)
                        copy(true)
                      } catch {
                        fail('Copy the private link from your address bar.')
                      }
                    }}
                  >
                    <Copy size={16} />
                    {copied ? 'Link copied' : 'Copy private link'}
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => load()}>
                    {busy ? 'Checking…' : 'Refresh status'}
                  </button>
                </div>
                {ok && (
                  <>
                    <p>{entry.notes}</p>
                    <Export config={config} entries={[entry]} receipt />
                  </>
                )}
              </>
            )}
          </section>
          {!entry.cancelled && (
            <section className="panel stack">
              <h3>Payment status</h3>
              <p>
                Use a code for the same name and enrollment in another sport. Each code covers one
                person.
              </p>
              {entry.fees?.map((f, i) => (
                <div className="proof-row" key={f.id}>
                  <div className="between">
                    <strong>
                      {f.name} · {f.id}
                    </strong>
                    <b>{f.status}</b>
                  </div>
                  {f.status === 'rejected' ? (
                    <label>
                      {f.reason} · Replace receipt
                      <input
                        type="file"
                        accept={receiptTypes}
                        disabled={busy}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) load(file, i)
                        }}
                      />
                    </label>
                  ) : (
                    <details>
                      <summary>Private payment code</summary>
                      <code>{f.code}</code>
                    </details>
                  )}
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}

export async function receiptBlob(f: Pick<Payment, 'file' | 'name'>) {
  const res = await fetch('/api/sports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'receipt', file: f.file }),
  })
  if (!res.ok)
    throw Error('Could not download the receipt for ' + f.name + '. Refresh and sign in again.')
  return res.blob()
}
async function receipt(f: Payment) {
  const a = document.createElement('a')
  a.download = 'ERP-' + f.id.replace(/\W/g, '-') + (f.mime === 'application/pdf' ? '.pdf' : '.jpg')
  a.href = URL.createObjectURL(await receiptBlob(f))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export function FeeQueue({ fees, refresh }: { fees: Payment[]; refresh: () => Promise<void> }) {
  const [status, filter] = useState('pending'),
    [search, query] = useState(''),
    [error, fail] = useState(''),
    [busy, work] = useState(false)
  const list = fees.filter(
    (f) =>
      f.status === status &&
      [f.name, f.id, f.reference].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  async function act(fn: () => Promise<void>) {
    work(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  return (
    <section className="panel stack">
      <h3>ERP payments</h3>
      <p>
        Match the name, enrollment number, Sports Carnival and ₹200 payment in ERP. Each approval
        applies to every matching registration.
      </p>
      <div className="tabs">
        {['pending', 'approved', 'rejected'].map((s) => (
          <button key={s} aria-pressed={s === status} onClick={() => filter(s)}>
            {s} · {fees.filter((f) => f.status === s).length}
          </button>
        ))}
      </div>
      <input
        aria-label="Search payments"
        placeholder="Name, enrollment or transaction number"
        value={search}
        onChange={(e) => query(e.target.value)}
      />
      <Alert message={error} />
      {!list.length && <p>No matching payments.</p>}
      {list.map((f) => (
        <details className="proof-row" key={f.file}>
          <summary>
            {f.name} · {f.id}
          </summary>
          <div className="stack">
            <button className="secondary" disabled={busy} onClick={() => act(() => receipt(f))}>
              Download receipt
            </button>
            {status === 'pending' ? (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  const data = new FormData(e.currentTarget)
                  act(async () => {
                    await request('reviewFee', {
                      decision: 'approve',
                      file: f.file,
                      reference: data.get('ref'),
                      checked: true,
                    })
                    await refresh()
                  })
                }}
              >
                <label>
                  ERP transaction number
                  <input name="ref" required maxLength={80} minLength={4} />
                </label>
                <label className="check">
                  <input type="checkbox" required />I verified this student’s ₹200 Sports Carnival
                  payment in ERP.
                </label>
                <div className="row wrap-row">
                  <button className="primary" disabled={busy}>
                    Approve payment
                  </button>
                  <button
                    className="danger"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const reason = prompt('Reason shown to the captain')
                      if (reason)
                        act(async () => {
                          await request('reviewFee', { decision: 'reject', file: f.file, reason })
                          await refresh()
                        })
                    }}
                  >
                    Reject receipt
                  </button>
                </div>
              </form>
            ) : (
              <p>{f.reference || f.reason}</p>
            )}
          </div>
        </details>
      ))}
    </section>
  )
}
