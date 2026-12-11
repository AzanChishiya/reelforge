import type { Res } from './_lib/http.js'
import { ApiError, assertCsrf, assertMethod, clientIp, fail, ok, readBody, type Req } from './_lib/http.js'
import { db } from './_lib/supabase.js'
import { rateLimit } from './_lib/ratelimit.js'
import { getAuth } from './_lib/auth.js'
import { z } from 'zod'

const eventSchema = z.object({
  kind: z.enum(['error', 'playback', 'extension', 'performance', 'cache', 'api']),
  name: z.string().trim().min(1).max(80),
  durationMs: z.number().min(0).max(600_000).nullable().optional(),
  meta: z.record(z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
})

/** Privacy-conscious operational diagnostics. No URLs, emails or titles. */
export default async function handler(req: Req, res: Res) {
  try {
    assertMethod(req, 'POST')
    assertCsrf(req)
    await rateLimit(`events:${clientIp(req)}`, 60, 600)
    const parsed = eventSchema.safeParse(await readBody(req))
    if (!parsed.success) throw new ApiError(400, 'validation_failed', 'Event payload is not valid.')
    const auth = await getAuth(req)
    const { error } = await db().from('rf_app_events').insert({
      kind: parsed.data.kind,
      name: parsed.data.name.slice(0, 80),
      duration_ms: parsed.data.durationMs ?? null,
      meta: { ...(parsed.data.meta ?? {}), authenticated: Boolean(auth) },
    })
    if (error) console.error('[events] insert failed')
    ok(res, { recorded: true })
  } catch (error) {
    fail(res, error)
  }
}
