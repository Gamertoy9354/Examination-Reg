import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import {
  fresh,
  pageSize,
  students,
  update,
  updateCarnivalBrand,
  type Store,
  type State,
} from './store.js'
import type { Entry } from '../src/domain.js'
// Dev-only, single-process persistence outside Vite's web root.
export function localStore(dir = join(homedir(), '.kaushalya-dev')): Store {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'registrations.json')
  const read = (): { state: State; entries: Entry[] } =>
    existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { state: fresh(), entries: [] }
  const save = (file: ReturnType<typeof read>) => {
    writeFileSync(path + '.tmp', JSON.stringify(file), { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  const existing = read()
  if (updateCarnivalBrand(existing.state)) save(existing)
  let queue = Promise.resolve()
  return {
    async read() {
      return read().state
    },
    async page(before) {
      return read()
        .entries.filter((e) => !before || e.id < before)
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, pageSize)
    },
    write(fn) {
      const next = queue.then(async () => {
        const file = read()
        const result = await fn(file.state, async (ids) =>
          file.entries.filter((e) => students(e).some((id) => ids.includes(id))),
        )
        update(file.state, result)
        if (result.entry) file.entries.push(result.entry)
        save(file)
      })
      queue = next.catch(() => {})
      return next
    },
  }
}
