import { supabaseRoot } from './supabase-ca.js'

// A server-side transaction pooler URI, never a browser API URL or an API key.
export function supabaseUrl(env: Record<string, string | undefined>) {
  const candidate = (env.SUPABASE_DB_URL || env.DATABASE_URL || env.POSTGRES_URL)?.trim()
  if (!candidate) return
  try {
    const url = new URL(candidate)
    if (
      !['postgresql:', 'postgres:'].includes(url.protocol) ||
      !url.hostname.endsWith('.pooler.supabase.com') ||
      url.port !== '6543' ||
      !url.username.includes('.') ||
      !url.password ||
      /^\[YOUR[-_ ](?:DATABASE[-_ ])?PASSWORD\]$/i.test(decodeURIComponent(url.password)) ||
      !url.pathname.slice(1) ||
      url.hash
    )
      return
    // The integration may append client-specific flags. Use our own TLS and pooling settings.
    url.search = ''
    return url.href
  } catch {
    // Don't include the supplied URI or the URL parser error in logs.
    return
  }
}

export const poolerTls = { ca: supabaseRoot, rejectUnauthorized: true }
