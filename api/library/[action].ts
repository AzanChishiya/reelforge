import { z } from 'zod'
import type { Res } from '../_lib/http.js'
import {
  ApiError,
  assertCsrf,
  assertMethod,
  clientIp,
  fail,
  ok,
  queryParam,
  readBody,
  type Req,
} from '../_lib/http.js'
import { requireAuth } from '../_lib/auth.js'
import { db, throwIfDbError } from '../_lib/supabase.js'
import { collectionSchema, formatZodError } from '../../src/lib/validation.js'
import { toHistoryEntry, toMediaSummary, toProgressEntry } from '../_lib/serialize.js'
import { ensureMedia, joinMedia, requireMediaId } from '../_lib/media.js'
import { rateLimit } from '../_lib/ratelimit.js'

export default async function handler(req: Req, res: Res) {
  try {
    const action = String(queryParam(req, 'action') ?? '')
    await route(action, req, res)
  } catch (error) {
    fail(res, error)
  }
}

async function route(action: string, req: Req, res: Res) {
  switch (action) {
    case 'summary':
      return summary(req, res)
    case 'watchlist':
      return toggleList('rf_watchlist', 'added_at', req, res)
    case 'favourites':
      return toggleList('rf_favourites', 'created_at', req, res)
    case 'collections':
      return collections(req, res)
    case 'collection-items':
      return collectionItems(req, res)
    case 'notes':
      return notes(req, res)
    default:
      throw new ApiError(404, 'not_found', 'Unknown library action.')
  }
}

async function summary(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  const [watchlist, favourites, collections, progress, history, notes] = await Promise.all([
    supa
      .from('rf_watchlist')
      .select('media_id, added_at, media:rf_media_items(*)')
      .eq('user_id', uid)
      .order('added_at', { ascending: false })
      .limit(200),
    supa
      .from('rf_favourites')
      .select('media_id, created_at, media:rf_media_items(*)')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(200),
    supa.from('rf_collections').select('*').eq('user_id', uid).order('created_at', { ascending: true }),
    supa
      .from('rf_playback_progress')
      .select('*, media:rf_media_items(*)')
      .eq('user_id', uid)
      .eq('completed', false)
      .order('updated_at', { ascending: false })
      .limit(20),
    supa
      .from('rf_watch_history')
      .select('*, media:rf_media_items(*)')
      .eq('user_id', uid)
      .order('watched_at', { ascending: false })
      .limit(20),
    supa.from('rf_library_notes').select('*').eq('user_id', uid),
  ])

  const ownCollections = collections.data ?? []
  const ownIds = ownCollections.map((c) => c.id)
  // Scope the item query to this account's collections instead of loading the
  // whole table and filtering afterwards.
  const items =
    ownIds.length > 0
      ? await supa.from('rf_collection_items').select('*').in('collection_id', ownIds)
      : { data: [] as any[] }
  const allItems = items.data ?? []

  ok(res, {
    watchlist: joinMedia(watchlist.data).map((w) => ({
      media: toMediaSummary(w.media),
      addedAt: w.added_at,
    })),
    favourites: joinMedia(favourites.data).map((f) => ({
      media: toMediaSummary(f.media),
      addedAt: f.created_at,
    })),
    collections: ownCollections.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      createdAt: c.created_at,
      itemCount: allItems.filter((i) => i.collection_id === c.id).length,
    })),
    collectionItems: allItems,
    progress: joinMedia(progress.data).map(toProgressEntry),
    history: joinMedia(history.data).map(toHistoryEntry),
    notes: (notes.data ?? []).map((n) => ({ mediaId: n.media_id, note: n.note })),
  })
}

async function toggleList(table: string, timestampColumn: string, req: Req, res: Res) {
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  if (req.method === 'GET') {
    const { data, error } = await supa
      .from(table)
      .select(`media_id, ${timestampColumn}, media:rf_media_items(*)`)
      .eq('user_id', uid)
      .order(timestampColumn, { ascending: false })
      .limit(300)
    throwIfDbError(error)
    ok(res, {
      items: joinMedia(data).map((row: any) => ({
        media: toMediaSummary(row.media),
        addedAt: row[timestampColumn],
      })),
    })
    return
  }
  assertMethod(req, 'POST', 'DELETE')
  assertCsrf(req)
  const body = (await readBody(req)) as { mediaId?: unknown; media?: unknown }
  const mediaId = requireMediaId(body?.mediaId)
  if (req.method === 'DELETE') {
    const { error } = await supa.from(table).delete().eq('user_id', uid).eq('media_id', mediaId)
    throwIfDbError(error)
    ok(res, { mediaId, active: false })
    return
  }
  if (body?.media === undefined) {
    throw new ApiError(400, 'media_required', 'Send the media item with the request.')
  }
  await ensureMedia(supa, body.media)
  const { error } = await supa
    .from(table)
    .upsert({ user_id: uid, media_id: mediaId }, { onConflict: 'user_id,media_id', ignoreDuplicates: true })
  throwIfDbError(error)
  ok(res, { mediaId, active: true })
}

async function collections(req: Req, res: Res) {
  assertMethod(req, 'GET', 'POST', 'DELETE')
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  if (req.method === 'GET') {
    const { data, error } = await supa
      .from('rf_collections')
      .select('*, items:rf_collection_items(count)')
      .eq('user_id', uid)
      .order('created_at', { ascending: true })
    throwIfDbError(error)
    ok(res, {
      collections: (data ?? []).map((c: any) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        createdAt: c.created_at,
        itemCount: c.items?.[0]?.count ?? 0,
      })),
    })
    return
  }
  if (req.method === 'DELETE') {
    assertCsrf(req)
    const id = String(queryParam(req, 'id') ?? '')
    if (!z.string().uuid().safeParse(id).success) {
      throw new ApiError(400, 'invalid_id', 'Collection id is not valid.')
    }
    const { error } = await supa.from('rf_collections').delete().eq('id', id).eq('user_id', uid)
    throwIfDbError(error)
    ok(res, { ok: true })
    return
  }
  assertCsrf(req)
  await rateLimit(`collections:${uid}`, 40, 600)
  const parsed = collectionSchema.safeParse(await readBody(req))
  if (!parsed.success) {
    throw new ApiError(400, 'validation_failed', 'Check the collection fields.', formatZodError(parsed.error))
  }
  const { data, error } = await supa
    .from('rf_collections')
    .insert({ user_id: uid, name: parsed.data.name, description: parsed.data.description ?? null })
    .select('*')
    .single()
  if (error?.message.includes('duplicate key')) {
    throw new ApiError(409, 'duplicate_name', 'You already have a collection with that name.')
  }
  throwIfDbError(error)
  ok(res, {
    collection: {
      id: data.id,
      name: data.name,
      description: data.description,
      createdAt: data.created_at,
      itemCount: 0,
    },
  })
}

async function collectionItems(req: Req, res: Res) {
  assertMethod(req, 'GET', 'POST', 'DELETE')
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  const body = req.method === 'GET' ? null : ((await readBody(req)) as Record<string, unknown> | null)
  const collectionId = String(queryParam(req, 'collectionId') ?? (typeof body?.collectionId === 'string' ? body.collectionId : ''))
  if (!z.string().uuid().safeParse(collectionId).success) {
    throw new ApiError(400, 'invalid_id', 'Collection id is not valid.')
  }
  const owned = await supa.from('rf_collections').select('id').eq('id', collectionId).eq('user_id', uid).maybeSingle()
  if (!owned.data) throw new ApiError(404, 'not_found', 'Collection not found.')

  if (req.method === 'GET') {
    const { data, error } = await supa
      .from('rf_collection_items')
      .select('*, media:rf_media_items(*)')
      .eq('collection_id', collectionId)
      .order('position', { ascending: true })
    throwIfDbError(error)
    ok(res, {
      items: (data ?? []).filter((i: any) => i.media).map((i: any) => ({ media: toMediaSummary(i.media), note: i.note })),
    })
    return
  }
  assertCsrf(req)
  const mediaId = requireMediaId(body?.mediaId)
  if (req.method === 'DELETE') {
    const { error } = await supa
      .from('rf_collection_items')
      .delete()
      .eq('collection_id', collectionId)
      .eq('media_id', mediaId)
    throwIfDbError(error)
    ok(res, { ok: true })
    return
  }
  if (body?.media !== undefined) await ensureMedia(supa, body.media)
  const { error } = await supa.from('rf_collection_items').upsert(
    {
      collection_id: collectionId,
      media_id: mediaId,
      note: typeof body?.note === 'string' ? body.note.slice(0, 500) : null,
    },
    { onConflict: 'collection_id,media_id' },
  )
  throwIfDbError(error)
  ok(res, { ok: true })
}

async function notes(req: Req, res: Res) {
  assertMethod(req, 'GET', 'POST', 'DELETE')
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  if (req.method === 'GET') {
    const { data } = await supa.from('rf_library_notes').select('*').eq('user_id', uid)
    ok(res, { notes: (data ?? []).map((n) => ({ mediaId: n.media_id, note: n.note })) })
    return
  }
  assertCsrf(req)
  await rateLimit(`notes:${clientIp(req)}`, 60, 600)
  const body = (await readBody(req)) as { mediaId?: unknown; media?: unknown; note?: unknown }
  const mediaId = requireMediaId(body?.mediaId)
  if (req.method === 'DELETE') {
    const { error } = await supa.from('rf_library_notes').delete().eq('user_id', uid).eq('media_id', mediaId)
    throwIfDbError(error)
    ok(res, { ok: true })
    return
  }
  if (body?.media !== undefined) await ensureMedia(supa, body.media)
  const note = typeof body?.note === 'string' ? body.note.slice(0, 2000) : ''
  const { error } = await supa
    .from('rf_library_notes')
    .upsert({ user_id: uid, media_id: mediaId, note, updated_at: new Date().toISOString() }, { onConflict: 'user_id,media_id' })
  throwIfDbError(error)
  ok(res, { ok: true })
}
