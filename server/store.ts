import postgres from 'postgres'
import { randomBytes } from 'node:crypto'
import {
  enrollment,
  split,
  type Config,
  type Entry,
  type Payment,
  type Photo,
} from '../src/domain.js'
import { academicFields, defaults, setTeamSheet, shirtField } from '../src/defaults.js'
import { poolerTls } from './supabase.js'

export type State = {
  config: Config
  revision: number
  counts: Record<string, number>
  formVersion?: number
  // Rises by one with every saved registration, edit, deletion or rule change.
  changes?: number
}
export type Office = {
  signingKey: string
  fees: Payment[]
  photos: Photo[]
  logins: Record<string, string>
  cancelled: string[]
}
export const emptyOffice = (): Office => ({
  signingKey: randomBytes(32).toString('hex'),
  fees: [],
  photos: [],
  logins: {},
  cancelled: [],
})
export type StoredFile = { id: string; kind: 'photo' | 'stage'; mime: string; bytes: Buffer }
export type Payments = Pick<Office, 'fees' | 'cancelled'>
const maxFiles = 350000000
const maxStaged = 80000000
const maxStagedPerSource = 40000000
export type Files = {
  put(file: StoredFile): Promise<void>
  claim(id: string): Promise<Buffer | undefined>
  remove(id: string): Promise<void>
}
export interface Store {
  office(): Promise<Office>
  // Parts of the office record, so public requests never load every payment.
  part<K extends 'photos' | 'logins'>(key: K): Promise<Office[K]>
  payments(codes: string[]): Promise<Payments>
  paid(ids: string[]): Promise<string[]>
  // Saves an upload that a registration can claim. The source identifies the sender's network.
  stage(file: StoredFile, source: string): Promise<void>
  // Counts one attempt and answers whether it is within the limit, across every instance.
  attempt(key: string, max: number, seconds: number): Promise<boolean>
  forgive(key: string): Promise<void>
  entry(id: string): Promise<Entry | undefined>
  file(id: string, kind: 'photo' | 'receipt'): Promise<{ bytes: Buffer; mime: string } | undefined>
  read(): Promise<State>
  page(before: string): Promise<Entry[]>
  // Small enough to ask for every few seconds, unlike the payment records in office().
  pulse(): Promise<{ signingKey: string; changes: number }>
  // Entries written after a change number, oldest change first, with only their own payments.
  changed(since: number): Promise<{
    state: State
    entries: Entry[]
    office: Payments
  }>
  write(
    fn: (
      state: State,
      matching: (ids: string[]) => Promise<Entry[]>,
      office: Office,
      files: Files,
      getEntry: (id: string) => Promise<Entry | undefined>,
    ) => Promise<{ entry?: Entry; config?: Config; replace?: Entry }>,
  ): Promise<void>
}
export const pageSize = 100
const formVersion = 5
export const fresh = (): State => ({ config: defaults, revision: 1, counts: {}, formVersion })
// Apply these fields once so future edits through Sports & rules remain authoritative.
export function upgradeForms(state: State) {
  const renamed = updateCarnivalBrand(state)
  if ((state.formVersion ?? 0) >= formVersion) return renamed
  state.config.committee ??= structuredClone(defaults.committee)
  for (const sport of state.config.sports) {
    if (!sport.fields.some((f) => f.id === 'shirt')) {
      const index = sport.fields.findIndex((f) => f.id === 'section')
      sport.fields.splice(index === -1 ? sport.fields.length : index + 1, 0, shirtField())
    }
    if (state.formVersion === 4) continue
    const profile = sport.fields.find((f) => f.id === 'cricheroes')
    if (profile) {
      profile.label = 'CricHeroes ID'
      profile.required = false
    }
    if (state.formVersion === 3) continue
    if (
      (state.formVersion ?? 0) < 2 &&
      sport.fields.some((f) => f.id === 'year' && f.label === 'Year')
    ) {
      sport.fields = sport.fields.filter((f) => f.id !== 'year')
      sport.rules = sport.rules.filter((r) => r.field !== 'year' && r.condition?.field !== 'year')
    }
    if (!state.formVersion)
      for (const field of academicFields()) {
        const existing = sport.fields.find(
          (f) => f.id === field.id || f.label.toLowerCase() === field.label.toLowerCase(),
        )
        if (existing) {
          // Keep the ID in case a roster rule refers to this question.
          Object.assign(existing, { ...field, id: existing.id })
        } else {
          sport.fields.push(field)
        }
      }
    const branch = sport.fields.find(
      (f) => f.id === 'branch' || f.label.toLowerCase() === 'department',
    )
    if (branch?.kind === 'choice') {
      const options = split(branch.options)
      for (const department of [
        'Production Technology',
        'Industrial Chemistry',
        'Wealth Management',
      ]) {
        if (!options.some((v) => v.toLowerCase() === department.toLowerCase()))
          options.push(department)
      }
      branch.options = options.join(', ')
    }
    const seeded = defaults.sports.find((d) => d.name.toLowerCase() === sport.name.toLowerCase())
    if (!sport.teamSheet) Object.assign(sport, setTeamSheet(sport, seeded?.teamSheet ?? 'standard'))
  }
  state.formVersion = formVersion
  if (!renamed) state.revision++
  return true
}
// Change only the original seeded labels. A customized title or date belongs to the organizer.
export function updateCarnivalBrand(state: State) {
  const config = state.config
  if (config.event !== 'Kaushalya' && config.title !== 'Sports Week 2026') return false
  if (config.event === 'Kaushalya') config.event = defaults.event
  if (config.title === 'Sports Week 2026') config.title = defaults.title
  state.revision++
  return true
}
class Stalled extends Error {
  code = 'STALLED'
}
// A paused serverless instance loses its sockets without being told, and a query sent on one never
// settles. Replace connections that have sat idle and put a limit on every operation.
function connections(connect: () => postgres.Sql, limit: number) {
  let sql = connect()
  let active = 0
  let used = Date.now()
  function replace() {
    const old = sql
    sql = connect()
    old.end({ timeout: 0 }).catch(() => {})
  }
  return async function run<T>(work: (sql: postgres.Sql) => Promise<T>): Promise<T> {
    if (!active && Date.now() - used > 5000) replace()
    const current = sql
    let timer: NodeJS.Timeout | undefined
    active++
    try {
      return await Promise.race([
        work(current),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Stalled('Database timed out')), limit)
        }),
      ])
    } catch (e) {
      if (e instanceof Stalled && sql === current) replace()
      throw e
    } finally {
      clearTimeout(timer)
      active--
      used = Date.now()
    }
  }
}
const disconnected = (e: unknown) =>
  /^(STALLED|CONNECT|ECONN|EPIPE|ETIMEDOUT)/.test(String((e as { code?: string })?.code))
export function database(url: string): Store {
  const target = new URL(url)
  const supavisor = target.hostname.endsWith('.pooler.supabase.com')
  const connect = () =>
    postgres(url, {
      ssl: supavisor ? poolerTls : undefined,
      onnotice: () => {},
      max: 2,
      // Supavisor can return a different backend for every transaction.
      prepare: false,
      idle_timeout: 15,
      connect_timeout: 10,
    })
  // Writes wait for each other's locks, so they must not hold up or time out plain reads.
  const reading = connections(connect, 7000)
  const writing = connections(connect, 25000)
  // Reads are safe to repeat. A write is not, because it may have been saved before the failure.
  const read = <T>(work: (sql: postgres.Sql) => Promise<T>) =>
    reading(work).catch((e) => {
      if (disconnected(e)) return reading(work)
      throw e
    })
  let ready: Promise<void> | undefined
  // Every new instance runs this, so avoid the table locks below once the schema is in place.
  const current = () =>
    read(async (sql) => {
      const [schema] = await sql`
        select count(*)::int as tables from pg_catalog.pg_class
        where relnamespace = to_regnamespace('sports_week') and relkind = 'r' and relrowsecurity
          and relname in ('settings', 'registrations', 'office', 'files', 'limits')`
      if (schema.tables !== 5) return false
      const [row] = await sql`select (coalesce((data->>'formVersion')::int,0) >= ${formVersion}
          and data#>>'{config,event}' <> 'Kaushalya' and data#>>'{config,title}' <> 'Sports Week 2026'
          and exists(select 1 from sports_week.office where id=1)) as latest
        from sports_week.settings where id=1`
      return !!row?.latest
    })
  async function init() {
    if (await current()) return
    await writing((sql) =>
      sql.begin(async (sql) => {
        await sql`select pg_advisory_xact_lock(21043001)`
        await sql`create schema if not exists sports_week`
        await sql`create table if not exists sports_week.office(id integer primary key check(id=1),data jsonb not null)`
        await sql`create table if not exists sports_week.files(id text primary key, kind text not null, mime text not null, bytes bytea not null, created timestamptz not null default now())`
        // Added later: who sent an unclaimed upload, and attempts at passwords.
        await sql`alter table sports_week.files add column if not exists source text`
        await sql`create table if not exists sports_week.limits(key text primary key, n integer not null, until timestamptz not null)`
        await sql`alter table sports_week.limits enable row level security`
        await sql`alter table sports_week.office enable row level security`
        await sql`alter table sports_week.files enable row level security`
        await sql`insert into sports_week.office values(1,${sql.json(emptyOffice())}) on conflict do nothing`
        const [existing] = await sql`
        select count(*)::int as tables, bool_and(relrowsecurity) as secured
        from pg_catalog.pg_class
        where relnamespace = to_regnamespace('sports_week')
          and relname in ('settings', 'registrations') and relkind = 'r'`
        if (existing.tables === 2 && existing.secured) {
          const [row] = await sql`select data from sports_week.settings where id=1
          and (coalesce((data->>'formVersion')::int,0) < ${formVersion} or data#>>'{config,event}'='Kaushalya' or data#>>'{config,title}'='Sports Week 2026') for update`
          if (row && upgradeForms(row.data))
            await sql`update sports_week.settings set data=${JSON.stringify(row.data)}::text::jsonb where id=1`
          return
        }
        if (existing.tables !== 0) throw Error('Incomplete or unprotected sports_week schema')
        // Provision an empty Supabase project once. Never rewrite a live catalog on redeploy.
        await sql`create table sports_week.settings (
        id integer primary key check (id=1), data jsonb not null
      )`
        await sql`create table sports_week.registrations (
        id text primary key,
        students text[] not null,
        data jsonb not null,
        submitted_at timestamptz not null default now(),
        sport text generated always as (data->>'sport') stored,
        division text generated always as (data->>'division') stored,
        team text generated always as (data->>'team') stored,
        captain text generated always as (coalesce(data#>>'{leader,name}',data#>>'{players,0,name}')) stored
      )`
        await sql`create index roster_students on sports_week.registrations using gin(students)`
        await sql`alter table sports_week.settings enable row level security`
        await sql`alter table sports_week.registrations enable row level security`
        await sql`insert into sports_week.settings values (1,${JSON.stringify(fresh())}::text::jsonb)`
      }),
    )
  }
  const setup = () =>
    (ready ??= init().catch((e) => {
      ready = undefined
      throw e
    }))
  const payments = async (sql: postgres.Sql, codes: string[]) =>
    (
      await sql<Payments[]>`
        select data->'cancelled' as cancelled, (
          select coalesce(jsonb_agg(f),'[]') from jsonb_array_elements(data->'fees') f
          where f->>'code' = any(${codes.filter(Boolean)}::text[])
        ) as fees from sports_week.office where id=1`
    )[0]
  return {
    async part(key) {
      await setup()
      return read(
        async (sql) =>
          (await sql`select data->${key}::text as part from sports_week.office where id=1`)[0].part,
      )
    },
    async payments(codes) {
      await setup()
      return read((sql) => payments(sql, codes))
    },
    async paid(ids) {
      await setup()
      return read(async (sql) =>
        (
          await sql`select distinct upper(translate(f->>'id','-/','')) as id
            from sports_week.office, jsonb_array_elements(data->'fees') f
            where upper(translate(f->>'id','-/','')) = any(${ids}::text[])`
        ).map((r) => r.id),
      )
    },
    async stage({ id, mime, bytes }, source) {
      await setup()
      await writing((sql) =>
        sql.begin(async (tx) => {
          await tx`select set_config('lock_timeout','15s',true), pg_advisory_xact_lock(21043002)`
          await tx`delete from sports_week.files where kind='stage' and created < now()-interval '2 hours'`
          // A network that sends too much replaces its own oldest uploads, not anyone else's.
          await tx`delete from sports_week.files where id in (
            select id from (
              select id, sum(octet_length(bytes)) over (order by created desc, id) as kept
              from sports_week.files where kind='stage' and source=${source}
            ) f where kept > ${maxStagedPerSource - bytes.length})`
          const usage = async () =>
            (
              await tx`select coalesce(sum(octet_length(bytes)),0)::int as used,
                coalesce(sum(octet_length(bytes)) filter(where kind='stage'),0)::int as staged from sports_week.files`
            )[0]
          let quota = await usage()
          const excess = Math.max(
            quota.staged + bytes.length - maxStaged,
            quota.used + bytes.length - maxFiles,
          )
          if (excess > 0 && quota.staged) {
            // Make room from whichever network is holding the most.
            await tx`delete from sports_week.files where id in (
              select id from (
                select id, sum(octet_length(bytes)) over (order by created, id) - octet_length(bytes) as freed
                from sports_week.files where kind='stage' and source is not distinct from (
                  select source from sports_week.files where kind='stage'
                  group by source order by sum(octet_length(bytes)) desc limit 1)
              ) f where freed < ${excess})`
            quota = await usage()
          }
          if (quota.used + bytes.length > maxFiles || quota.staged + bytes.length > maxStaged)
            throw new StorageFull()
          await tx`insert into sports_week.files(id,kind,mime,bytes,source) values(${id},'stage',${mime},${bytes},${source})`
        }),
      )
    },
    async attempt(key, max, seconds) {
      await setup()
      return writing(async (sql) => {
        await sql`delete from sports_week.limits where until < now()`
        const [row] = await sql`insert into sports_week.limits as l (key,n,until)
          values(${key},1,now()+make_interval(secs => ${seconds}))
          on conflict(key) do update set n=l.n+1 returning n`
        return row.n <= max
      })
    },
    async forgive(key) {
      await setup()
      await writing((sql) => sql`delete from sports_week.limits where key=${key}`)
    },
    async office() {
      await setup()
      return read(
        async (sql) => (await sql`select data from sports_week.office where id=1`)[0].data,
      )
    },
    async file(id, kind) {
      await setup()
      return read(
        async (sql) =>
          (
            await sql<
              { bytes: Buffer; mime: string }[]
            >`select mime,bytes from sports_week.files where id=${id} and kind=${kind}`
          )[0],
      )
    },
    async entry(id) {
      await setup()
      return read(
        async (sql) =>
          (await sql`select data from sports_week.registrations where id=${id}`)[0]?.data,
      )
    },
    async read() {
      await setup()
      return read(
        async (sql) => (await sql`select data from sports_week.settings where id=1`)[0].data,
      )
    },
    async page(before) {
      await setup()
      return read(async (sql) =>
        (
          await sql`select data from sports_week.registrations where ${before}::text='' or id < ${before} order by id desc limit ${pageSize}`
        ).map((r) => r.data),
      )
    },
    async pulse() {
      await setup()
      return read(
        async (sql) =>
          (
            await sql<{ signingKey: string; changes: number }[]>`
              select o.data->>'signingKey' as "signingKey", coalesce((s.data->>'changes')::int,0) as changes
              from sports_week.office o, sports_week.settings s where o.id=1 and s.id=1`
          )[0],
      )
    },
    async changed(since) {
      await setup()
      return read(async (sql) => {
        // Read the change number first. Anything saved after it is simply sent again next time.
        const [{ data: state }] = await sql`select data from sports_week.settings where id=1`
        const entries: Entry[] = (
          await sql`select data from sports_week.registrations where (data->>'seq')::int > ${since}
            order by (data->>'seq')::int limit ${pageSize}`
        ).map((r) => r.data)
        const codes = entries.flatMap((e) => e.feeKeys || [])
        return { state, entries, office: await payments(sql, codes) }
      })
    },
    async write(fn) {
      await setup()
      await writing((sql) =>
        sql.begin(async (tx) => {
          // Release the locks below if this instance disappears halfway through.
          await tx`select set_config('lock_timeout','15s',true), set_config('idle_in_transaction_session_timeout','20s',true)`
          // Serialize the checks with the write, including when multiple serverless instances are running.
          const state: State = (
            await tx`select data from sports_week.settings where id=1 for update`
          )[0].data
          const office: Office = (
            await tx`select data from sports_week.office where id=1 for update`
          )[0].data
          const old = JSON.stringify(office)
          const result = await fn(
            state,
            async (ids) =>
              (
                await tx`select data from sports_week.registrations where students && ${ids}::text[]`
              ).map((r) => r.data),
            office,
            {
              async put({ id, kind, mime, bytes }) {
                await tx`delete from sports_week.files where kind='stage' and created < now()-interval '2 hours'`
                const [quota] =
                  await tx`select coalesce(sum(octet_length(bytes)),0)::int as used from sports_week.files`
                if (quota.used + bytes.length > maxFiles) throw new StorageFull()
                await tx`insert into sports_week.files(id,kind,mime,bytes) values(${id},${kind},${mime},${bytes})`
              },
              async claim(id) {
                return (
                  await tx`update sports_week.files set kind='receipt' where id=${id} and kind='stage' and created>now()-interval '2 hours' returning bytes`
                )[0]?.bytes
              },
              async remove(id) {
                await tx`delete from sports_week.files where id=${id}`
              },
            },
            async (id) =>
              (await tx`select data from sports_week.registrations where id=${id} for update`)[0]
                ?.data,
          )
          update(state, result)
          if (JSON.stringify(office) !== old)
            await tx`update sports_week.office set data=${JSON.stringify(office)}::text::jsonb where id=1`
          if (result.entry) {
            const e = result.entry
            await tx`insert into sports_week.registrations (id, students, data) values (${e.id},${students(e)}::text[],${JSON.stringify(e)}::text::jsonb)`
          }
          if (result.replace) {
            const e = result.replace
            await tx`update sports_week.registrations set students=${students(e)}::text[], data=${JSON.stringify(e)}::text::jsonb where id=${e.id}`
          }
          if (result.config || result.entry || result.replace || old !== JSON.stringify(office))
            await tx`update sports_week.settings set data=${JSON.stringify(state)}::text::jsonb where id=1`
        }),
      )
    },
  }
}
export class StorageFull extends Error {}
export const students = (e: Entry) => [...e.players, ...e.reserves].map((p) => enrollment(p.id))
export function update(
  s: State,
  { config, entry, replace }: { entry?: Entry; config?: Config; replace?: Entry },
) {
  if (config || entry || replace) s.changes = (s.changes || 0) + 1
  for (const e of [entry, replace]) if (e) e.seq = s.changes
  if (config) {
    s.config = config
    s.revision++
  }
  if (entry) s.counts[entry.sportId] = (s.counts[entry.sportId] || 0) + 1
}
