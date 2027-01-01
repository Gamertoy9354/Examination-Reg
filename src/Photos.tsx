import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { Camera, ChevronLeft, ChevronRight, Expand, Upload, X } from 'lucide-react'
import { Alert, Back, Input, request, Select } from './common'
import { fileData } from './Payments'
import { size, split, type Photo, type Sport } from './domain'

const image = (p: Photo) => '/api/sports?photo=' + p.id
function usePhotos(sportId?: string) {
  const [photos, set] = useState<Photo[]>([])
  useEffect(() => {
    let active = true
    function load() {
      if (!document.hidden)
        request<Photo[]>('photos', { sportId })
          .then((v) => {
            if (active) set(v)
          })
          .catch(() => {})
    }
    load()
    const timer = setInterval(load, 60000)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [sportId])
  return sportId ? photos.filter((p) => p.sportId === sportId) : photos
}

export function SportGallery({ sport, children }: { sport: Sport; children: ReactNode }) {
  const photos = usePhotos(sport.id)
  const [selected, select] = useState<string>()
  const dialog = useRef<HTMLDialogElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const index = Math.max(
    0,
    photos.findIndex((p) => p.id === selected),
  )
  const photo = photos[index]
  if (!photo) return <>{children}</>
  const many = photos.length > 1
  const caption = photo.caption || sport.name + ' highlights'
  const count = index + 1 + ' / ' + photos.length
  function step(delta: number) {
    select(photos[(index + delta + photos.length) % photos.length].id)
  }
  const swipe = {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0]
      start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
    },
    onTouchEnd(e: TouchEvent) {
      if (!start.current) return
      const dx = e.changedTouches[0].clientX - start.current.x
      const dy = e.changedTouches[0].clientY - start.current.y
      start.current = null
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
    },
  }
  const controls = many && (
    <div className="photo-controls">
      <button aria-label="Previous photo" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <button aria-label="Next photo" onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>
  )
  return (
    <section
      className="sport-album"
      aria-label={sport.name + ' photos'}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') step(1)
        if (e.key === 'ArrowLeft') step(-1)
      }}
    >
      <div className="sport-cover" {...swipe}>
        <button
          className="sport-enlarge"
          aria-label={'Enlarge photo — ' + caption}
          onClick={() => {
            select(photo.id)
            dialog.current?.showModal()
          }}
        >
          <img src={image(photo)} alt={caption} fetchPriority="high" />
          <span className="expand">
            <Expand size={18} />
          </span>
        </button>
        <div className="sport-title">
          <b>
            {sport.category} · {split(sport.divisions).join(' & ')}
          </b>
          <h2>{sport.name}</h2>
          <span>{size(sport)}</span>
        </div>
      </div>
      <div className="sport-caption">
        <Camera size={19} />
        <span aria-live="polite">{caption}</span>
        {many && <b>{count}</b>}
        {controls}
      </div>
      <dialog
        className="album"
        ref={dialog}
        aria-label={sport.name + ' photo viewer'}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close()
        }}
      >
        <div className="album-head">
          <h2>{sport.name}</h2>
          <button aria-label="Close gallery" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <figure {...swipe}>
          <img src={image(photo)} alt={caption} />
          <figcaption>
            <span aria-live="polite">
              <b>{count}</b>
              {caption}
            </span>
            {controls}
          </figcaption>
        </figure>
      </dialog>
    </section>
  )
}
export function Gallery({ sports, only }: { sports: Sport[]; only?: string }) {
  const photos = usePhotos(only)
  const [sport, choose] = useState(only || ''),
    [limit, more] = useState(6)
  const list = photos.filter((p) => !sport || p.sportId === sport)
  if (!photos.length || (only && !list.length)) return null
  return (
    <section className="live-photos">
      <div className="between">
        <h2>Photos from the field</h2>
        {!only && (
          <Select
            label="Photo album"
            value={sport}
            set={(v) => {
              choose(v)
              more(6)
            }}
            options={{
              '': 'All sports',
              ...Object.fromEntries(
                sports
                  .filter((s) => photos.some((p) => p.sportId === s.id))
                  .map((s) => [s.id, s.name]),
              ),
            }}
          />
        )}
      </div>
      <div className="photo-grid">
        {list.slice(0, limit).map((p) => {
          const name = sports.find((s) => s.id === p.sportId)?.name
          return (
            <a key={p.id} href={image(p)} target="_blank" rel="noopener noreferrer">
              <img loading="lazy" alt={p.caption || name} src={image(p)} />
              <strong>{name}</strong>
              {p.caption && <span>{p.caption}</span>}
            </a>
          )
        })}
      </div>
      {limit < list.length && (
        <button className="secondary" onClick={() => more(limit + 12)}>
          Show more photos
        </button>
      )}
    </section>
  )
}
export function PhotoLogin({ sports }: { sports: Sport[] }) {
  const [sport, choose] = useState(''),
    [pw, set] = useState(''),
    [session, login] = useState(''),
    [error, fail] = useState(''),
    [busy, work] = useState(false),
    [message, note] = useState(''),
    [version, refresh] = useState(0)
  const name = sports.find((s) => s.id === session)?.name
  return (
    <div className="narrow">
      <Back />
      <h2>Sports photography</h2>
      <Alert message={error} />
      {!session ? (
        <form
          className="panel stack"
          onSubmit={async (e) => {
            e.preventDefault()
            fail('')
            work(true)
            try {
              await request('photoLogin', { sportId: sport, password: pw })
              set('')
              login(sport)
              note('')
            } catch (e) {
              fail((e as Error).message)
            } finally {
              work(false)
            }
          }}
        >
          <Camera size={30} />
          <h3>Photo contributor sign in</h3>
          <p>Use the password for your assigned sport. This account can only publish photos.</p>
          <Select
            label="Assigned sport"
            required
            value={sport}
            set={choose}
            options={{
              '': 'Select a sport',
              ...Object.fromEntries(sports.map((s) => [s.id, s.name])),
            }}
          />
          <Input type="password" label="Photo password" required value={pw} set={set} />
          <button className="primary" disabled={busy}>
            Sign in to upload
          </button>
        </form>
      ) : (
        <>
          <form
            className="panel stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const data = new FormData(form)
              work(true)
              fail('')
              note('')
              let done = 0
              const files = data.getAll('files') as File[]
              try {
                for (const [index, file] of files.entries()) {
                  note('Uploading ' + (index + 1) + ' of ' + files.length + '…')
                  await request('uploadPhoto', {
                    sportId: session,
                    data: await fileData(file, true),
                    caption: data.get('caption'),
                  })
                  done++
                }
                form.reset()
                note('Published to the ' + name + ' gallery.')
              } catch (e) {
                // Clear the selection so a retry cannot publish the finished photos twice.
                if (done) form.reset()
                fail(
                  (e as Error).message +
                    (done
                      ? ' The first ' +
                        done +
                        ' of ' +
                        files.length +
                        ' photos were published. Choose the rest again.'
                      : ''),
                )
                note('')
              } finally {
                work(false)
                refresh((v) => v + 1)
              }
            }}
          >
            <div className="between">
              <h3>{name}</h3>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  try {
                    await request('photoLogout')
                    login('')
                  } catch (e) {
                    fail((e as Error).message)
                  }
                }}
              >
                Sign out
              </button>
            </div>
            <p>
              Upload only event photos you have permission to publish. These appear publicly on the
              homepage and the <a href={'#register/' + session}>{name} registration page</a>.
            </p>
            <label>
              Choose photos
              <input type="file" required multiple name="files" accept=".jpg,.jpeg,.png" />
            </label>
            <label>
              Caption (optional)
              <input name="caption" maxLength={100} />
            </label>
            <button className="primary" disabled={busy}>
              <Upload size={17} /> Publish photos
            </button>
            <p role="status">{message}</p>
          </form>
          <Gallery key={version} sports={sports} only={session} />
        </>
      )}
    </div>
  )
}

export function ManagePhotos({
  sports,
  photos,
  accounts,
  refresh,
}: {
  sports: Sport[]
  photos: Photo[]
  accounts: string[]
  refresh: () => Promise<void>
}) {
  const [sport, choose] = useState(sports[0]?.id || ''),
    [password, set] = useState(''),
    [error, fail] = useState('')
  const has = accounts.includes(sport)
  return (
    <section className="panel stack">
      <h3>Photo contributors</h3>
      <a href="#upload">Open photo sign in →</a>
      <Select
        label="Manage album"
        options={Object.fromEntries(sports.map((s) => [s.id, s.name]))}
        value={sport}
        set={(v) => {
          choose(v)
          set('')
        }}
      />
      <button
        className="secondary"
        disabled={!sport}
        onClick={async () => {
          if (has && !confirm('Replace this sport’s password and end its current upload sessions?'))
            return
          try {
            const v = await request<{ password: string }>('rotate', { sportId: sport })
            set(v.password)
            await refresh()
          } catch (e) {
            fail((e as Error).message)
          }
        }}
      >
        {has ? 'Replace photo password' : 'Create photo login'}
      </button>
      {password && (
        <p className="hint">
          Save this new password now. It is shown once. <code>{password}</code>
        </p>
      )}
      <Alert message={error} />
      <div className="photo-grid">
        {photos
          .filter((p) => p.sportId === sport)
          .map((p) => (
            <div key={p.id}>
              <img loading="lazy" src={image(p)} alt={p.caption} />
              <button
                className="danger"
                onClick={async () => {
                  if (confirm('Remove this public photo?'))
                    try {
                      await request('removePhoto', { id: p.id })
                      await refresh()
                    } catch (e) {
                      fail((e as Error).message)
                    }
                }}
              >
                Remove photo
              </button>
            </div>
          ))}
      </div>
    </section>
  )
}
