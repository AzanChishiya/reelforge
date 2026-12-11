import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ApiError } from './http.js'

let cached: SupabaseClient | null = null

export function db(): SupabaseClient {
  if (cached) return cached
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new ApiError(
      503,
      'database_not_configured',
      'The database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    )
  }
  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-application-name': 'reelforge-api' } },
  })
  return cached
}

/** True when server-side database credentials exist. Used by health checks. */
export function databaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
}

export function throwIfDbError(error: { message: string } | null, code = 'database_error'): void {
  if (!error) return
  console.error('[db]', error.message)
  throw new ApiError(500, code, 'A database operation failed.')
}
