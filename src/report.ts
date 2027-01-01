import pdf from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces'
import {
  enrollment,
  leader,
  roster,
  when,
  usesTeamSheet,
  type Config,
  type Entry,
  type Values,
} from './domain'
pdf.addVirtualFileSystem(fonts)
const green = '#103E30',
  muted = '#596D65',
  gold = '#FFCC37'
const label = (text: string): Content => ({
  text,
  fontSize: 9,
  bold: true,
  color: muted,
  characterSpacing: 1,
  margin: [0, 12, 0, 5],
})
const line: Content = {
  canvas: [{ type: 'line', x1: 0, x2: 513, y1: 0, y2: 0, lineWidth: 2, lineColor: gold }],
  margin: [0, 10, 0, 10],
}
function table(
  titles: string[],
  widths: (number | '*')[],
  rows: TableCell[][],
  dense = false,
  compact = false,
): Content {
  const pad = compact ? 2 : dense ? 3 : 6
  return {
    fontSize: compact ? 8.5 : dense ? 9 : 10,
    lineHeight: compact ? 1.03 : 1.18,
    table: {
      headerRows: 1,
      dontBreakRows: !rows.some((row) =>
        row.some((cell) => typeof cell === 'string' && cell.length > 450),
      ),
      widths,
      body: [
        titles.map((text) => ({ text, color: 'white', bold: true, fontSize: 9, fillColor: green })),
        ...rows,
      ],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      fillColor: (i) => (i % 2 ? '#F0F5F1' : '#FAFBF9'),
      paddingLeft: () => (dense ? 3.5 : 6),
      paddingRight: () => (dense ? 3.5 : 6),
      paddingTop: () => pad,
      paddingBottom: () => pad,
    },
    margin: [0, 5, 0, 10],
  }
}
const short = (v: string) => v.replace(/(\S{16})(?=\S)/gu, '$1\u200B')
function sheet(e: Entry, receipt: boolean, teamList: boolean): Content[] {
  const title = e.team || leader(e).name
  const details = (values: Values) =>
    Object.entries(values)
      .filter(([, v]) => v)
      .map(([k, v]) => short(e.labels[k]) + ': ' + short(v))
      .join('     /     ')
  const solo = e.players.length === 1 && !e.leader && !e.reserves.length
  const people = [...(e.leader ? [e.leader] : []), ...roster(e)]
  // Use the field labels saved at submission, including for pre-upgrade rosters.
  const columns = [
    { id: 'branch', label: 'Department', width: '*' as const },
    { id: 'class', label: 'Class', width: 27 },
    { id: 'section', label: 'Division', width: 37 },
    { id: 'shirt', label: 'T-shirt size', width: 50 },
  ].filter((col) => e.labels[col.id] === col.label && people.some((p) => col.id in p.extra))
  const shirt = columns.some((col) => col.id === 'shirt')
  const standard =
    columns.length > 0 &&
    people.every((p) => Object.keys(p.extra).every((k) => columns.some((col) => col.id === k)))
  const profiles =
    e.labels.cricheroes === 'CricHeroes ID' || e.labels.cricheroes === 'CricHeroes Name'
  const outdoor =
    teamList &&
    e.labels.phone === 'Mobile number' &&
    columns.length === (shirt ? 4 : 3) &&
    people.every((p) =>
      Object.keys(p.extra).every(
        (k) =>
          k === 'phone' || (profiles && k === 'cricheroes') || columns.some((col) => col.id === k),
      ),
    )
  const rows: TableCell[][] = people.map((p, i) => {
    const ix = i - (e.leader ? 1 : 0)
    const role = solo
      ? 'Participant'
      : i === 0
        ? 'Captain'
        : teamList && i === 1 && ix < e.players.length
          ? 'Vice-captain'
          : ix < e.players.length
            ? 'Player ' + (ix + 1)
            : 'Reserve ' + (ix - e.players.length + 1)
    if (outdoor)
      return [
        role,
        { text: [{ text: short(p.name) + '\n', bold: true }, short(p.id)] },
        short(p.extra.branch || '-') +
          '\nClass ' +
          (p.extra.class || '-') +
          '   /   Division ' +
          (p.extra.section || '-') +
          (shirt ? '   /   T-shirt ' + short(p.extra.shirt || '-') : ''),
        short(p.extra.phone || '-'),
        ...(profiles ? [short(p.extra.cricheroes || '-')] : []),
      ]
    return [
      role,
      { text: short(p.name), bold: true },
      short(p.id),
      ...(standard
        ? columns.map((col) => short(p.extra[col.id] || '-'))
        : [details(p.extra) || '-']),
    ]
  })
  return [
    {
      text:
        (receipt ? 'REGISTRATION RECEIPT' : 'REGISTRATION RECORD') +
        '     /     ' +
        e.category.toUpperCase(),
      style: 'eyebrow',
      pageBreak: receipt ? undefined : 'before',
    },
    { text: short(e.sport) + '  /  ' + short(e.division), style: 'title' },
    { text: short(title), fontSize: 16, bold: true },
    line,
    {
      columns: [
        { text: 'Reference   ' + e.id },
        { text: when(e.created) + ' IST', alignment: 'right' },
      ],
      color: muted,
    },
    label('ENTRY DETAILS'),
    {
      text:
        (solo ? 'Participant' : 'Captain') +
        '   /   ' +
        short(leader(e).name) +
        (e.leader ? ' (non-playing)' : ''),
      bold: true,
      margin: [0, 0, 0, 4],
    },
    ...Object.entries(e.answers).map(([k, v]): Content => ({
      text: short(e.labels[k]) + '   /   ' + (short(v) || '-'),
      margin: [0, 0, 0, 3],
    })),
    label(
      'ROSTER     /     ' +
        e.players.length +
        ' PLAYING     /     ' +
        e.reserves.length +
        ' RESERVE',
    ),
    outdoor
      ? table(
          [
            'Role',
            'Student / PEN',
            shirt ? 'Department / Class / Division / T-shirt' : 'Department / Class / Division',
            'Mobile',
            ...(profiles ? [e.labels.cricheroes] : []),
          ],
          [53, 108, '*', 68, ...(profiles ? [88] : [])],
          rows,
          true,
          true,
        )
      : standard
        ? table(
            ['Role', 'Student', 'Enrollment', ...columns.map((col) => col.label)],
            [52, 114, 82, ...columns.map((col) => col.width)],
            rows,
            true,
          )
        : table(['Role', 'Student', 'Enrollment', 'Details'], [55, 115, 85, '*'], rows, true),
    ...(e.notes
      ? [{ stack: [label('INSTRUCTIONS'), { text: short(e.notes) }], unbreakable: true } as Content]
      : []),
    {
      unbreakable: true,
      columns: ['Participant / captain', 'Coordinator verification'].map((text) => ({
        stack: [
          {
            canvas: [
              { type: 'line', x1: 0, x2: 185, y1: 0, y2: 0, lineWidth: 0.7, lineColor: muted },
            ],
          },
          { text, fontSize: 9, color: muted, margin: [0, 6, 0, 0] },
        ],
      })),
      margin: [0, outdoor ? 30 : 44, 0, 0],
    } as Content,
  ]
}
function committeeRows(members: Config['committee']): Content[] {
  const rows: Content[] = []
  for (let i = 0; i < members.length; i += 3) {
    const columns = members.slice(i, i + 3).map(({ name, role }) => ({
      width: 163,
      stack: [
        { text: short(name), bold: true },
        { text: short(role), fontSize: 9, color: muted },
      ],
    }))
    rows.push({
      unbreakable: true,
      stack: [
        ...(i === 0 ? [label('ORGANIZING COMMITTEE')] : []),
        { columns, columnGap: 12, margin: [0, 3, 0, 5] },
      ],
    } as Content)
  }
  return rows
}
export function documentFor(
  c: Config,
  entries: Entry[],
  sportId?: string,
  receipt = false,
  category = '',
): TDocumentDefinitions {
  const sports = c.sports.filter((s) => !sportId || s.id === sportId)
  const ordered = sports.flatMap((s) =>
    entries
      .filter((e) => e.sportId === s.id)
      .sort((a, b) => a.division.localeCompare(b.division) || a.created.localeCompare(b.created)),
  )
  const summary = sports.map((s) => {
    const group = ordered.filter((e) => e.sportId === s.id)
    return [
      short(s.name),
      short(s.category),
      String(group.length),
      String(group.reduce((n, e) => n + e.players.length, 0)),
      String(group.reduce((n, e) => n + e.reserves.length, 0)),
    ]
  })
  const generated = when(new Date().toISOString()) + ' IST'
  const content: Content[] = receipt
    ? sheet(
        entries[0],
        true,
        sports.some((s) => s.id === entries[0].sportId && usesTeamSheet(s)),
      )
    : [
        {
          text:
            'CONFIRMED     /     ' +
            (sportId ? 'SINGLE SPORT' : 'ALL SPORTS') +
            '     /     ' +
            (category || 'All categories').toUpperCase(),
          style: 'eyebrow',
        },
        { text: sportId ? short(sports[0].name) : short(c.title), style: 'title' },
        { text: c.college + (c.dates ? '   /   ' + c.dates : ''), color: muted },
        line,
        {
          text:
            ordered.length +
            (ordered.length === 1 ? ' entry' : ' entries') +
            '     /     ' +
            new Set(ordered.flatMap((e) => roster(e).map((p) => enrollment(p.id)))).size +
            ' distinct players     /     ' +
            sports.length +
            (sports.length === 1 ? ' sport' : ' sports'),
          fontSize: 14,
          bold: true,
        },
        label('PARTICIPATION BY SPORT'),
        table(
          ['Sport', 'Sport type', 'Entries', 'Starters', 'Reserves'],
          ['*', 95, 50, 55, 55],
          summary,
        ),
        {
          text: 'Player counts include playing captains. Reserves are listed separately. Records are grouped by sport and category.',
          fontSize: 9,
          color: muted,
        },
        ...committeeRows(c.committee),
        ...(sportId && ordered.length
          ? [
              label('ENTRY DIRECTORY'),
              table(
                ['Category', 'Team / participant', 'Contact person', 'Players'],
                [70, '*', 140, 45],
                ordered.map((e) => [
                  short(e.division),
                  short(e.team || leader(e).name),
                  short(leader(e).name),
                  String(roster(e).length),
                ]),
              ),
            ]
          : []),
        label('PREPARED ' + generated),
        ...ordered.flatMap((e) =>
          sheet(
            e,
            false,
            sports.some((s) => s.id === e.sportId && usesTeamSheet(s)),
          ),
        ),
      ]
  return {
    pageSize: 'A4',
    pageMargins: [41, 76, 41, 55],
    defaultStyle: { font: 'Roboto', fontSize: 10, color: green, lineHeight: 1.18 },
    styles: {
      eyebrow: { fontSize: 10, bold: true, characterSpacing: 1, color: '#287550' },
      title: { fontSize: 27, bold: true, margin: [0, 6, 0, 6] },
    },
    header: {
      columns: [
        { text: short(c.event), bold: true, fontSize: 15 },
        { text: short(c.college), alignment: 'right', fontSize: 10 },
      ],
      margin: [41, 24, 41, 0],
    },
    footer: (page, pages) => ({
      columns: [
        { text: receipt ? 'Participant copy' : 'Confidential  /  Organizers only' },
        { text: page + '   /   ' + pages, alignment: 'right' },
      ],
      fontSize: 9,
      color: muted,
      margin: [41, 18, 41, 0],
    }),
    content,
  }
}
export async function download(
  c: Config,
  entries: Entry[],
  sportId?: string,
  receipt = false,
  mode: 'default' | 'sheets' | 'details' = 'default',
  category = '',
) {
  const file =
    (category ? category.replace(/[^a-z0-9]+/gi, '-') + '-' : '') +
    (receipt
      ? 'receipt-' + entries[0].id
      : sportId
        ? (c.sports.find((s) => s.id === sportId)?.name || 'sport').replace(/[^a-z0-9]+/gi, '-') +
          '-registrations'
        : 'all-sports-registrations')
  const teams = c.sports
    .filter((s) => usesTeamSheet(s) && (!sportId || s.id === sportId))
    .flatMap((s) =>
      entries
        .filter((e) => e.sportId === s.id)
        .sort((a, b) => a.division.localeCompare(b.division) || a.created.localeCompare(b.created)),
    )
  if (!teams.length || mode === 'details') {
    await pdf.createPdf(documentFor(c, entries, sportId, receipt, category)).download(file + '.pdf')
    return
  }
  const [{ teamSheets }, response] = await Promise.all([
    import('./teamSheets'),
    fetch('/team-forms.pdf'),
  ])
  if (!response.ok) throw Error('Could not load the team forms. Please try again.')
  const report =
    receipt || mode === 'sheets'
      ? undefined
      : await pdf.createPdf(documentFor(c, entries, sportId, false, category)).getBuffer()
  const bytes = await teamSheets(c, teams, new Uint8Array(await response.arrayBuffer()), report)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
  link.download =
    (receipt ? 'team-' + teams[0].id : mode === 'sheets' ? file + '-team-sheets' : file) + '.pdf'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
