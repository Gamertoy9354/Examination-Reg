import postgres from 'postgres'
import type { Config, Entry } from '../src/domain.js'
import { defaults } from '../src/defaults.js'

export type State = { config: Config; revision: number; counts: Record<string, number> }
export interface Store {
  read(): Promise<State>
  page(before: string): Promise<Entry[]>
  write(
    fn: (
      state: State,
      matching: (ids: string[]) => Promise<Entry[]>,
    ) => Promise<{ entry?: Entry; config?: Config }>,
  ): Promise<void>
}
export const pageSize = 100
export const fresh = (): State => ({ config: defaults, revision: 1, counts: {} })
export function database(url: string): Store {
  const sql = postgres(url, {
    onnotice: () => {},
    max: 2,
    prepare: false,
    idle_timeout: 15,
    connect_timeout: 10,
  })
  let ready: Promise<void> | undefined
  async function init() {
    await sql.begin(async (sql) => {
      await sql`select pg_advisory_xact_lock(21043001)`
      await sql`create table if not exists sw_settings (id int primary key, data jsonb not null)`
      await sql`create table if not exists sw_entries (id text primary key, students text[] not null, data jsonb not null)`
      await sql`create index if not exists sw_students on sw_entries using gin(students)`
      await sql`insert into sw_settings values (1,${JSON.stringify(fresh())}::text::jsonb) on conflict do nothing`
    })
  }
  const setup = () =>
    (ready ??= init().catch((e) => {
      ready = undefined
      throw e
    }))
  return {
    async read() {
      await setup()
      return (await sql`select data from sw_settings where id=1`)[0].data
    },
    async page(before) {
      await setup()
      return (
        await sql`select data from sw_entries where ${before}::text='' or id < ${before} order by id desc limit ${pageSize}`
      ).map((r) => r.data)
    },
    async write(fn) {
      await setup()
      await sql.begin(async (tx) => {
        // Serialize the checks with the write, including when multiple serverless instances are running.
        const state: State = (await tx`select data from sw_settings where id=1 for update`)[0].data
        const result = await fn(state, async (ids) =>
          (await tx`select data from sw_entries where students && ${ids}::text[]`).map(
            (r) => r.data,
          ),
        )
        if (result.entry) {
          const e = result.entry
          await tx`insert into sw_entries values (${e.id},${students(e)}::text[],${JSON.stringify(e)}::text::jsonb)`
        }
        update(state, result)
        await tx`update sw_settings set data=${JSON.stringify(state)}::text::jsonb where id=1`
      })
    },
  }
}
export const students = (e: Entry) => [...e.players, ...e.reserves].map((p) => p.id)
export function update(s: State, { config, entry }: { entry?: Entry; config?: Config }) {
  if (config) {
    s.config = config
    s.revision++
  }
  if (entry) s.counts[entry.sportId] = (s.counts[entry.sportId] || 0) + 1
}
