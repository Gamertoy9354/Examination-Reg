import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Alert, Art, Input, Select, Toggle } from './common'
import { artwork, setTeamSheet } from './defaults'
import {
  configProblem,
  configSchema,
  operators,
  split,
  type Sport,
  type Config,
  type Field,
  type Rule,
} from './domain'

type Props = { config: Config; save: (config: Config) => Promise<void>; cancel: () => void }
function Num({
  label,
  n,
  set,
  cap = 60,
  min = 0,
}: {
  label: string
  n: number
  set: (v: number) => void
  cap?: number
  min?: number
}) {
  return (
    <Input
      label={label}
      value={Number.isNaN(n) ? '' : String(n)}
      set={(v) => set(v === '' ? NaN : Number(v))}
      type="number"
      min={min}
      max={cap}
      required
    />
  )
}
function Fields({ s, patch }: { s: Sport; patch: (p: Partial<Sport>) => void }) {
  function edit(i: number, p: Partial<Field>) {
    patch({ fields: s.fields.map((v, j) => (i === j ? { ...v, ...p } : v)) })
  }
  return (
    <section className="panel">
      <h3>Form fields</h3>
      <p>
        Every person has a name and enrollment number. Ask additional questions once per entry or
        for each person.
      </p>
      {s.fields.map((f, i) => (
        <div className="item" key={f.id}>
          <div className="grid">
            <Input
              label="Question"
              required
              maxLength={60}
              value={f.label}
              set={(label) => edit(i, { label })}
            />
            <Select
              label="Ask"
              value={f.scope}
              options={{ member: 'Every person', entry: 'Once per entry' }}
              set={(scope) => edit(i, { scope: scope as Field['scope'] })}
            />
            <Select
              label="Answer type"
              value={f.kind}
              options={{
                text: 'Short text',
                choice: 'Dropdown',
                number: 'Number',
                email: 'Email',
                tel: 'Phone',
              }}
              set={(kind) => edit(i, { kind: kind as Field['kind'] })}
            />
            {f.kind === 'choice' && (
              <Input
                required
                label="Choices, separated by commas"
                maxLength={1000}
                value={f.options}
                set={(options) => edit(i, { options })}
              />
            )}
          </div>
          <div className="between">
            <Toggle label="Required" value={f.required} set={(required) => edit(i, { required })} />
            <button
              type="button"
              className="danger"
              onClick={() => patch({ fields: s.fields.filter((v) => v !== f) })}
            >
              <Trash2 size={16} />
              Remove field
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() =>
          patch({
            fields: [
              ...s.fields,
              {
                id: crypto.randomUUID(),
                label: '',
                kind: 'text',
                scope: 'member',
                required: true,
                options: '',
              },
            ],
          })
        }
      >
        <Plus size={16} />
        Add field
      </button>
    </section>
  )
}
function Rules({ s, patch }: { s: Sport; patch: (p: Partial<Sport>) => void }) {
  const choices = s.fields.filter((f) => f.scope === 'member')
  const triggers = s.fields.filter((f) => f.scope === 'entry')
  function edit(i: number, p: Partial<Rule>) {
    patch({ rules: s.rules.map((v, j) => (i === j ? { ...v, ...p } : v)) })
  }
  return (
    <section className="panel">
      <h3>Roster rules</h3>
      <p>
        All applicable rules must pass. For example, add a Gender dropdown above, then require at
        least 2 starters with Gender equal to Girls in a mixed category. Everyone includes reserves
        and excludes a non-playing captain.
      </p>
      {s.rules.map((r, i) => {
        const field = choices.find((f) => f.id === r.field)
        const compare = ['min', 'max', 'exact'].includes(r.op)
        const opts = split(s.divisions)
        const trigger = triggers.find((f) => f.id === r.condition?.field)
        const then = (value: string) => edit(i, { condition: { field: r.condition!.field, value } })
        return (
          <div className="item" key={i}>
            <div className="grid">
              <Select
                label="Apply this rule"
                value={r.condition?.field || ''}
                options={{
                  '': 'Regardless of entry answers',
                  ...Object.fromEntries(triggers.map((f) => [f.id, 'If ' + f.label + ' equals…'])),
                }}
                set={(field) => edit(i, { condition: field ? { field, value: '' } : undefined })}
              />
              {r.condition &&
                (trigger?.kind === 'choice' ? (
                  <Select
                    required
                    label="Trigger answer"
                    options={split(trigger.options)}
                    value={r.condition.value}
                    set={then}
                  />
                ) : (
                  <Input required label="Trigger answer" value={r.condition.value} set={then} />
                ))}
              <Select
                label="Apply in"
                options={{ '': 'All categories', ...Object.fromEntries(opts.map((v) => [v, v])) }}
                value={r.division}
                set={(division) => edit(i, { division })}
              />
              <Select
                label="Check"
                options={{
                  everyone: 'Everyone',
                  starters: 'Starting players',
                  reserves: 'Reserves',
                  leader: 'Captain / participant',
                }}
                value={r.group}
                set={(v) => edit(i, { group: v as Rule['group'] })}
              />
              <Select
                label="Member field"
                required
                value={field?.id || ''}
                options={{
                  '': 'Choose field',
                  ...Object.fromEntries(choices.map((f) => [f.id, f.label])),
                }}
                set={(v) => edit(i, { field: v, value: '' })}
              />
              <Select
                label="Condition"
                options={operators}
                value={r.op}
                set={(op) => edit(i, { op: op as Rule['op'] })}
              />
              {compare && (
                <Num label="Number of players" n={r.n} cap={120} set={(n) => edit(i, { n })} />
              )}
              {!['same', 'unique'].includes(r.op) &&
                (field?.kind === 'choice' && !['gte', 'lte'].includes(r.op) ? (
                  <Select
                    label="Matching answer"
                    options={split(field.options)}
                    required
                    value={r.value}
                    set={(value) => edit(i, { value })}
                  />
                ) : (
                  <Input
                    label="Comparison value"
                    required
                    maxLength={100}
                    value={r.value}
                    set={(value) => edit(i, { value })}
                  />
                ))}
            </div>
            <button
              type="button"
              className="danger"
              onClick={() => patch({ rules: s.rules.filter((v) => v !== r) })}
            >
              <Trash2 size={16} />
              Remove rule
            </button>
          </div>
        )
      })}
      <button
        type="button"
        className="secondary"
        disabled={!choices.length}
        onClick={() =>
          patch({
            rules: [
              ...s.rules,
              {
                field: choices[0].id,
                group: 'everyone',
                division: '',
                op: 'same',
                value: '',
                n: 1,
              },
            ],
          })
        }
      >
        <Plus size={16} />
        Add rule
      </button>
    </section>
  )
}
export function Editor({ config, initial, save, cancel }: { initial?: Sport } & Props) {
  const [s, change] = useState(initial!)
  const [c, set] = useState(config)
  const setCommittee = (committee: Config['committee']) => set({ ...c, committee })
  const [error, fail] = useState(''),
    [busy, working] = useState(false)
  const patch = (p: Partial<Sport>) => change({ ...s, ...p })
  const existing = s && config.sports.some((x) => x.id === s.id)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = configSchema.safeParse(
      s
        ? {
            ...c,
            sports: existing ? c.sports.map((v) => (v.id === s.id ? s : v)) : [...c.sports, s],
          }
        : c,
    )
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      fail(issue.path.join(' / ') + ' — ' + issue.message)
      return
    }
    const problem = configProblem(parsed.data)
    if (problem) {
      fail(problem)
      return
    }
    working(true)
    try {
      await save(parsed.data)
    } catch (err) {
      fail((err as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <form className="narrow editor" onSubmit={submit}>
      <div className="between">
        <h2>{!s ? 'Event settings' : existing ? 'Edit sport' : 'Add sport'}</h2>
        <button type="button" className="secondary" onClick={cancel}>
          Cancel
        </button>
      </div>
      {s ? (
        <>
          <section className="panel stack">
            <div className="grid">
              <Input
                label="Sport name"
                required
                value={s.name}
                set={(name) => patch({ name })}
                maxLength={60}
              />
              <Input
                label="Sport type"
                required
                value={s.category}
                set={(category) => patch({ category })}
                maxLength={60}
              />
              <Select
                label="Illustration"
                options={Object.fromEntries(artwork.map((v, i) => [i, v]))}
                value={String(s.art)}
                set={(v) => patch({ art: +v })}
              />
              <Art i={s.art} />
              <Select
                label="Team PDF format"
                value={s.teamSheet}
                options={{
                  standard: 'Registration record',
                  cricket: 'Cricket with CricHeroes',
                  outdoor: 'Outdoor team list',
                }}
                set={(v) => change(setTeamSheet(s, v as Sport['teamSheet']))}
              />
              <Input
                label="Categories, separated by commas"
                required
                value={s.divisions}
                set={(divisions) => patch({ divisions })}
                maxLength={300}
              />
              <Num
                label="Entry limit (0 for unlimited)"
                cap={100000}
                n={s.limit}
                set={(limit) => patch({ limit })}
              />
            </div>
            <label>
              Instructions for students
              <textarea
                rows={3}
                maxLength={1000}
                value={s.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </label>
            <Toggle label="Accept registrations" value={s.open} set={(open) => patch({ open })} />
            <Toggle
              label="Hide from catalog and preserve past registrations"
              value={s.hidden}
              set={(hidden) => patch({ hidden })}
            />
          </section>
          <section className="panel stack">
            <h3>Team formation</h3>
            <p>
              Use 1 starting player and 0 reserves for an individual event. Set minimum and maximum
              equal for fixed sizes.
            </p>
            <div className="grid">
              {(['min', 'max', 'rmin', 'rmax'] as const).map((k, i) => (
                <Num
                  key={k}
                  label={
                    [
                      'Minimum starters',
                      'Maximum starters',
                      'Minimum reserves',
                      'Maximum reserves',
                    ][i]
                  }
                  min={i < 2 ? 1 : 0}
                  n={s[k]}
                  set={(v) => patch({ [k]: v })}
                />
              ))}
            </div>
            <Toggle
              label="Captain is separate from the playing roster"
              value={s.separate}
              set={(separate) => patch({ separate })}
            />
            <Toggle
              label="Require a team name"
              value={s.teamName}
              set={(teamName) => patch({ teamName })}
            />
            <Toggle
              label="Limit each player to one roster in this sport"
              value={s.unique}
              set={(unique) => patch({ unique })}
            />
          </section>
          <Fields s={s} patch={patch} />
          <Rules s={s} patch={patch} />
        </>
      ) : (
        <section className="panel stack">
          <div className="grid">
            <Input
              label="College"
              required
              value={c.college}
              set={(college) => set({ ...c, college })}
              maxLength={60}
            />
            <Input
              label="Event name"
              required
              value={c.event}
              set={(event) => set({ ...c, event })}
              maxLength={60}
            />
            <Input
              label="Banner title"
              required
              value={c.title}
              set={(title) => set({ ...c, title })}
              maxLength={60}
            />
            <Input
              label="Tournament dates"
              value={c.dates}
              set={(dates) => set({ ...c, dates })}
              maxLength={80}
            />
            <Input
              label="Registration deadline (IST)"
              type="datetime-local"
              value={c.deadline}
              set={(deadline) => set({ ...c, deadline })}
            />
            <Num
              label="Sports per student (0 for unlimited)"
              n={c.maxSports}
              cap={200}
              set={(maxSports) => set({ ...c, maxSports })}
            />
          </div>
          <Toggle
            label="Open registration across the event"
            value={c.open}
            set={(open) => set({ ...c, open })}
          />
          <label>
            Registration guidelines
            <textarea
              rows={6}
              value={c.instructions}
              maxLength={1500}
              onChange={(e) => set({ ...c, instructions: e.target.value })}
            />
          </label>
          <h3>Organizing Committee</h3>
          <p>Names and roles appear on the homepage, in the guidelines and on report covers.</p>
          {c.committee.map((member, i) => (
            <div className="committee-edit" key={i}>
              <div className="grid">
                <Input
                  label="Member name"
                  required
                  maxLength={60}
                  value={member.name}
                  set={(name) =>
                    setCommittee(c.committee.map((m, j) => (i === j ? { ...m, name } : m)))
                  }
                />
                <Input
                  label="Role"
                  required
                  maxLength={100}
                  value={member.role}
                  set={(role) =>
                    setCommittee(c.committee.map((m, j) => (i === j ? { ...m, role } : m)))
                  }
                />
              </div>
              <button
                type="button"
                className="danger"
                aria-label={'Remove ' + (member.name || 'member ' + (i + 1))}
                onClick={() => setCommittee(c.committee.filter((_, j) => i !== j))}
              >
                <Trash2 size={16} /> Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={c.committee.length >= 50}
            onClick={() => setCommittee([...c.committee, { name: '', role: '' }])}
          >
            <Plus size={16} /> Add member
          </button>
        </section>
      )}
      <Alert message={error} />
      <div className="actions">
        <button type="button" className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}
