import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Expand,
  Images,
  LayoutGrid,
  X,
} from 'lucide-react'
import './highlights.css'

// The last number is the vertical focal point for the wide banner crop.
const photos: [id: string, caption: string, focus: number][] = [
  ['0087', 'The blue team leads its flag across the field', 55],
  ['0138', 'A presentation on the field beneath the team flags', 53],
  ['0254', 'A chess match draws a crowd', 45],
  ['0069', 'Cutting the ribbon under the tricolour arch', 55],
  ['0202', 'Cricket teams line up on the pitch', 54],
  ['0012', 'A group dance on the sports ground', 59],
  ['0056', 'A team receives a plaque on stage', 45],
  ['0253', 'Players gather around the carrom board', 58],
  ['0122', 'The marching band takes the field', 75],
  ['0256', 'A rally across the table tennis net', 56],
  ['0062', 'Lighting the ceremonial flame', 55],
  ['0075', 'Tricolour balloons above the assembly', 55],
  ['0083', 'Students in blue and white march past the arch', 52],
  ['0112', 'The white team enters the ground', 51],
  ['0147', 'The band and guests pose together on the field', 72],
  ['0050', 'A plaque presentation at the ceremony', 50],
  ['0161', 'An address on the sports ground', 64],
  ['0134', 'Teams assemble with their flags', 72],
  ['0065', 'Guests gather around the carnival flame', 53],
  ['0032', 'Welcoming a guest with a bouquet', 44],
  ['0038', 'A presentation on the carnival stage', 47],
]
const path = (index: number, small = false) =>
  '/highlights/2026/' + photos[index][0] + (small ? '-sm' : '') + '.webp'

export function Highlights({ children }: { children: ReactNode }) {
  const [index, select] = useState(0)
  const [grid, showGrid] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const [, caption, focus] = photos[index]
  const counter = String(index + 1).padStart(2, '0') + ' / ' + photos.length
  const step = (delta: number) => select((i) => (i + photos.length + delta) % photos.length)
  function open(all: boolean) {
    showGrid(all)
    dialog.current?.showModal()
  }
  function navigate(key: string) {
    if (key === 'ArrowLeft') step(-1)
    if (key === 'ArrowRight') step(1)
  }
  const swipe = {
    onTouchStart(e: TouchEvent) {
      const finger = e.touches[0]
      touch.current = e.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : null
    },
    onTouchEnd(e: TouchEvent) {
      if (!touch.current) return
      const dx = e.changedTouches[0].clientX - touch.current.x
      const dy = e.changedTouches[0].clientY - touch.current.y
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
      touch.current = null
    },
  }
  useEffect(() => {
    const rail = strip.current
    const thumb = rail?.children[index] as HTMLElement | undefined
    if (!rail || !thumb) return
    if (
      thumb.offsetLeft < rail.scrollLeft ||
      thumb.offsetLeft + thumb.offsetWidth > rail.scrollLeft + rail.clientWidth
    )
      rail.scrollLeft = thumb.offsetLeft - (rail.clientWidth - thumb.offsetWidth) / 2
  }, [index])
  const arrows = (
    <div className="photo-controls">
      <button aria-label="Previous photo" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <button aria-label="Next photo" onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>
  )
  function thumbs(all: boolean) {
    return photos.map(([id, label, point], i) => (
      <button
        key={id}
        aria-label={'Photo ' + (i + 1) + ' — ' + label}
        aria-pressed={!all && index === i}
        onClick={() => {
          select(i)
          if (all) {
            showGrid(false)
            dialog.current?.focus()
          }
        }}
      >
        <img
          src={path(i, true)}
          alt=""
          loading="lazy"
          style={{ objectPosition: 'center ' + point + '%' }}
        />
      </button>
    ))
  }
  return (
    <section aria-label="Carnival registration and 2026 highlights" className="showcase">
      <div className="hero">
        {children}
        <div className="feature" onKeyDown={(e) => navigate(e.key)} {...swipe}>
          <button
            className="feature-image"
            onClick={() => open(false)}
            aria-label={'Enlarge photo — ' + caption}
          >
            <img
              key={index}
              src={path(index)}
              fetchPriority="high"
              alt={caption}
              style={{ objectPosition: 'center ' + focus + '%' }}
            />
            <span className="expand">
              <Expand size={18} />
            </span>
          </button>
          <div className="feature-label">
            <Images size={20} />
            <b>2026 highlights</b>
            <span aria-live="polite">{counter}</span>
          </div>
          {arrows}
        </div>
      </div>
      <div className="photo-row">
        <div
          className="filmstrip"
          ref={strip}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
            e.preventDefault()
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = (i + (e.key === 'ArrowLeft' ? -1 : 1) + photos.length) % photos.length
            buttons[next].focus({ preventScroll: true })
            select(next)
          }}
        >
          {thumbs(false)}
        </div>
        <button className="all-photos" onClick={() => open(true)}>
          <LayoutGrid size={20} />
          All {photos.length} photos
        </button>
      </div>
      <dialog
        ref={dialog}
        className="album"
        aria-label="2026 carnival gallery"
        onKeyDown={(e) => {
          if (!grid) navigate(e.key)
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close()
        }}
      >
        <div className="album-head">
          {grid ? (
            <h2>2026 highlights</h2>
          ) : (
            <button onClick={() => showGrid(true)}>
              <ArrowLeft size={18} />
              All {photos.length} photos
            </button>
          )}
          <button aria-label="Close gallery" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {grid ? (
          <div className="album-grid">{thumbs(true)}</div>
        ) : (
          <figure {...swipe}>
            <img key={index} src={path(index)} alt={caption} />
            <figcaption>
              <span aria-live="polite">
                <b>2026 highlights &nbsp;·&nbsp; {counter}</b>
                {caption}
              </span>
              <div className="photo-controls">
                <button aria-label="Previous photo" onClick={() => step(-1)}>
                  <ArrowLeft />
                </button>
                <button aria-label="Next photo" onClick={() => step(1)}>
                  <ArrowRight />
                </button>
              </div>
            </figcaption>
          </figure>
        )}
      </dialog>
    </section>
  )
}
