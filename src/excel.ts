import ExcelJS from 'exceljs'
import {
  participants,
  enrollment,
  exempt,
  feeOf,
  usesTeamSheet,
  when,
  type Config,
  type Entry,
} from './domain'

export async function excel(c: Config, entries: Entry[], sportId?: string, category = '') {
  const book = new ExcelJS.Workbook()
  const sport = c.sports.find((s) => s.id === sportId)
  const title = [c.title, sport?.name || 'All sports', category || 'All categories'].join('  /  ')
  function sheet(name: string, headers: string[], widths: number[], rows: (string | number)[][]) {
    const ws = book.addWorksheet(name, {
      views: [{ state: 'frozen', xSplit: 2, ySplit: 3, showGridLines: false }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    ws.columns = widths.map((width) => ({ width }))
    ws.mergeCells(1, 1, 1, Math.min(6, headers.length))
    ws.getCell('A1').value = title
    ws.getRow(1).height = 31
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
    ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4936' } }
    ws.mergeCells(2, 1, 2, Math.min(6, headers.length))
    ws.getCell('A2').value =
      'Confirmed registrations only   /   ' +
      when(new Date().toISOString()) +
      ' IST   /   Organizers only'
    ws.getRow(2).height = 22
    ws.addRow(headers)
    ws.addRows(rows)
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3 + rows.length, column: headers.length },
    }
    ws.eachRow((row, i) => {
      if (i < 3) return
      row.height = i === 3 ? 30 : 32
      row.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 11, bold: i === 3, color: { argb: 'FF103E30' } }
        cell.alignment = { vertical: 'middle', wrapText: true }
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: i === 3 ? 'FFFFD458' : i % 2 ? 'FFF0F6F1' : 'FFFFFFFF' },
        }
      })
    })
  }
  const groups = category ? [category] : [...new Set(entries.map((e) => e.division))].sort()
  const summary: (string | number)[][] = []
  for (const group of groups) {
    const list = entries
      .filter((e) => e.division === group)
      .sort((a, b) => a.sport.localeCompare(b.sport))
    for (const name of new Set(list.map((e) => e.sport))) {
      const teams = list.filter((e) => e.sport === name)
      summary.push([
        group,
        name,
        teams.length,
        teams.reduce((n, e) => n + e.players.length, 0),
        teams.reduce((n, e) => n + e.reserves.length, 0),
        new Set(teams.flatMap((e) => participants(e).map((p) => enrollment(p.id)))).size,
      ])
    }
  }
  summary.push([
    'All selected',
    'Unique across sports',
    entries.length,
    entries.reduce((n, e) => n + e.players.length, 0),
    entries.reduce((n, e) => n + e.reserves.length, 0),
    new Set(entries.flatMap((e) => participants(e).map((p) => enrollment(p.id)))).size,
  ])
  sheet(
    'Overview',
    ['Category', 'Sport', 'Entries', 'Players', 'Reserves', 'Unique students'],
    [21, 32, 16, 16, 16, 26],
    summary,
  )
  for (const [i, group] of groups.entries()) {
    const list = entries
      .filter((e) => e.division === group)
      .sort((a, b) => a.sport.localeCompare(b.sport))
    const columns = [...new Set(list.flatMap((e) => Object.values(e.labels)))]
    const rows = list.flatMap((e) => {
      const s = c.sports.find((s) => s.id === e.sportId)
      return participants(e).map((p, j) => {
        const role =
          j === 0
            ? e.players.length === 1 && !e.leader && !e.reserves.length
              ? 'Participant'
              : 'Captain'
            : j >= e.players.length + Number(!!e.leader)
              ? 'Reserve'
              : j === 1 && s && usesTeamSheet(s)
                ? 'Vice-captain'
                : 'Player'
        const values = Object.fromEntries(
          Object.entries({ ...e.answers, ...p.extra }).map(([k, v]) => [e.labels[k], v]),
        )
        return [
          e.sport,
          e.team,
          group,
          role,
          p.id,
          p.name,
          ...columns.map((k) => values[k] || ''),
          exempt(p) && !feeOf(e, p) ? 'Not required' : 'Verified',
          when(e.created),
          e.id,
        ]
      })
    })
    const name = ['Boys', 'Girls'].includes(group)
      ? group
      : i + 1 + ' ' + group.replace(/[^a-zA-Z0-9 -]/g, '').slice(0, 25)
    sheet(
      name,
      [
        'Sport',
        'Team',
        'Category',
        'Role',
        'PEN',
        'Student',
        ...columns,
        '₹200 fee',
        'Submitted (IST)',
        'Reference',
      ],
      [25, 24, 16, 18, 24, 30, ...columns.map((k) => (k === 'Department' ? 43 : 26)), 16, 25, 36],
      rows,
    )
  }
  const bytes = await book.xlsx.writeBuffer()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  link.download = title.replace(/[^a-zA-Z0-9]+/g, '-') + '.xlsx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
