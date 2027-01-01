import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import sharp from 'sharp'
import { PDFDocument } from 'pdf-lib'
import { z } from 'zod'
import {
  enrollment,
  participants,
  type Entry,
  type Payment,
  type Person,
  type ReceiptRecord,
  type StudentFee,
} from '../src/domain.js'
import type { Files, Office, StoredFile } from './store.js'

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
export const studentName = (s: string) =>
  s.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase()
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
      const doc = await PDFDocument.load(input, { updateMetadata: false })
      assert(doc.getPageCount() > 0 && doc.getPageCount() <= 10, 'Invalid receipt length.')
      assert(
        !/\/(JavaScript|JS|Launch|EmbeddedFiles|OpenAction|RichMedia)\b/.test(
          input.toString('latin1'),
        ),
        'Interactive files are not supported.',
      )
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
const same = (f: Payment, p: Person) =>
  enrollment(f.id) === enrollment(p.id) && studentName(f.name) === studentName(p.name)
export function teamReceipts(entry: Entry, office: Office): ReceiptRecord[] {
  const byCode = new Map(office.fees.map((f) => [f.code, f]))
  return participants(entry).map((person, index) => {
    const fee = byCode.get(entry.feeKeys?.[index] || '')
    assert(
      fee && enrollment(fee.id) === enrollment(person.id),
      'Missing or mismatched receipt for ' + person.name,
      409,
    )
    const { code, ...record } = fee
    return record
  })
}
export async function attach(
  p: Person,
  value: unknown,
  o: Office,
  files: Files,
  replacement?: Payment,
) {
  const result = proof.safeParse(value)
  const message = p.name + ' — attach your ERP receipt or use your private payment code.'
  assert(result.success, message)
  const { upload, code } = result.data
  const active = o.fees.find(
    (f) => enrollment(f.id) === enrollment(p.id) && f.status !== 'rejected',
  )
  if (!upload) {
    assert(
      !replacement && active && same(active, p) && code && equal(active.code, code.toUpperCase()),
      message,
    )
    return active
  }
  const bytes = await files.claim(upload)
  assert(bytes, p.name + ' — please reattach the receipt. The upload expired or was already used.')
  const digest = hash(bytes)
  const existing = o.fees.find((f) => f.hash === digest && f.status !== 'rejected')
  if (existing || active) {
    assert(
      !replacement && existing && existing === active && same(existing, p),
      p.name +
        ' — receipt or enrollment already in use. Use the original receipt, private payment code or contact the organizers.',
      409,
    )
    await files.remove(upload)
    return existing
  }
  const data = {
    file: upload,
    hash: digest,
    size: bytes.length,
    mime: bytes[0] === 37 ? 'application/pdf' : 'image/jpeg',
    submitted: new Date().toISOString(),
    status: 'pending' as const,
  }
  if (replacement) {
    assert(
      replacement.status === 'rejected' && same(replacement, p),
      'Only rejected receipts may be replaced.',
    )
    await files.remove(replacement.file)
    Object.assign(replacement, data, {
      reason: undefined,
      reference: undefined,
      reviewed: undefined,
    })
    return replacement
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
export function view(e: Entry, o: Office, student = false): Entry {
  const { feeKeys, access, ...entry } = e
  const fees: StudentFee[] = (feeKeys || []).map((k) => {
    const f = o.fees.find((f) => f.code === k)!
    return {
      id: f.id,
      name: f.name,
      status: f.status,
      reason: f.reason,
      code: student ? f.code : '',
    }
  })
  return { ...entry, fees, cancelled: o.cancelled.includes(e.id), ...(student ? { access } : {}) }
}
export function review(o: Office, b: Record<string, unknown>) {
  const fee = o.fees.find((f) => f.file === b.file)
  assert(
    fee && fee.status === 'pending',
    'Receipt already reviewed or changed. Refresh the list.',
    409,
  )
  if (b.decision === 'approve') {
    assert(b.checked === true, 'Check the student, event, and ₹200 payment in ERP first.')
    const ref = typeof b.reference === 'string' ? b.reference.trim().toUpperCase() : ''
    assert(
      /^[A-Z0-9/._ -]{4,80}$/.test(ref) && ref.replace(/[^A-Z0-9]/g, '').length >= 4,
      'Enter the unique ERP transaction number.',
    )
    const norm = (v: string) => v.replace(/[^A-Z0-9]/g, '')
    assert(
      !o.fees.some((f) => f.status === 'approved' && norm(f.reference || '') === norm(ref)),
      'That ERP transaction is already credited to a student.',
      409,
    )
    fee.status = 'approved'
    fee.reference = ref
  } else {
    assert(
      b.decision === 'reject' &&
        typeof b.reason === 'string' &&
        b.reason.trim() &&
        b.reason.length <= 180,
      'Give a short reason for rejection.',
    )
    fee.status = 'rejected'
    fee.reason = b.reason.trim()
  }
  fee.reviewed = new Date().toISOString()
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
    'Every participant needs a ₹200 ERP receipt or private payment code.',
  )
  e.feeKeys = []
  // Only an admin edit can retain a receipt, and only for the original enrollment.
  const retained = new Map(
    (previous?.feeKeys || []).map((key) => {
      const fee = o.fees.find((f) => f.code === key)
      assert(fee, 'Original payment missing.', 409)
      return [enrollment(fee.id), key]
    }),
  )
  for (const [i, p] of people.entries()) {
    const existing = retained.get(enrollment(p.id))
    e.feeKeys.push(existing || (await attach(p, proofs[i], o, files)).code)
  }
}
