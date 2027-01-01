import { useState, type ReactNode } from 'react'
import { Download, ArrowLeft } from 'lucide-react'
import { usesTeamSheet, type Config, type Entry } from './domain'
export class RequestError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}
export async function send(action: string, data: object = {}) {
  try {
    return await fetch('/api/sports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }),
      signal: AbortSignal.timeout?.(60000),
    })
  } catch (e) {
    throw new RequestError(
      (e as Error).name === 'TimeoutError'
        ? 'The server took too long to respond. Please try again.'
        : 'Could not reach the server. Check your internet connection and try again.',
    )
  }
}
export async function request<T>(action: string, data: object = {}): Promise<T> {
  const res = await send(action, data)
  const result = await res.json().catch(() => ({ error: 'Server unavailable. Retry shortly.' }))
  if (!res.ok || result.error)
    throw new RequestError(result.error || 'Request failed.', res.ok ? 400 : res.status)
  return result
}
export function Art({ i }: { i: number }) {
  // Each illustration occupies one cell of the sheet, with optical adjustments for the print margins.
  const rows = [1.1, 34, 67.6, 100],
    cols = [0, 33.4, 66.65, 100]
  const trim = [
    '2% 4% 0 0',
    '0 10% 0 0',
    '0 1% 0 0',
    '0 0 0 1%',
    '0 0 0 0',
    '0 1% 0 0',
    '0 0 0 0',
    '0 0 0 0',
    '0 0 0 0',
    '0 1% 0 0',
    '0 0 0 0',
    '0 0 0 0',
  ]
  return (
    <span
      aria-hidden
      className={'art art-' + i}
      style={{
        backgroundPosition: cols[i % 4] + '% ' + rows[Math.floor(i / 4)] + '%',
        clipPath: 'inset(' + (trim[i] || '0') + ')',
      }}
    />
  )
}
export function Back({
  children = 'All sports',
  to = '#sports',
}: {
  children?: ReactNode
  to?: string
}) {
  return (
    <a className="back" href={to}>
      <ArrowLeft size={17} />
      {children}
    </a>
  )
}
export function Alert({ message }: { message: string }) {
  return message ? (
    <p className="alert" role="alert">
      {message}
    </p>
  ) : null
}
export function Input({
  label,
  value,
  set,
  type = 'text',
  required = false,
  maxLength = 120,
  placeholder,
  min,
  max,
}: {
  label: string
  value: string
  set: (v: string) => void
  type?: string
  required?: boolean
  maxLength?: number
  placeholder?: string
  min?: number
  max?: number
}) {
  return (
    <label>
      {label}
      {required ? ' *' : ''}
      <input
        type={type}
        value={value}
        required={required}
        maxLength={maxLength}
        min={min}
        max={max}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Select({
  label,
  value,
  set,
  options,
  required = false,
}: {
  label: string
  value: string
  set: (v: string) => void
  options: string[] | Record<string, string>
  required?: boolean
}) {
  return (
    <label>
      {label}
      {required ? ' *' : ''}
      <select value={value} required={required} onChange={(e) => set(e.target.value)}>
        {Array.isArray(options) ? (
          <>
            <option value="">Select…</option>
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </>
        ) : (
          Object.entries(options).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))
        )}
      </select>
    </label>
  )
}
export function Toggle({
  label,
  value,
  set,
}: {
  label: string
  value: boolean
  set: (v: boolean) => void
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  )
}
export function Export({
  config,
  entries,
  sportId,
  receipt = false,
  category = '',
}: {
  config: Config
  entries: Entry[]
  sportId?: string
  receipt?: boolean
  category?: string
}) {
  const [busy, set] = useState(false)
  const [error, fail] = useState('')
  const hasTeamList = config.sports.some(
    (s) => usesTeamSheet(s) && entries.some((e) => e.sportId === s.id),
  )
  async function save(mode: 'default' | 'sheets' | 'details' | 'excel') {
    set(true)
    fail('')
    try {
      if (mode === 'excel')
        await (await import('./excel')).excel(config, entries, sportId, category)
      else
        await (await import('./report')).download(config, entries, sportId, receipt, mode, category)
    } catch (e) {
      fail((e as Error).message || 'Could not prepare this file. Please try again.')
    } finally {
      set(false)
    }
  }
  return (
    <>
      <button className="primary" type="button" disabled={busy} onClick={() => save('default')}>
        <Download size={17} />
        {busy
          ? 'Preparing PDF…'
          : receipt
            ? hasTeamList
              ? 'Download team PDF'
              : 'Download PDF'
            : sportId
              ? 'Sport PDF'
              : 'All sports PDF'}
      </button>
      {!receipt && (
        <button className="secondary" type="button" disabled={busy} onClick={() => save('excel')}>
          <Download size={17} /> Excel report
        </button>
      )}
      {hasTeamList && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => save(receipt ? 'details' : 'sheets')}
        >
          <Download size={17} />
          {receipt ? 'Detailed receipt PDF' : 'Team sheets PDF'}
        </button>
      )}
      <Alert message={error} />
    </>
  )
}
