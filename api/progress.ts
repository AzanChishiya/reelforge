import type { Res } from './_lib/http.js'
import {
  ApiError,
  assertCsrf,
  assertMethod,
  fail,
  ok,
  queryParam,
  readBody,
  type Req,
} from './_lib/http.js'
import { requireAuth } from './_lib/auth.js'
import { db, throwIfDbError } from './_lib/supabase.js'
import { progressSchema } from '../src/lib/validation.js'
import { toProgressEntry } from './_lib/serialize.js'
import { ensureMedia, joinMedia, requireMediaId } from './_lib/media.js'
import { rateLimit } from './_lib/ratelimit.js'

export default async function handler(req: Req, res: Res) {
  try {
    const auth = await requireAuth(req)
    const supa = db()
    const uid = auth.user.id

    if (req.method === 'GET') {
      const mediaId = queryParam(req, 'mediaId')
      let query = supa
        .from('rf_playback_progress')
        .select('*, media:rf_media_items(*)')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false })
        .limit(30)
      if (mediaId) query = query.eq('media_id', mediaId)
      const { data, error } = await query
      throwIfDbError(error)
      ok(res, { progress: joinMedia(data).map(toProgressEntry) })
      return
    }

    assertCsrf(req)
    if (req.method === 'DELETE') {
      const mediaId = requireMediaId(queryParam(req, 'mediaId'))
      const { error } = await supa
        .from('rf_playback_progress')
        .delete()
        .eq('user_id', uid)
        .eq('media_id', mediaId)
      throwIfDbError(error)
      ok(res, { ok: true })
      return
    }

    assertMethod(req, 'POST')
    await rateLimit(`progress:${uid}`, 240, 600)
    const parsed = progressSchema.safeParse(await readBody(req))
    if (!parsed.success) {
      throw new ApiError(400, 'validation_failed', 'Progress payload is not valid.')
    }
    const input = parsed.data
    const id = await ensureMedia(supa, input.media)
    const now = new Date().toISOString()
    const row = {
      user_id: uid,
      media_id: id,
      episode_id: input.episodeId,
      position_seconds: Math.round(input.positionSeconds),
      duration_seconds: input.durationSeconds ? Math.round(input.durationSeconds) : null,
      completed: input.completed,
      updated_at: now,
    }
    const { error } = await supa
      .from('rf_playback_progress')
      .upsert(row, { onConflict: 'user_id,media_id,episode_id' })
    throwIfDbError(error)

    const settings = await supa
      .from('rf_user_settings')
      .select('keep_history')
      .eq('user_id', uid)
      .maybeSingle()
    const keepHistory = settings.data?.keep_history ?? true
    if (keepHistory) {
      // One history row per media/episode per 30 minutes keeps the table small.
      const since = new Date(Date.now() - 30 * 60_000).toISOString()
      const existing = await supa
        .from('rf_watch_history')
        .select('id')
        .eq('user_id', uid)
        .eq('media_id', id)
        .eq('episode_id', input.episodeId)
        .gte('watched_at', since)
        .order('watched_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (existing.data) {
        await supa
          .from('rf_watch_history')
          .update({
            position_seconds: row.position_seconds,
            duration_seconds: row.duration_seconds,
            completed: row.completed,
            watched_at: now,
          })
          .eq('id', existing.data.id)
      } else {
        await supa.from('rf_watch_history').insert({
          user_id: uid,
          media_id: id,
          episode_id: input.episodeId,
          position_seconds: row.position_seconds,
          duration_seconds: row.duration_seconds,
          completed: row.completed,
          watched_at: now,
        })
      }
    }
    ok(res, { mediaId: id, episodeId: input.episodeId, savedAt: now })
  } catch (error) {
    fail(res, error)
  }
}
