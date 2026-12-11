import type { Res } from './_lib/http.js'
import { ApiError, assertCsrf, assertMethod, fail, ok, queryParam, readBody, type Req } from './_lib/http.js'
import { requireAuth } from './_lib/auth.js'
import { db, throwIfDbError } from './_lib/supabase.js'
import { toMediaSummary } from './_lib/serialize.js'
import { searchHistorySchema } from '../src/lib/validation.js'
import { rateLimit } from './_lib/ratelimit.js'

export default async function handler(req: Req, res: Res) {
  try {
    if (req.method === 'POST') {
      const auth = await requireAuth(req)
      assertCsrf(req)
      await rateLimit(`search-history:${auth.user.id}`, 120, 600)
      const parsed = searchHistorySchema.safeParse(await readBody(req))
      if (!parsed.success) throw new ApiError(400, 'validation_failed', 'Search payload is not valid.')
      const supa = db()
      const settings = await supa
        .from('rf_user_settings')
        .select('store_search_history')
        .eq('user_id', auth.user.id)
        .maybeSingle()
      if (settings.data?.store_search_history !== false) {
        await supa.from('rf_search_history').insert({
          user_id: auth.user.id,
          query: parsed.data.query,
          result_count: parsed.data.resultCount,
        })
        const recent = await supa
          .from('rf_search_history')
          .select('id')
          .eq('user_id', auth.user.id)
          .order('searched_at', { ascending: false })
          .range(99, 199)
        if (recent.data?.length) {
          await supa
            .from('rf_search_history')
            .delete()
            .in('id', recent.data.map((r) => r.id))
        }
      }
      ok(res, { recorded: true })
      return
    }

    assertMethod(req, 'GET')
    const q = (queryParam(req, 'q') ?? '').trim().slice(0, 160)
    if (q.length < 2) {
      ok(res, { query: q, cached: [], library: [], watchlist: [], history: [] })
      return
    }
    const supa = db()
    const pattern = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`
    const { data: cached, error } = await supa
      .from('rf_media_items')
      .select('*')
      .ilike('title', pattern)
      .order('title', { ascending: true })
      .limit(24)
    throwIfDbError(error)

    const auth = await requireAuth(req).catch(() => null)
    let library: any[] = []
    let watchlist: any[] = []
    let history: any[] = []
    if (auth) {
      const uid = auth.user.id
      const [wl, hist, recent] = await Promise.all([
        supa.from('rf_watchlist').select('media_id, media:rf_media_items(*)').eq('user_id', uid).limit(200),
        supa
          .from('rf_watch_history')
          .select('id, media_id, watched_at, media:rf_media_items(*)')
          .eq('user_id', uid)
          .order('watched_at', { ascending: false })
          .limit(120),
        supa
          .from('rf_search_history')
          .select('query, searched_at')
          .eq('user_id', uid)
          .order('searched_at', { ascending: false })
          .limit(8),
      ])
      const needle = q.toLowerCase()
      watchlist = (wl.data ?? [])
        .filter((r: any) => r.media && String(r.media.title).toLowerCase().includes(needle))
        .map((r: any) => toMediaSummary(r.media))
      library = (wl.data ?? []).filter((r: any) => r.media).map((r: any) => toMediaSummary(r.media))
      history = (hist.data ?? [])
        .filter((r: any) => r.media && String(r.media.title).toLowerCase().includes(needle))
        .map((r: any) => ({ ...toMediaSummary(r.media), watchedAt: r.watched_at }))
      ok(res, {
        query: q,
        cached: (cached ?? []).map(toMediaSummary),
        library,
        watchlist,
        history,
        recentSearches: (recent.data ?? []).map((r) => r.query),
      })
      return
    }
    ok(res, { query: q, cached: (cached ?? []).map(toMediaSummary), library, watchlist, history })
  } catch (error) {
    fail(res, error)
  }
}
