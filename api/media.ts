import type { Res } from './_lib/http.js'
import { ApiError, assertCsrf, assertMethod, fail, ok, queryParam, readBody, type Req } from './_lib/http.js'
import { requireAuth } from './_lib/auth.js'
import { db, throwIfDbError } from './_lib/supabase.js'
import { toMediaSummary } from './_lib/serialize.js'
import { ensureMedia } from './_lib/media.js'
import { rateLimit } from './_lib/ratelimit.js'

export default async function handler(req: Req, res: Res) {
  try {
    const auth = await requireAuth(req)
    const supa = db()

    if (req.method === 'GET') {
      const id = queryParam(req, 'id')
      const ids = queryParam(req, 'ids')
      if (id) {
        const { data } = await supa.from('rf_media_items').select('*').eq('id', id).maybeSingle()
        if (!data) throw new ApiError(404, 'not_found', 'Media item is not cached.')
        ok(res, { media: toMediaSummary(data) })
        return
      }
      if (ids) {
        const list = ids.split(',').slice(0, 50).filter(Boolean)
        const { data, error } = await supa.from('rf_media_items').select('*').in('id', list)
        throwIfDbError(error)
        ok(res, { items: (data ?? []).map(toMediaSummary) })
        return
      }
      const { data, error } = await supa
        .from('rf_media_items')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(24)
      throwIfDbError(error)
      ok(res, { items: (data ?? []).map(toMediaSummary) })
      return
    }

    assertMethod(req, 'POST')
    assertCsrf(req)
    await rateLimit(`media-write:${auth.user.id}`, 120, 600)
    const body = (await readBody(req)) as { item?: unknown; items?: unknown }
    if (Array.isArray(body?.items)) {
      const ids: string[] = []
      for (const item of body.items.slice(0, 20)) {
        ids.push(await ensureMedia(supa, item))
      }
      ok(res, { ids })
      return
    }
    if (!body?.item) throw new ApiError(400, 'invalid_media', 'Send a media item.')
    const id = await ensureMedia(supa, body.item)
    ok(res, { id })
  } catch (error) {
    fail(res, error)
  }
}
