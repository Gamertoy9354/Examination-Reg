import { useEffect, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  Flag,
  LayoutGrid,
  LockKeyhole,
  Search,
  ShieldCheck,
  Sun,
  Timer,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import { closed, individual, size, split, when, type Catalog, type Config } from './domain'
import { Alert, Art, Back, request } from './common'
import { Registration } from './Registration'
import { Highlights } from './Highlights'
import { FeeNotice, Status } from './Payments'
import { Gallery, PhotoLogin } from './Photos'
import './operations.css'
import { defaults } from './defaults'
import '@fontsource-variable/dm-sans'
import '@fontsource/barlow-condensed/latin-800-italic.css'
import './style.css'
const Admin = lazy(() => import('./Admin'))
function current() {
  return location.hash.slice(1) || 'sports'
}
function App() {
  const [route, go] = useState(current)
  const [data, update] = useState<Catalog>()
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const [category, filter] = useState('')
  function load() {
    fail('')
    request<Catalog>('catalog')
      .then(update)
      .catch((e) => fail(e.message))
  }
  useEffect(() => {
    load()
    function change() {
      go(current())
      window.scrollTo(0, 0)
      if (current() === 'sports') load()
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const c = data?.config
  useEffect(() => {
    if (c) document.title = c.event + ' | Registration'
  }, [c])
  const active = route === 'admin',
    guide = route === 'guide'
  const sport = c?.sports.find((s) => route === 'register/' + s.id)
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="#sports">
            <img width="44" height="44" src="/mark.svg" alt="" />
            <span>
              {c?.event || defaults.event}
              <small>{c?.college || 'RNGPIT, Bardoli'}</small>
            </span>
          </a>
          <nav>
            <a className={!active && !guide ? 'active' : ''} href="#sports">
              Sports
            </a>
            <a className={guide ? 'active' : ''} href="#guide">
              Guidelines
            </a>
            <a className="secondary admin-link" href="#admin">
              <ShieldCheck size={18} />
              Admin
            </a>
          </nav>
        </div>
      </header>
      <main className="wrap">
        <Alert message={error} />
        {error && (
          <button className="secondary" onClick={load}>
            Retry
          </button>
        )}
        {!data || !c ? (
          !error && <p>Loading sports…</p>
        ) : active ? (
          <Suspense fallback={<p>Loading…</p>}>
            <Admin />
          </Suspense>
        ) : route === 'upload' ? (
          <PhotoLogin sports={c.sports} />
        ) : route.startsWith('status/') ? (
          <Status key={route} config={c} route={route} />
        ) : guide ? (
          <Guide c={c} />
        ) : sport ? (
          <Registration key={sport.id} data={data} s={sport} />
        ) : (
          <>
            <Highlights>
              <div className="copy">
                <div className="status">
                  <i />
                  {closed(c) || 'Registration open'}
                </div>
                <h1 className={c.title.length > 30 ? 'long' : ''}>
                  {c.title.replace(/\s\d{4}$/, '')} <span>{c.title.match(/\s(\d{4})$/)?.[1]}</span>
                </h1>
                <p>Register solo or sign up your entire team in one go.</p>
                <div className="facts">
                  {c.dates ? (
                    <span>
                      <CalendarDays />
                      {c.dates}
                    </span>
                  ) : (
                    <span>
                      <Flag />
                      {c.sports.length} sports
                    </span>
                  )}
                  {c.deadline ? (
                    <span>
                      <Timer />
                      Closes {when(c.deadline + '+05:30')} IST
                    </span>
                  ) : (
                    <span>
                      <UsersRound />
                      Team & individual
                    </span>
                  )}
                </div>
              </div>
            </Highlights>
            <FeeNotice />
            <div className="catalog-heading">
              <h2>Choose a sport</h2>
              <div className="search">
                <Search size={19} />
                <input
                  aria-label="Search sports"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Search sports…"
                />
                {query && (
                  <button onClick={() => search('')} aria-label="Clear search">
                    <X size={18} />
                  </button>
                )}
              </div>
            </div>
            <div className="tabs">
              {['', ...new Set(c.sports.map((s) => s.category))].map((k) => {
                const Icon =
                  (
                    { Outdoor: Sun, Indoor: Building2, Athletics: Timer } as Record<
                      string,
                      typeof Sun
                    >
                  )[k] || LayoutGrid
                return (
                  <button key={k} aria-pressed={category === k} onClick={() => filter(k)}>
                    <Icon size={17} />
                    {k || 'All sports'}
                  </button>
                )
              })}
            </div>
            <div className="cards">
              {c.sports
                .filter(
                  (s) =>
                    (!category || category === s.category) &&
                    s.name.toLowerCase().includes(query.trim().toLowerCase()),
                )
                .map((s) => {
                  const reason = closed(c, s, data.counts[s.id])
                  return (
                    <a className="sport" key={s.id} href={'#register/' + s.id}>
                      <div className="sport-info">
                        <div>
                          <div className={'tag tone' + (s.art < 5 ? 0 : s.art < 9 ? 1 : 2)}>
                            {s.category}
                          </div>
                          <h3>{s.name}</h3>
                          <span className="row meta">
                            {individual(s) ? <UserRound /> : <UsersRound />}
                            {size(s)}
                          </span>
                        </div>
                        <Art i={s.art} />
                      </div>
                      <div className="sport-bottom">
                        <span>
                          {split(s.divisions).join(' & ')}
                          {split(s.divisions).length === 1 ? ' only' : ''}
                        </span>
                        <strong>
                          {reason || 'Register'}
                          {reason ? <LockKeyhole size={15} /> : <ArrowRight size={18} />}
                        </strong>
                      </div>
                    </a>
                  )
                })}
            </div>
            {!c.sports.some(
              (s) =>
                (!category || category === s.category) &&
                s.name.toLowerCase().includes(query.trim().toLowerCase()),
            ) && (
              <div className="panel">
                <h3>No matching sports</h3>
                <button
                  className="secondary"
                  onClick={() => {
                    search('')
                    filter('')
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
            <Gallery sports={c.sports} />
            <Committee members={c.committee} />
          </>
        )}
      </main>
      <footer className="wrap">
        <span>
          {c?.college} · {c?.event}
        </span>
        <a href="#upload">Photo contributor sign in</a>
        <a href="#guide">
          <BookOpen size={16} /> Registration guidelines
        </a>
      </footer>
    </>
  )
}
function Committee({ members }: { members: Config['committee'] }) {
  if (!members?.length) return null
  return (
    <section className="committee" aria-labelledby="committee-title">
      <h2 id="committee-title" className="row">
        <UsersRound size={28} /> Organizing Committee
      </h2>
      <ul>
        {members.map(({ name, role }, i) => (
          <li key={i}>
            <strong>{name}</strong>
            <span>{role}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
function Guide({ c }: { c: Config }) {
  return (
    <div className="narrow">
      <Back />
      <h2>Registration guidelines</h2>
      <FeeNotice />
      <section className="panel stack">
        <h3>
          {c.title} · {c.college}
        </h3>
        {c.dates && <b>Event dates · {c.dates}</b>}
        {c.deadline && <b>Register by {when(c.deadline + '+05:30')} IST</b>}
        <p className="notes">{c.instructions}</p>
        {!!c.maxSports && <p>Each student may play up to {c.maxSports} sports.</p>}
        {[
          'Choose a sport and category. Check the roster size and any special rules.',
          'Enter your details and the enrollment number of every player and reserve. Teammates do not need accounts.',
          'Save your private status link after submitting. Download the confirmed PDF once all payments have been verified.',
        ].map((t) => (
          <div className="row" key={t}>
            <CheckCircle2 size={20} />
            {t}
          </div>
        ))}
      </section>
      <h3>Sport requirements</h3>
      <div className="panel">
        {c.sports.map((s) => (
          <a className="list-item" key={s.id} href={'#register/' + s.id}>
            <div>
              <b>{s.name}</b>
              <p>
                {size(s)} · {split(s.divisions).join(' / ')}
              </p>
              {s.notes && <small>{s.notes}</small>}
            </div>
            <ArrowRight />
          </a>
        ))}
      </div>
      <Committee members={c.committee} />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
