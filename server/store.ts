import postgres from 'postgres'
import { split, type Config, type Entry } from '../src/domain.js'
import { academicFields, defaults, setTeamSheet } from '../src/defaults.js'
import { poolerTls } from './supabase.js'

export type State = {
  config: Config
  revision: number
  counts: Record<string, number>
  formVersion?: number
}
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
const formVersion = 3
export const fresh = (): State => ({ config: defaults, revision: 1, counts: {}, formVersion })
// Apply these fields once so future edits through Sports & rules remain authoritative.
export function upgradeForms(state: State) {
  const renamed = updateCarnivalBrand(state)
  if ((state.formVersion ?? 0) >= formVersion) return renamed
  state.config.committee ??= structuredClone(defaults.committee)
  for (const sport of state.config.sports) {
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
export function database(url: string): Store {
  const target = new URL(url)
  const supavisor = target.hostname.endsWith('.pooler.supabase.com')
  const sql = postgres(url, {
    ssl: supavisor ? poolerTls : undefined,
    onnotice: () => {},
    max: 2,
    // Supavisor can return a different backend for every transaction.
    prepare: false,
    idle_timeout: 15,
    connect_timeout: 10,
  })
  let ready: Promise<void> | undefined
  async function init() {
    await sql.begin(async (sql) => {
      await sql`select pg_advisory_xact_lock(21043001)`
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
      await sql`create schema if not exists sports_week`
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
      return (await sql`select data from sports_week.settings where id=1`)[0].data
    },
    async page(before) {
      await setup()
      return (
        await sql`select data from sports_week.registrations where ${before}::text='' or id < ${before} order by id desc limit ${pageSize}`
      ).map((r) => r.data)
    },
    async write(fn) {
      await setup()
      await sql.begin(async (tx) => {
        // Serialize the checks with the write, including when multiple serverless instances are running.
        const state: State = (
          await tx`select data from sports_week.settings where id=1 for update`
        )[0].data
        const result = await fn(state, async (ids) =>
          (
            await tx`select data from sports_week.registrations where students && ${ids}::text[]`
          ).map((r) => r.data),
        )
        if (result.entry) {
          const e = result.entry
          await tx`insert into sports_week.registrations (id, students, data) values (${e.id},${students(e)}::text[],${JSON.stringify(e)}::text::jsonb)`
        }
        update(state, result)
        await tx`update sports_week.settings set data=${JSON.stringify(state)}::text::jsonb where id=1`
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
