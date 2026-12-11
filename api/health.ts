import type { Res } from './_lib/http.js'
import { json, type Req } from './_lib/http.js'
import { databaseConfigured } from './_lib/supabase.js'

/**
 * Public health check.
 *
 * Returns only a status word. No version, no host names, no environment values,
 * no counts. Details live behind /api/admin/diagnostics.
 */
export default function handler(_req: Req, res: Res) {
  const configured = databaseConfigured()
  json(res, configured ? 200 : 503, {
    status: configured ? 'ok' : 'degraded',
  })
}
