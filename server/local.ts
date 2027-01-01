import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import {
  fresh,
  pageSize,
  students,
  update,
  upgradeForms,
  emptyOffice,
  type Office,
  type Store,
  type State,
} from './store.js'
import { enrollment, type Entry } from '../src/domain.js'
// Dev-only, single-process persistence outside Vite's web root.
export function localStore(dir = join(homedir(), '.kaushalya-dev')): Store {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'registrations.json')
  const read = (): {
    state: State
    entries: Entry[]
    office: Office
    files: Record<string, { kind: string; mime: string; data: string; time: number }>
  } => ({
    office: emptyOffice(),
    files: {},
    ...(existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : { state: fresh(), entries: [] }),
  })
  const save = (file: ReturnType<typeof read>) => {
    writeFileSync(path + '.tmp', JSON.stringify(file), { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  const existing = read()
  if (
    upgradeForms(existing.state) ||
    !existsSync(path) ||
    !existing.office.signingKey ||
    !JSON.parse(readFileSync(path, 'utf8')).office
  ) {
    existing.office.signingKey ??= emptyOffice().signingKey
    save(existing)
  }
  let queue = Promise.resolve()
  const attempts = new Map<string, { n: number; until: number }>()
  const payments = (office: Office, codes: string[]) => ({
    cancelled: office.cancelled,
    fees: office.fees.filter((f) => codes.includes(f.code)),
  })
  return {
    async part(key) {
      return read().office[key]
    },
    async payments(codes) {
      return payments(read().office, codes)
    },
    async paid(ids) {
      const saved = new Set(read().office.fees.map((f) => enrollment(f.id)))
      return ids.filter((id) => saved.has(id))
    },
    stage(file) {
      return this.write(async (_s, _m, _o, files) => {
        await files.put(file)
        return {}
      })
    },
    async attempt(key, max, seconds) {
      const old = attempts.get(key)
      const now = old && old.until > Date.now() ? old : { n: 0, until: Date.now() + seconds * 1000 }
      now.n++
      attempts.set(key, now)
      return now.n <= max
    },
    async forgive(key) {
      attempts.delete(key)
    },
    async office() {
      return read().office
    },
    async entry(id) {
      return read().entries.find((e) => e.id === id)
    },
    async file(id, kind) {
      const f = read().files[id]
      return f?.kind === kind ? { bytes: Buffer.from(f.data, 'base64'), mime: f.mime } : undefined
    },
    async read() {
      return read().state
    },
    async page(before) {
      return read()
        .entries.filter((e) => !before || e.id < before)
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, pageSize)
    },
    async pulse() {
      const { state, office } = read()
      return { signingKey: office.signingKey, changes: state.changes || 0 }
    },
    async changed(since) {
      const { state, entries: all, office } = read()
      const entries = all
        .filter((e) => (e.seq || 0) > since)
        .sort((a, b) => a.seq! - b.seq!)
        .slice(0, pageSize)
      return {
        state,
        entries,
        office: payments(
          office,
          entries.flatMap((e) => e.feeKeys || []),
        ),
      }
    },
    write(fn) {
      const next = queue.then(async () => {
        const file = read()
        const result = await fn(
          file.state,
          async (ids) => file.entries.filter((e) => students(e).some((id) => ids.includes(id))),
          file.office,
          {
            async put({ id, kind, mime, bytes }) {
              for (const [k, f] of Object.entries(file.files))
                if (f.kind === 'stage' && f.time < Date.now() - 7200000) delete file.files[k]
              file.files[id] = { kind, mime, data: bytes.toString('base64'), time: Date.now() }
            },
            async claim(id) {
              const f = file.files[id]
              if (f?.kind !== 'stage' || f.time < Date.now() - 7200000) return
              f.kind = 'receipt'
              return Buffer.from(f.data, 'base64')
            },
            async remove(id) {
              delete file.files[id]
            },
          },
          async (id) => file.entries.find((e) => e.id === id),
        )
        update(file.state, result)
        if (result.entry) file.entries.push(result.entry)
        if (result.replace) {
          const replacement = result.replace
          file.entries = file.entries.map((e) => (e.id === replacement.id ? replacement : e))
        }
        save(file)
      })
      queue = next.catch(() => {})
      return next
    },
  }
}
