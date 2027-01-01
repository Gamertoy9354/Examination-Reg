import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import sharp from 'sharp'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, type PDFObject } from 'pdf-lib'
import { z } from 'zod'
import {
  enrollment,
  exempt,
  participants,
  type Entry,
  type Payment,
  type Person,
  type ReceiptRecord,
  type StudentFee,
} from '../src/domain.js'
import type { Files, Office, Payments, StoredFile } from './store.js'

export class Rejection extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function assert(ok: unknown, message: string, status?: number): asserts ok {
  if (!ok) throw new Rejection(message, status)
}
export function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export const hash = (v: Buffer | string) => createHash('sha256').update(v).digest('hex')
export const random = () => randomBytes(24).toString('base64url')
// A home connection or phone owns a whole IPv6 /64, so count those addresses as one.
export function network(ip: string) {
  const v4 = /(?:\d{1,3}\.){3}\d{1,3}$/.exec(ip)
  if (v4) return v4[0]
  const [head, tail] = ip.toLowerCase().split('::')
  const start = head.split(':').filter(Boolean)
  const end = tail?.split(':').filter(Boolean) || []
  if (tail !== undefined) start.push(...Array(Math.max(0, 8 - start.length - end.length)).fill('0'))
  return [...start, ...end]
    .slice(0, 4)
    .map((v) => v.replace(/^0+(?=.)/, ''))
    .join(':')
}
// The caller looks these up, and reports only which have a receipt, never whose it is.
export function enrollments(ids: unknown) {
  const list = z.array(z.string().max(40)).max(121).safeParse(ids)
  assert(list.success, 'Check the enrollment numbers.')
  return [...new Set(list.data.map((id) => enrollment(id.trim())))].filter(Boolean)
}
// Compressed objects are unpacked in full while a PDF loads, so measure them first.
function checkPacked(input: Buffer) {
  let left = 30000000
  const text = input.toString('latin1')
  for (const match of text.matchAll(/stream\r?\n/g)) {
    if (text.slice(match.index - 3, match.index) === 'end') continue
    const before = text.slice(Math.max(0, match.index - 4000), match.index)
    const dict = before
      .slice(before.lastIndexOf('obj') + 3)
      .replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (!/\/(ObjStm|XRef)\b/.test(dict)) continue
    const filters = dict.match(/\/\w*(?:Decode|Crypt)\b/g) || []
    assert(filters.length < 2 && !filters.some((f) => f !== '/FlateDecode'), 'Unsupported PDF.')
    if (filters.length)
      left -= inflateSync(input.subarray(match.index + match[0].length), {
        maxOutputLength: left,
      }).length
    assert(left > 0, 'The PDF is too large.')
  }
}
// Look inside compressed objects and disguised names, which a text search cannot see.
function scripted(doc: PDFDocument) {
  const name = (v?: PDFObject) => (v instanceof PDFName ? v.asString().slice(1) : '')
  const queue = doc.context.enumerateIndirectObjects().map(([, value]) => value)
  for (let value = queue.pop(); value; value = queue.pop()) {
    if (value instanceof PDFArray) queue.push(...value.asArray())
    const dict = value instanceof PDFStream ? value.dict : value
    if (!(dict instanceof PDFDict)) continue
    for (const [key, child] of dict.entries()) {
      if (['JavaScript', 'JS', 'EmbeddedFiles'].includes(name(key))) return true
      if (['JavaScript', 'Launch', 'RichMedia'].includes(name(child))) return true
      queue.push(child)
    }
  }
}
export async function upload(value: unknown, photo = false): Promise<StoredFile> {
  assert(
    typeof value === 'string' && value.length <= 4050000 && /^[a-zA-Z0-9+/]+={0,2}$/.test(value),
    'Choose a valid file up to 3 MB.',
  )
  const input = Buffer.from(value, 'base64')
  const id = random()
  if (!photo && input.subarray(0, 5).toString() === '%PDF-') {
    assert(input.length <= 2000000, 'PDF receipts must be 2 MB or smaller.')
    try {
      checkPacked(input)
      const doc = await PDFDocument.load(input, { updateMetadata: false })
      assert(doc.getPageCount() > 0 && doc.getPageCount() <= 10, 'Invalid receipt length.')
      assert(
        !/\/(JavaScript|JS|Launch|EmbeddedFiles|OpenAction|RichMedia)\b/.test(
          input.toString('latin1'),
        ),
        'Interactive files are not supported.',
      )
      assert(!scripted(doc), 'Interactive files are not supported.')
    } catch {
      throw new Rejection('Choose a readable, non-interactive PDF of at most 10 pages.')
    }
    return { id, kind: 'stage', bytes: input, mime: 'application/pdf' }
  }
  try {
    const im = sharp(input, { limitInputPixels: 40000000, failOn: 'warning' })
    const info = await im.metadata()
    assert(['png', 'jpeg'].includes(info.format), 'Unsupported format.')
    const max = photo ? 1600 : 1900
    const bytes = await im
      .rotate()
      .resize(max, max, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: photo ? 78 : 87 })
      .toBuffer()
    assert(bytes.length <= 2000000, 'Too large.')
    return { id, kind: photo ? 'photo' : 'stage', bytes, mime: 'image/jpeg' }
  } catch {
    throw new Rejection('Use a readable PNG, JPG or JPEG image. Try a smaller image if needed.')
  }
}
const proof = z.object({
  upload: z
    .string()
    .regex(/^[\w-]{32}$/)
    .optional(),
  code: z.string().trim().max(60).optional(),
})
// Lists the saved receipts in roster order. Students exempt from the fee may have none.
export function teamReceipts(entry: Entry, office: Payments): ReceiptRecord[] {
  const byCode = new Map(office.fees.map((f) => [f.code, f]))
  return participants(entry).flatMap((person, index) => {
    const key = entry.feeKeys?.[index]
    if (!key && exempt(person)) return []
    const fee = byCode.get(key || '')
    assert(
      fee && enrollment(fee.id) === enrollment(person.id),
      'Missing or mismatched receipt for ' + person.name,
      409,
    )
    const { code, ...record } = fee
    return record
  })
}
async function attach(p: Person, value: unknown, o: Office, files: Files) {
  const result = proof.safeParse(value)
  const active = o.fees.findLast((f) => enrollment(f.id) === enrollment(p.id))
  if (active) {
    // One receipt covers every sport, so a second upload for the same enrollment is not needed.
    const extra = result.data?.upload
    if (extra && (await files.claim(extra))) await files.remove(extra)
    return active
  }
  const upload = result.data?.upload
  assert(upload, p.name + ' — attach your ERP receipt. None is saved for this enrollment number.')
  const bytes = await files.claim(upload)
  assert(bytes, p.name + ' — please reattach the receipt. The upload expired or was already used.')
  const digest = hash(bytes)
  assert(
    !o.fees.some((f) => f.hash === digest),
    p.name + ' — this receipt is already saved for another student. Attach your own receipt.',
    409,
  )
  const data = {
    file: upload,
    hash: digest,
    size: bytes.length,
    mime: bytes[0] === 37 ? 'application/pdf' : 'image/jpeg',
    submitted: new Date().toISOString(),
    status: 'received' as const,
  }
  const fee: Payment = {
    ...data,
    id: p.id,
    name: p.name,
    code: randomBytes(12).toString('hex').toUpperCase(),
  }
  o.fees.push(fee)
  return fee
}
export function view(e: Entry, o: Payments, student = false): Entry {
  const { feeKeys, access, ...entry } = e
  const people = participants(e)
  const fees: StudentFee[] = (feeKeys || []).flatMap((k, i) => {
    const f = o.fees.find((f) => f.code === k)
    // Without its payment record an entry reads “Receipt missing” instead of breaking the list.
    if (!f) return []
    return {
      id: f.id,
      // A reused receipt must not reveal the name on it to whoever submitted this roster.
      name: (student && people[i]?.name) || f.name,
      status: 'received',
      code: student ? f.code : '',
    }
  })
  return { ...entry, fees, cancelled: o.cancelled.includes(e.id), ...(student ? { access } : {}) }
}
export async function registerFees(
  e: Entry,
  proofs: unknown,
  o: Office,
  files: Files,
  previous?: Entry,
) {
  const people = participants(e)
  assert(
    Array.isArray(proofs) && proofs.length === people.length,
    'Every participant needs a ₹200 ERP receipt.',
  )
  e.feeKeys = []
  // Only an admin edit can retain a receipt, and only for the original enrollment.
  const retained = new Map(
    (previous?.feeKeys || []).filter(Boolean).map((key) => {
      const fee = o.fees.find((f) => f.code === key)
      assert(fee, 'Original payment missing.', 409)
      return [enrollment(fee.id), key]
    }),
  )
  for (const [i, p] of people.entries()) {
    const existing = retained.get(enrollment(p.id))
    // An empty key keeps the list in roster order. A receipt sent anyway is still saved.
    if (!existing && !proofs[i] && exempt(p)) {
      e.feeKeys.push('')
      continue
    }
    e.feeKeys.push(existing || (await attach(p, proofs[i], o, files)).code)
  }
}
