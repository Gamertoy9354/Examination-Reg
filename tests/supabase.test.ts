import assert from 'node:assert/strict'
import { test } from 'node:test'
import { X509Certificate } from 'node:crypto'
import { poolerTls, supabaseUrl } from '../server/supabase.js'

const sample =
  'postgresql://postgres.testproject:sample%40example@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'
test('Supabase transaction pooler enforces TLS and preserves encoded credentials', () => {
  for (const key of ['DATABASE_URL', 'SUPABASE_DB_URL', 'POSTGRES_URL']) {
    assert.equal(supabaseUrl({ [key]: sample + '?sslmode=disable&pgbouncer=true' }), sample)
  }
  assert.equal(poolerTls.rejectUnauthorized, true)
  assert.match(new X509Certificate(poolerTls.ca).subject, /Supabase Root/)
})
test('invalid deployment settings fail closed', () => {
  for (const candidate of [
    undefined,
    '',
    'broken',
    'https://example.supabase.co',
    sample.replace('6543', '5432'),
    sample.replace('supabase.com', 'example.com'),
    sample.replace('sample%40example', '[YOUR-PASSWORD]'),
    sample.replace('sample%40example', ''),
  ])
    assert.equal(supabaseUrl({ DATABASE_URL: candidate }), undefined)
})
