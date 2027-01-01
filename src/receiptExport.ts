import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { request } from './common'
import {
  enrollment,
  exempt,
  leader,
  participants,
  when,
  type Entry,
  type ReceiptRecord,
} from './domain'
import { receiptBlob } from './Payments'

const safe = (value: string, limit = 32) =>
  value.replace(/[^\p{L}\p{M}\p{N}-]+/gu, '_').slice(0, limit)

function role(entry: Entry, index: number, teamList: boolean) {
  if (index === 0) return 'Captain'
  const player = index + (entry.leader ? 0 : 1)
  if (player > entry.players.length) return 'Reserve ' + (player - entry.players.length)
  return teamList && index === 1 ? 'Vice-captain' : 'Player ' + player
}

type Row = { record?: ReceiptRecord; filename: string }
function checklist(entry: Entry, rows: Row[], teamList: boolean) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Fee verification', {
    views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:4',
    },
  })
  sheet.columns = [6, 19, 22, 29, 15, 25, 29, 29, 36, 48, 29, 19, 30].map((width) => ({ width }))
  const title = entry.team || leader(entry).name
  const total = rows.filter((r) => r.record).length
  const banner = (row: number, value: string, dark = false) => {
    sheet.mergeCells(row, 1, row, 13)
    const cell = sheet.getCell(row, 1)
    cell.value = value
    cell.font = {
      name: 'Calibri',
      bold: true,
      size: dark ? 15 : 11,
      color: { argb: dark ? 'FFFFFFFF' : 'FF104738' },
    }
    cell.alignment = { vertical: 'middle', indent: 1, wrapText: true }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: dark ? 'FF104738' : 'FFE6F2EA' },
    }
    sheet.getRow(row).height = dark ? 42 : 28
  }
  banner(1, entry.sport + '  /  ' + entry.division + '  /  ' + title, true)
  banner(
    2,
    'Registration ' +
      entry.id +
      (entry.cancelled ? ' (cancelled)' : '') +
      '     •     ' +
      total +
      ' receipts saved     •     ₹200 per student across all sports     •     Exported ' +
      when(new Date().toISOString()) +
      ' IST',
  )
  banner(
    3,
    'Confidential    •    Match each receipt to the student, event, amount and transaction in ERP. Record your recheck in the last two columns.',
  )
  sheet.addRow([
    'No.',
    'Role',
    'Enrollment (PEN)',
    'Student',
    'Status',
    'ERP transaction',
    'Submitted (IST)',
    'Reviewed (IST)',
    'Rejection reason',
    'Receipt file',
    'Name on payment record',
    'Rechecked by',
    'Notes',
  ])
  const people = participants(entry)
  rows.forEach(({ record: f, filename }, i) => {
    const row = sheet.addRow([
      i + 1,
      role(entry, i, teamList),
      people[i].id,
      people[i].name,
      f ? 'received' : 'Not required',
      f?.reference || '',
      f ? when(f.submitted) : '',
      f?.reviewed ? when(f.reviewed) : '',
      f?.reason || '',
      filename,
      f?.name || '',
      '',
      '',
    ])
    row.getCell(5).font = {
      bold: true,
      color: {
        argb: 'FF046343',
      },
    }
  })
  sheet.eachRow((row, i) => {
    if (i < 4) return
    row.height = i === 4 ? 32 : 56
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', wrapText: true }
      if (i === 4) cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: i === 4 ? 'FF17614C' : i % 2 ? 'FFF2F7F5' : 'FFFFFFFF' },
      }
    })
  })
  sheet.autoFilter = 'A4:M' + sheet.rowCount
  return book.xlsx.writeBuffer()
}

export async function exportTeamReceipts(
  entry: Entry,
  teamList: boolean,
  report: (progress: string) => void,
) {
  const records = await request<ReceiptRecord[]>('teamReceipts', {
    id: entry.id,
    version: entry.version ?? 0,
  })
  const byId = new Map(records.map((f) => [enrollment(f.id), f]))
  const people = participants(entry)
  const rows = people.map((p, i): Row => {
    const record = byId.get(enrollment(p.id))
    const name = [
      String(i + 1).padStart(2, '0'),
      safe(role(entry, i, teamList)),
      safe(p.id, 40),
      safe(p.name),
    ].join('_')
    return {
      record,
      filename: record ? name + (record.mime === 'application/pdf' ? '.pdf' : '.jpg') : '',
    }
  })
  const files = rows.flatMap((r) => (r.record ? { record: r.record, filename: r.filename } : []))
  if (files.length !== records.length || people.some((p, i) => !rows[i].record && !exempt(p)))
    throw Error('Receipt list does not match the roster. Refresh the registrations.')
  const zip = new JSZip()
  // Separate private requests keep each response within the serverless file limit.
  for (let start = 0; start < files.length; start += 3) {
    report('Checking receipts · ' + start + ' of ' + files.length)
    await Promise.all(
      files.slice(start, start + 3).map(async ({ record, filename }) => {
        const blob = await receiptBlob(record)
        const bytes = await blob.arrayBuffer()
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
        const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
        if (hex !== record.hash || bytes.byteLength !== record.size || blob.type !== record.mime)
          throw Error('Receipt verification failed for ' + record.name + '. Refresh and try again.')
        zip.file('receipts/' + filename, bytes)
      }),
    )
  }
  report('Creating ZIP…')
  zip.file('Verification.xlsx', await checklist(entry, rows, teamList))
  const archive = await zip.generateAsync({ type: 'blob' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(archive)
  link.download =
    [entry.sport, entry.division, entry.team || leader(entry).name, entry.id]
      .map((v) => safe(v))
      .join('_') + '_receipts.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
