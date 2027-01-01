import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, Trash2 } from 'lucide-react'
import { Alert, Art, Back, Input, Select, request } from './common'
import {
  FeeNotice,
  ReceiptInput,
  SavedReceipt,
  proofKey,
  proofsFor,
  type Evidence,
} from './Payments'
import { SportGallery } from './Photos'
import {
  closed,
  customShirt,
  describe,
  draftSchema,
  enrollment,
  exempt,
  individual,
  leader,
  participants,
  problem,
  shirtText,
  size,
  split,
  usesTeamSheet,
  when,
  type Catalog,
  type Draft,
  type Entry,
  type Field,
  type Person,
  type Sport,
  type Values,
} from './domain'
const blank = (): Person => ({ name: '', id: '', extra: {} })
function Questions({
  fields,
  values,
  set,
}: {
  fields: Field[]
  values: Values
  set: (a: Values) => void
}) {
  return fields.map((f) => {
    const props = {
      key: f.id,
      label: f.label,
      required: f.required,
      value: values[f.id] || '',
      set: (v: string) => set({ ...values, [f.id]: v }),
    }
    const { key, ...input } = props
    if (customShirt(f)) {
      const other = input.value.startsWith('Other:') || input.value === 'Other'
      return (
        <Fragment key={key}>
          <Select
            {...input}
            options={split(f.options)}
            value={other ? 'Other' : input.value}
            set={(v) => input.set(v === 'Other' ? 'Other:' : v)}
          />
          {other && (
            <Input
              label="Specify your T-shirt size"
              required
              value={input.value.slice(6)}
              set={(v) => input.set('Other:' + v)}
              maxLength={30}
              placeholder="e.g. 3XL"
            />
          )}
        </Fragment>
      )
    }
    return f.kind === 'choice' ? (
      <Select key={key} {...input} options={split(f.options)} />
    ) : (
      <Input key={key} {...input} type={f.kind} />
    )
  })
}
export function Summary({
  e,
  teamList,
  evidence,
  paid,
}: {
  e: Entry
  teamList?: boolean
  evidence?: Evidence
  paid?: Set<string>
}) {
  const show = (values: Values) =>
    Object.entries(values)
      .filter(([, v]) => v)
      .map(([k, v]) => (
        <span key={k}>
          {e.labels[k]} · {k === 'shirt' ? shirtText(v) : v}
        </span>
      ))
  const person = (p: Person, role: string) => (
    <div className="list-item" key={p.id}>
      <div>
        <b>
          {p.name} · {p.id}
        </b>
        <div className="values">{show(p.extra)}</div>
        {evidence && !exempt(p) && (
          <small className="proof-label">
            ERP receipt ·{' '}
            {paid?.has(enrollment(p.id))
              ? 'Already saved from an earlier registration'
              : typeof evidence[proofKey(p)] === 'string'
                ? 'Private payment code entered'
                : (evidence[proofKey(p)] as File)?.name}
          </small>
        )}
      </div>
      <small>{role}</small>
    </div>
  )
  return (
    <div className="panel">
      <h3>{e.team || leader(e).name}</h3>
      <p>
        {e.sport} · {e.division}
        {e.created ? ' · ' + when(e.created) + ' IST' : ''}
      </p>
      <div className="values">{show(e.answers)}</div>
      {e.leader && person(e.leader, 'Captain')}
      {e.players.map((p, i) =>
        person(
          p,
          i === 0 && !e.leader
            ? e.players.length === 1 && !e.reserves.length
              ? 'Participant'
              : 'Captain'
            : teamList && i === (e.leader ? 0 : 1)
              ? 'Vice-captain'
              : 'Player ' + (i + 1),
        ),
      )}
      {e.reserves.map((p, i) => person(p, 'Reserve ' + (i + 1)))}
    </div>
  )
}
type EditRegistration = {
  entry: Entry
  cancel: () => void
  saved: (access?: string) => Promise<void>
}

function editableDraft(entry: Entry, sport: Sport): Draft {
  function answers(values: Values, scope: Field['scope']) {
    const selected: Values = {}
    for (const field of sport.fields.filter((f) => f.scope === scope)) {
      const value = values[field.id]
      if (value)
        selected[field.id] =
          customShirt(field) && !split(field.options).includes(value)
            ? 'Other:' + shirtText(value)
            : value
    }
    return selected
  }
  const person = (p: Person): Person => ({ ...p, extra: answers(p.extra, 'member') })
  const players = entry.players.map(person)
  if (entry.leader) players.unshift(person(entry.leader))
  const leader = sport.separate ? players.shift() : undefined
  const reserves = entry.reserves.map(person)
  while (players.length < sport.min) players.push(blank())
  while (reserves.length < sport.rmin) reserves.push(blank())
  return {
    sportId: sport.id,
    team: entry.team,
    division: entry.division,
    answers: answers(entry.answers, 'entry'),
    leader,
    players,
    reserves,
  }
}

export function Registration({
  data,
  s,
  edit,
}: {
  data: Catalog
  s: Sport
  edit?: EditRegistration
}) {
  const c = data.config
  const teamList = usesTeamSheet(s)
  const solo = individual(s),
    divisions = split(s.divisions),
    member = s.fields.filter((f) => f.scope === 'member')
  const retained = new Map(edit?.entry.fees?.map((f) => [enrollment(f.id), f]))
  const [d, set] = useState<Draft>(() =>
    edit
      ? editableDraft(edit.entry, s)
      : {
          team: '',
          sportId: s.id,
          division: divisions.length === 1 ? divisions[0] : '',
          answers: {},
          players: Array.from({ length: s.min }, blank),
          reserves: Array.from({ length: s.rmin }, blank),
          leader: s.separate ? blank() : undefined,
        },
  )
  const [step, move] = useState(0),
    [busy, work] = useState(false),
    [error, fail] = useState(''),
    [evidence, attach] = useState<Evidence>({}),
    [progress, report] = useState(''),
    [paste, type] = useState(''),
    [paid, setPaid] = useState<Set<string>>(new Set())
  const checked = useRef(new Set<string>())
  const ids = [...new Set(participants(d).map((p) => enrollment(p.id.trim())))].filter(Boolean)
  // Look up receipts from earlier registrations. If this fails the student can still upload one.
  useEffect(() => {
    const unknown = ids.filter((id) => !checked.current.has(id))
    if (!unknown.length) return
    const timer = setTimeout(() => {
      request<{ saved: string[] }>('savedReceipts', { ids: unknown })
        .then(({ saved }) => {
          for (const id of unknown) checked.current.add(id)
          if (saved.length) setPaid((old) => new Set([...old, ...saved]))
        })
        .catch(() => {})
    }, 350)
    return () => clearTimeout(timer)
  }, [ids.join()])
  const steps = solo ? ['Details', 'Review'] : ['Captain', 'Roster', 'Review']
  const review = step === steps.length - 1
  const paying = participants(d).filter((p) => !exempt(p)).length
  const reason = !edit && closed(c, s, data.counts[s.id])
  const patch = (p: Partial<Draft>) => set({ ...d, ...p })
  function go(i: number) {
    move(i)
    fail('')
    window.scrollTo(0, 0)
  }
  async function next(e: FormEvent) {
    e.preventDefault()
    if (!edit && !solo && !step) {
      const captain = leader(d)
      if (
        !exempt(captain) &&
        !paid.has(enrollment(captain.id.trim())) &&
        !evidence[proofKey(captain)]
      ) {
        fail('Enter the captain’s enrollment number and attach their receipt.')
        return
      }
      go(1)
      return
    }
    const parsed = draftSchema.safeParse(d)
    if (!parsed.success) {
      fail(
        'Check names and enrollment numbers. Use letters, digits, hyphens or slashes for enrollment numbers.',
      )
      return
    }
    const issue = problem(s, parsed.data)
    if (issue) {
      fail(issue)
      return
    }
    if (!edit && !review) {
      set(parsed.data)
      go(step + 1)
      return
    }
    work(true)
    try {
      const proofs = await proofsFor(
        parsed.data,
        evidence,
        report,
        new Set([...retained.keys(), ...paid]),
      )
      report('Submitting…')
      if (edit) {
        const { newAccess } = await request<{ newAccess?: string }>('editEntry', {
          id: edit.entry.id,
          version: edit.entry.version ?? 0,
          draft: parsed.data,
          revision: data.revision,
          proofs,
        })
        await edit.saved(newAccess)
        return
      }
      const result = await request<Entry>('register', { draft: d, revision: data.revision, proofs })
      location.hash = 'status/' + result.id + '/' + result.access
      window.scrollTo(0, 0)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  function fields(p: Person, update: (p: Person) => void) {
    const saved = retained.get(enrollment(p.id.trim()))
    return (
      <>
        <div className="grid">
          <Input
            required
            maxLength={90}
            label="Full name"
            value={p.name}
            set={(name) => update({ ...p, name })}
          />
          <Input
            required
            maxLength={40}
            label={teamList ? 'Enrollment number (PEN)' : 'Enrollment number'}
            value={p.id}
            set={(id) => update({ ...p, id })}
          />
          <Questions fields={member} values={p.extra} set={(extra) => update({ ...p, extra })} />
        </div>
        {saved ? (
          <div className="member-proof">
            Saved ERP receipt · {saved.name} · {saved.id} · {saved.status}
          </div>
        ) : (
          (!solo || edit) &&
          !exempt(p) &&
          (paid.has(enrollment(p.id.trim())) ? (
            <SavedReceipt />
          ) : (
            <ReceiptInput key={proofKey(p)} person={p} values={evidence} set={attach} />
          ))
        )}
      </>
    )
  }
  function group(k: 'players' | 'reserves', min: number, max: number) {
    const people = d[k],
      start = k === 'players' && !s.separate ? 1 : 0,
      role = k === 'players' ? 'Player' : 'Reserve'
    if (max <= start && people.length <= start) return null
    return (
      <>
        {people.map((p, i) =>
          i < start ? null : (
            <section className="panel" key={k + i}>
              <div className="between">
                <h3>
                  {role} {i + 1}
                  {teamList && k === 'players' && i === start && ' · Vice-captain'}
                </h3>
                {people.length > min && (
                  <button
                    type="button"
                    className="danger"
                    aria-label={'Remove ' + role + ' ' + (i + 1)}
                    onClick={() => patch({ [k]: people.filter((_, j) => i !== j) })}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
              {fields(p, (v) => patch({ [k]: people.map((a, j) => (i === j ? v : a)) }))}
            </section>
          ),
        )}
        {people.length < max && (
          <button
            type="button"
            className="secondary"
            onClick={() => patch({ [k]: [...people, blank()] })}
          >
            <Plus size={16} />
            Add {role.toLowerCase()}
          </button>
        )}
      </>
    )
  }
  function fill() {
    const rows = paste
      .trim()
      .split(/\r?\n/)
      .map((row) => row.split('\t').map((v) => v.trim()))
    const start = s.separate ? 0 : 1
    if (
      rows.length > d.players.length - start + d.reserves.length ||
      rows.some((a) => a.length < 2 || a.length > member.length + 2)
    ) {
      fail('Check the pasted columns and add enough roster slots first.')
      return
    }
    const people = [...d.players, ...d.reserves]
    for (const [i, row] of rows.entries()) {
      for (const [j, field] of member.entries()) {
        const raw = row[j + 2]
        if (!raw || field.kind !== 'choice') continue
        const match = split(field.options).find(
          (option) => option.toLowerCase() === raw.toLowerCase(),
        )
        if (customShirt(field) && (!match || match === 'Other')) {
          const size = raw.replace(/^other\s*:?\s*/i, '').trim()
          row[j + 2] = 'Other:' + size
          continue
        }
        if (!match) {
          fail('Row ' + (i + 1) + ' — “' + raw + '” is not a valid ' + field.label + ' choice.')
          return
        }
        row[j + 2] = match
      }
    }
    rows.forEach(([name, id, ...values], i) => {
      people[i + start] = {
        name,
        id,
        extra: Object.fromEntries(member.map((f, j) => [f.id, values[j] || ''])),
      }
    })
    patch({ players: people.slice(0, d.players.length), reserves: people.slice(d.players.length) })
    type('')
    fail('')
  }
  const intro = (
    <div className="panel intro">
      <Art i={s.art} />
      <div>
        <small>
          {s.category} · {divisions.join(' & ')}
        </small>
        <h2>{s.name}</h2>
        <b>{size(s)}</b>
      </div>
    </div>
  )
  return (
    <div className="narrow">
      {edit ? (
        <>
          <button className="secondary" disabled={busy} onClick={edit.cancel}>
            Cancel editing
          </button>
          <h2>Edit registration</h2>
          <p>Reference · {edit.entry.id}</p>
          <p className="hint">
            Payments stay with their enrollment numbers. Verify name corrections against ERP. A new
            enrollment needs its own receipt or payment code. Changing the captain or individual
            enrollment replaces the private status link.
          </p>
        </>
      ) : (
        <Back />
      )}
      {!edit && step === 0 ? <SportGallery sport={s}>{intro}</SportGallery> : intro}
      {!edit && (
        <div className="hint stack">
          {!solo && (
            <b>
              {s.separate
                ? 'Captain is separate from the playing roster.'
                : 'The captain counts as player 1.'}{' '}
              Only the captain submits the team.
            </b>
          )}
          {teamList && (
            <span>
              Enter the vice-captain first after the captain. They appear on row 2 of the printed
              team list.
            </span>
          )}
          {s.notes && <span className="notes">{s.notes}</span>}
          {s.unique && <span>One entry per student for this sport.</span>}
          {!!c.maxSports && <span>Maximum sports per student · {c.maxSports}</span>}
          {s.rules.map((r, i) => (
            <span key={i}>{describe(s, r)}</span>
          ))}
          {c.deadline && <b>Register by {when(c.deadline + '+05:30')} IST</b>}
        </div>
      )}
      {!edit && !!paying && <FeeNotice />}
      {reason ? (
        <Alert message={reason} />
      ) : (
        <form onSubmit={next}>
          {!edit && (
            <div className="steps">
              {steps.map((name, i) => (
                <button
                  type="button"
                  key={name}
                  disabled={i >= step || busy}
                  onClick={() => go(i)}
                  className={i === step ? 'current' : ''}
                >
                  {i + 1}. {name}
                </button>
              ))}
            </div>
          )}
          {step === 0 ? (
            <>
              <section className="panel">
                <h3>Registration details</h3>
                <div className="grid">
                  <Select
                    required
                    label="Category"
                    value={d.division}
                    set={(division) => patch({ division })}
                    options={divisions}
                  />
                  {s.teamName && (
                    <Input
                      required
                      label="Team name"
                      placeholder="e.g. Mech 24 A"
                      maxLength={90}
                      value={d.team}
                      set={(team) => patch({ team })}
                    />
                  )}
                  <Questions
                    fields={s.fields.filter((f) => f.scope === 'entry')}
                    values={d.answers}
                    set={(answers) => patch({ answers })}
                  />
                </div>
              </section>
              <section className="panel">
                <h3>{solo ? 'Participant' : 'Captain'} details</h3>
                {fields(leader(d), (v) =>
                  patch(s.separate ? { leader: v } : { players: [v, ...d.players.slice(1)] }),
                )}
              </section>
              {edit && !solo && (
                <>
                  {group('players', s.min, s.max)}
                  {group('reserves', s.rmin, s.rmax)}
                </>
              )}
            </>
          ) : review ? (
            <>
              <Summary
                evidence={solo ? undefined : evidence}
                paid={paid}
                teamList={teamList}
                e={{
                  ...d,
                  created: '',
                  id: '',
                  sport: s.name,
                  category: s.category,
                  notes: s.notes,
                  labels: Object.fromEntries(s.fields.map((f) => [f.id, f.label])),
                }}
              />
              {!paying ? null : solo ? (
                paid.has(enrollment(leader(d).id)) ? (
                  <SavedReceipt />
                ) : (
                  <ReceiptInput
                    key={proofKey(leader(d))}
                    person={leader(d)}
                    values={evidence}
                    set={attach}
                  />
                )
              ) : (
                <p className="hint">
                  {paying} individual payment{paying === 1 ? '' : 's'} · Receipts are saved
                  privately on submission. To change a receipt, return to Captain or Roster.
                </p>
              )}
              <p className="notes">{c.instructions}</p>
              <label className="check">
                <input type="checkbox" required />I confirm the details are accurate and I have
                permission to submit them.
              </label>
            </>
          ) : (
            <>
              <details className="panel">
                <summary>Paste roster from a spreadsheet</summary>
                <p>
                  Paste tab-separated rows without headings, starting with{' '}
                  {s.separate ? 'player 1' : 'player 2'}. Fill players first, then reserves. Add
                  optional slots below before pasting. Columns in order
                </p>
                <b>{['Name', 'Enrollment number', ...member.map((f) => f.label)].join(' / ')}</b>
                <p>Use the full department name and the choices shown in the dropdowns.</p>
                {member.some(customShirt) && (
                  <p>
                    For a custom T-shirt size, paste the size directly in that column, for example
                    3XL.
                  </p>
                )}
                <textarea
                  aria-label="Roster rows"
                  rows={4}
                  value={paste}
                  onChange={(e) => type(e.target.value)}
                />
                <button type="button" className="secondary" onClick={fill}>
                  Fill roster
                </button>
                <Alert message={error} />
              </details>
              {group('players', s.min, s.max)}
              {group('reserves', s.rmin, s.rmax)}
            </>
          )}
          <Alert message={error} />
          <div className="actions">
            {edit && (
              <button type="button" className="secondary" disabled={busy} onClick={edit.cancel}>
                Cancel
              </button>
            )}
            {step > 0 && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => go(step - 1)}
              >
                Back
              </button>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? progress || 'Submitting…'
                : edit
                  ? 'Save registration'
                  : review
                    ? 'Submit registration'
                    : step === 0 && !solo
                      ? 'Continue to roster'
                      : 'Review entry'}
              <ArrowRight size={18} />
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
