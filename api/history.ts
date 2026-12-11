import type { Res } from './_lib/http.js'
import { z } from 'zod'
import { ApiError, assertCsrf, assertMethod, fail, ok, queryParam, type Req } from './_lib/http.js'
import { requireAuth } from './_lib/auth.js'
import { db, throwIfDbError } from './_lib/supabase.js'
import { toHistoryEntry } from './_lib/serialize.js'
import { joinMedia } from './_lib/media.js'

export default async function handler(req: Req, res: Res) {
  try {
    const auth = await requireAuth(req)
    const supa = db()
    const uid = auth.user.id
    assertMethod(req, 'GET', 'DELETE')

    if (req.method === 'GET') {
      const limit = Math.min(Number(queryParam(req, 'limit') ?? 60) || 60, 200)
      const { data, error } = await supa
        .from('rf_watch_history')
        .select('*, media:rf_media_items(*)')
        .eq('user_id', uid)
        .order('watched_at', { ascending: false })
        .limit(limit)
      throwIfDbError(error)
      ok(res, { history: joinMedia(data).map(toHistoryEntry) })
      return
    }

    assertCsrf(req)
    const id = queryParam(req, 'id')
    if (id === 'all') {
      const { error } = await supa.from('rf_watch_history').delete().eq('user_id', uid)
      throwIfDbError(error)
      ok(res, { cleared: true })
      return
    }
    if (!id) throw new ApiError(400, 'invalid_id', 'History item id is required.')
    // The column is a uuid. A non-uuid string would make Postgres fail with a
    // 500, so reject it first.
    if (!z.string().uuid().safeParse(id).success) {
      throw new ApiError(400, 'invalid_id', 'History item id is not valid.')
    }
    const { error } = await supa.from('rf_watch_history').delete().eq('id', id).eq('user_id', uid)
    throwIfDbError(error)
    ok(res, { removed: id })
  } catch (error) {
    fail(res, error)
  }
}
