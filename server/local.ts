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
import type { Entry } from '../src/domain.js'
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
  return {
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
      const keys = new Set(entries.flatMap((e) => e.feeKeys || []))
      return {
        state,
        entries,
        office: { ...office, fees: office.fees.filter((f) => keys.has(f.code)) },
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
