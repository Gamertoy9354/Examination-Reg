import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
import { leader, roster, type Config, type Entry } from './domain'

// Form coordinates are in points from the top left of the two supplied A4 layouts.
function writer(page: PDFPage, regular: PDFFont, bold: PDFFont) {
  return async function write(
    value: string | undefined,
    left: number,
    right: number,
    top: number,
    size = 11,
    strong = false,
    align: 'left' | 'center' | 'right' = 'center',
    wrap = false,
  ) {
    const text = value?.replace(/\s+/g, ' ').trim()
    if (!text) return
    const font = strong ? bold : regular
    const width = right - left
    const x = (w: number) =>
      align === 'left' ? left : align === 'right' ? right - w : left + (width - w) / 2
    const measure = (s: string) => font.widthOfTextAtSize(s, 1)
    let length: number
    try {
      length = measure(text)
    } catch {
      // The built-in PDF fonts only support WinAnsi. Let the browser shape other scripts.
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      const style = (strong ? 'bold ' : '') + '48px serif'
      ctx.font = style
      canvas.width = Math.ceil(ctx.measureText(text).width) + 8
      canvas.height = 80
      ctx.font = style
      ctx.fillText(text, 4, 56)
      const img = await page.doc.embedPng(canvas.toDataURL())
      const w = Math.min(width, (canvas.width * size) / 48)
      const h = Math.min(22, (canvas.height * size) / 48)
      page.drawImage(img, { x: x(w), y: page.getHeight() - top - h / 2, width: w, height: h })
      return
    }
    let lines = [text]
    if (wrap && length * 8.5 > width) {
      const middle = Math.floor(text.length / 2)
      const spaces = [...text.matchAll(/ /g)].map((m) => m.index)
      const split = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0]
      const at = split && Math.abs(split - middle) < text.length / 4 ? split : middle
      lines = [text.slice(0, at).trim(), text.slice(at).trim()]
      size = Math.min(size, 10)
    }
    const fitted = Math.min(size, width / Math.max(...lines.map(measure)))
    for (const [i, line] of lines.entries()) {
      const center = top + (i - (lines.length - 1) / 2) * fitted * 1.1
      page.drawText(line, {
        font,
        size: fitted,
        x: x(measure(line) * fitted),
        y: page.getHeight() - center - fitted * 0.33,
      })
    }
  }
}

function className(e: Entry) {
  const people = roster(e)
  const values = (key: string) => [...new Set(people.map((p) => p.extra[key]).filter(Boolean))]
  const branches = values('branch'),
    sections = values('section')
  return [
    values('class').sort().join(' / '),
    branches.length > 1 ? 'Multiple departments' : branches[0],
    sections.length > 1
      ? 'Multiple divisions'
      : sections[0] && sections[0] !== 'NA'
        ? 'Division ' + sections[0]
        : '',
  ]
    .filter(Boolean)
    .join('  -  ')
}

export async function teamSheets(
  c: Config,
  entries: Entry[],
  templates: Uint8Array,
  report?: Uint8Array,
) {
  const doc = report ? await PDFDocument.load(report) : await PDFDocument.create()
  const backgrounds = await doc.embedPdf(templates, [0, 1])
  const regular = await doc.embedFont(StandardFonts.TimesRoman)
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold)
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
  for (const e of entries) {
    const cricket = c.sports.find((s) => s.id === e.sportId)?.teamSheet === 'cricket'
    const background = backgrounds[cricket ? 0 : 1]
    const people = [...(e.leader ? [e.leader] : []), ...roster(e)]
    const pages = Math.ceil(people.length / 15)
    for (let n = 0; n < pages; n++) {
      const page = doc.addPage([background.width, background.height])
      page.drawPage(background)
      const write = writer(page, regular, bold)
      await write('Date: ' + date.format(new Date(e.created)), 432, 562, 59, 13, true, 'left')
      await write(
        'Page : ' + String(n + 1).padStart(2, '0') + ' of ' + String(pages).padStart(2, '0'),
        432,
        562,
        90,
        13,
        true,
        'left',
      )
      await write(
        'Duration/Term: ' + (c.dates || '_________________________'),
        34,
        562,
        117,
        13,
        true,
        'left',
      )
      await write(c.title, 30, 565, 154, 20, true)
      await write(className(e), 112, 563, 188, 12, false, 'left')
      await write(e.sport + ' Tournament  /  ' + e.division, 114, 346, 217, 13, true, 'left')
      await write(e.team, 352, 566, 217, 11, true, 'right', true)
      for (const [row, p] of people.slice(n * 15, n * 15 + 15).entries()) {
        const i = n * 15 + row
        const y = (cricket ? 279 : 276.36) + row * 27.45 + (row > 0 ? 0.6 : 0)
        const role =
          i === 0
            ? 'Captain'
            : i >= e.players.length + Number(!!e.leader)
              ? 'Reserve'
              : i === 1
                ? 'Vice-Captain'
                : ''
        await write(p.id, cricket ? 60 : 62, cricket ? 128 : 173, y, 10.5, false, 'center', true)
        await write(
          p.name.toUpperCase(),
          cricket ? 135 : 180,
          cricket ? 307 : 397,
          y,
          11,
          false,
          'center',
          true,
        )
        if (cricket) await write(p.extra.cricheroes, 315, 419, y, 10.5, false, 'center', true)
        await write(
          p.extra.phone || (i === 0 ? e.answers.phone : ''),
          cricket ? 426 : 405,
          506,
          y,
          11,
        )
        await write(role, 512, 564, y, 11, true, 'center', true)
      }
      await write(leader(e).name.toUpperCase(), 202, 392, cricket ? 711 : 708, 10.5, false, 'left')
      await write('Ref. ' + e.id, 316, 566, 819, 8, false, 'right')
    }
  }
  return doc.save()
}
