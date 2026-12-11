import type { Res } from '../_lib/http.js'
import {
  ApiError,
  assertCsrf,
  assertMethod,
  clientIp,
  fail,
  json,
  ok,
  queryParam,
  readBody,
  type Req,
} from '../_lib/http.js'
import { db, throwIfDbError } from '../_lib/supabase.js'
import {
  createSession,
  destroySession,
  getAuth,
  hashPassword,
  requireAuth,
  requirePasswordStrength,
  toPublicUser,
  verifyPassword,
} from '../_lib/auth.js'
import { rateLimit } from '../_lib/ratelimit.js'
import { toMediaSummary, toProgressEntry, toSettings } from '../_lib/serialize.js'
import {
  formatZodError,
  loginSchema,
  profileSchema,
  registerSchema,
  settingsSchema,
} from '../../src/lib/validation.js'

export default async function handler(req: Req, res: Res) {
  try {
    const action = String(queryParam(req, 'action') ?? '')
    if (!action) throw new ApiError(404, 'not_found', 'Unknown auth action.')
    await route(action, req, res)
  } catch (error) {
    fail(res, error)
  }
}

async function route(action: string, req: Req, res: Res) {
  switch (action) {
    case 'register':
      return register(req, res)
    case 'login':
      return login(req, res)
    case 'logout':
      return logout(req, res)
    case 'me':
      return me(req, res)
    case 'profile':
      return updateProfile(req, res)
    case 'password':
      return changePassword(req, res)
    case 'settings':
      return updateSettings(req, res)
    case 'sessions':
      return sessions(req, res)
    case 'delete':
      return deleteAccount(req, res)
    case 'export':
      return exportData(req, res)
    default:
      throw new ApiError(404, 'not_found', 'Unknown auth action.')
  }
}

async function register(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  await rateLimit(`register:${clientIp(req)}`, 8, 900)
  const parsed = registerSchema.safeParse(await readBody(req))
  if (!parsed.success) {
    throw new ApiError(400, 'validation_failed', 'Check the form and try again.', formatZodError(parsed.error))
  }
  const { email, password, username, displayName } = parsed.data
  const supa = db()

  // Two separate equality lookups: building an `or` filter from user input
  // would let a crafted email inject extra filter terms.
  const [emailClash, usernameClash] = await Promise.all([
    supa.from('rf_users').select('id').eq('email', email).maybeSingle(),
    supa.from('rf_users').select('id').ilike('username', username).maybeSingle(),
  ])
  if (emailClash.error) throwIfDbError(emailClash.error)
  if (emailClash.data) {
    throw new ApiError(409, 'email_taken', 'An account with that email already exists.')
  }
  if (usernameClash.data) {
    throw new ApiError(409, 'username_taken', 'That username is taken.')
  }

  const { data: created, error } = await supa
    .from('rf_users')
    .insert({
      email,
      username,
      password_hash: hashPassword(password),
      display_name: displayName || username,
    })
    .select('*')
    .single()
  if (error) {
    if (error.message.includes('duplicate key')) {
      throw new ApiError(409, 'account_exists', 'That email or username is already in use.')
    }
    throwIfDbError(error)
  }

  await supa.from('rf_user_settings').upsert({ user_id: created.id })
  await supa.from('rf_user_activity').insert({ user_id: created.id, kind: 'account.created' })

  // Install official extensions by default so new accounts can browse immediately.
  const official = await supa
    .from('rf_extensions')
    .select('id, version')
    .eq('tier', 'official')
    .eq('status', 'active')
  for (const ext of official.data ?? []) {
    await supa.from('rf_installations').upsert(
      {
        user_id: created.id,
        extension_id: ext.id,
        installed_version: ext.version,
        enabled: true,
      },
      { onConflict: 'user_id,extension_id' },
    )
  }

  await createSession(req, res, created.id)
  const settings = await supa.from('rf_user_settings').select('*').eq('user_id', created.id).maybeSingle()
  ok(res, { user: toPublicUser(created), settings: toSettings(settings.data) })
}

async function login(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const ip = clientIp(req)
  await rateLimit(`login:${ip}`, 20, 900)
  const parsed = loginSchema.safeParse(await readBody(req))
  if (!parsed.success) {
    throw new ApiError(400, 'validation_failed', 'Enter your email and password.')
  }
  await rateLimit(`login:${parsed.data.email}`, 10, 900)
  const supa = db()
  const { data } = await supa.from('rf_users').select('*').eq('email', parsed.data.email).maybeSingle()
  const valid = data ? verifyPassword(parsed.data.password, data.password_hash) : false
  if (!data || !valid) {
    throw new ApiError(401, 'invalid_credentials', 'Email or password is not correct.')
  }
  await createSession(req, res, data.id)
  const settings = await supa.from('rf_user_settings').select('*').eq('user_id', data.id).maybeSingle()
  await supa.from('rf_user_activity').insert({ user_id: data.id, kind: 'account.login' })
  ok(res, { user: toPublicUser(data), settings: toSettings(settings.data) })
}

async function logout(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  await destroySession(req, res)
  ok(res, { ok: true })
}

async function me(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await getAuth(req)
  if (!auth) {
    ok(res, { user: null, settings: null })
    return
  }
  const supa = db()
  const [settings, watchlist, progress, installs] = await Promise.all([
    supa.from('rf_user_settings').select('*').eq('user_id', auth.user.id).maybeSingle(),
    supa.from('rf_watchlist').select('media_id', { count: 'exact', head: true }).eq('user_id', auth.user.id),
    supa
      .from('rf_playback_progress')
      .select('media_id', { count: 'exact', head: true })
      .eq('user_id', auth.user.id)
      .eq('completed', false),
    supa
      .from('rf_installations')
      .select('extension_id', { count: 'exact', head: true })
      .eq('user_id', auth.user.id),
  ])
  ok(res, {
    user: auth.user,
    settings: toSettings(settings.data),
    counts: {
      watchlist: watchlist.count ?? 0,
      inProgress: progress.count ?? 0,
      extensions: installs.count ?? 0,
    },
  })
}

async function updateProfile(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const parsed = profileSchema.safeParse(await readBody(req))
  if (!parsed.success) {
    throw new ApiError(400, 'validation_failed', 'Check the profile fields.', formatZodError(parsed.error))
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (parsed.data.username) update.username = parsed.data.username
  if (parsed.data.displayName !== undefined) update.display_name = parsed.data.displayName
  if (parsed.data.bio !== undefined) update.bio = parsed.data.bio
  if (parsed.data.avatarUrl !== undefined) update.avatar_url = parsed.data.avatarUrl

  const supa = db()
  if (parsed.data.username) {
    const clash = await supa
      .from('rf_users')
      .select('id')
      .ilike('username', parsed.data.username)
      .neq('id', auth.user.id)
      .maybeSingle()
    if (clash.data) throw new ApiError(409, 'username_taken', 'That username is taken.')
  }
  const { data, error } = await supa
    .from('rf_users')
    .update(update)
    .eq('id', auth.user.id)
    .select('*')
    .single()
  if (error?.message.includes('duplicate key')) {
    throw new ApiError(409, 'username_taken', 'That username is taken.')
  }
  throwIfDbError(error)
  ok(res, { user: toPublicUser(data) })
}

async function changePassword(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  await rateLimit(`password:${auth.user.id}`, 5, 900)
  const body = (await readBody(req)) as { currentPassword?: unknown; newPassword?: unknown }
  const current = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
  const next = typeof body?.newPassword === 'string' ? body.newPassword : ''
  requirePasswordStrength(next)
  const supa = db()
  const { data } = await supa.from('rf_users').select('password_hash').eq('id', auth.user.id).single()
  if (!data || !verifyPassword(current, data.password_hash)) {
    throw new ApiError(401, 'invalid_credentials', 'Your current password is not correct.')
  }
  const { error } = await supa
    .from('rf_users')
    .update({ password_hash: hashPassword(next), updated_at: new Date().toISOString() })
    .eq('id', auth.user.id)
  throwIfDbError(error)
  await supa.from('rf_sessions').delete().eq('user_id', auth.user.id).neq('id', auth.sessionId)
  await supa.from('rf_user_activity').insert({ user_id: auth.user.id, kind: 'account.password_changed' })
  ok(res, { ok: true })
}

async function updateSettings(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const parsed = settingsSchema.safeParse(await readBody(req))
  if (!parsed.success) {
    throw new ApiError(400, 'validation_failed', 'Check the settings values.', formatZodError(parsed.error))
  }
  const map: Record<string, string> = {
    theme: 'theme',
    accent: 'accent',
    density: 'density',
    language: 'language',
    autoplayNext: 'autoplay_next',
    rememberPosition: 'remember_position',
    defaultSpeed: 'default_speed',
    preferredSubtitle: 'preferred_subtitle',
    preferredAudio: 'preferred_audio',
    autoUpdateExtensions: 'auto_update_extensions',
    keepHistory: 'keep_history',
    storeSearchHistory: 'store_search_history',
    preferences: 'preferences',
  }
  const update: Record<string, unknown> = { user_id: auth.user.id, updated_at: new Date().toISOString() }
  for (const [key, column] of Object.entries(map)) {
    const value = (parsed.data as Record<string, unknown>)[key]
    if (value !== undefined) update[column] = value
  }
  const supa = db()
  const { data, error } = await supa
    .from('rf_user_settings')
    .upsert(update, { onConflict: 'user_id' })
    .select('*')
    .single()
  throwIfDbError(error)
  if (parsed.data.keepHistory === false) {
    await supa.from('rf_watch_history').delete().eq('user_id', auth.user.id)
  }
  ok(res, { settings: toSettings(data) })
}

async function sessions(req: Req, res: Res) {
  assertMethod(req, 'GET', 'POST')
  const auth = await requireAuth(req)
  const supa = db()
  if (req.method === 'GET') {
    const { data } = await supa
      .from('rf_sessions')
      .select('id, user_agent, created_at, last_seen_at, expires_at')
      .eq('user_id', auth.user.id)
      .order('last_seen_at', { ascending: false })
      .limit(20)
    ok(res, {
      sessions: (data ?? []).map((s) => ({
        id: s.id,
        userAgent: s.user_agent,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        expiresAt: s.expires_at,
        current: s.id === auth.sessionId,
      })),
    })
    return
  }
  assertCsrf(req)
  await supa.from('rf_sessions').delete().eq('user_id', auth.user.id).neq('id', auth.sessionId)
  ok(res, { ok: true })
}

async function deleteAccount(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const body = (await readBody(req)) as { password?: unknown }
  const password = typeof body?.password === 'string' ? body.password : ''
  const supa = db()
  const { data } = await supa.from('rf_users').select('password_hash').eq('id', auth.user.id).single()
  if (!data || !verifyPassword(password, data.password_hash)) {
    throw new ApiError(401, 'invalid_credentials', 'Confirm your password to delete the account.')
  }
  const { error } = await supa.from('rf_users').delete().eq('id', auth.user.id)
  throwIfDbError(error)
  await destroySession(req, res)
  ok(res, { ok: true })
}

async function exportData(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await requireAuth(req)
  const supa = db()
  const uid = auth.user.id
  const [settings, watchlist, favourites, collections, notes, progress, history, searches, installs] =
    await Promise.all([
      supa.from('rf_user_settings').select('*').eq('user_id', uid).maybeSingle(),
      supa.from('rf_watchlist').select('media_id, added_at, media:rf_media_items(*)').eq('user_id', uid),
      supa.from('rf_favourites').select('media_id, created_at, media:rf_media_items(*)').eq('user_id', uid),
      supa.from('rf_collections').select('*').eq('user_id', uid),
      supa.from('rf_library_notes').select('*').eq('user_id', uid),
      supa.from('rf_playback_progress').select('*, media:rf_media_items(*)').eq('user_id', uid),
      supa.from('rf_watch_history').select('*, media:rf_media_items(*)').eq('user_id', uid).limit(500),
      supa.from('rf_search_history').select('query, result_count, searched_at').eq('user_id', uid).limit(200),
      supa.from('rf_installations').select('extension_id, enabled, installed_version, installed_at').eq('user_id', uid),
    ])

  const ownCollectionIds = (collections.data ?? []).map((c) => c.id)
  // Read only this account's collection items. Fetching the whole table would
  // load other users' rows into memory.
  const collectionItems =
    ownCollectionIds.length > 0
      ? await supa.from('rf_collection_items').select('*').in('collection_id', ownCollectionIds)
      : { data: [] as any[] }

  const payload = {
    format: 'reelforge.export',
    version: 1,
    exportedAt: new Date().toISOString(),
    account: { username: auth.user.username, email: auth.user.email, createdAt: auth.user.createdAt },
    settings: toSettings(settings.data),
    extensions: installs.data ?? [],
    watchlist: (watchlist.data ?? []).map((w) => ({ media: toMediaSummary(w.media), addedAt: w.added_at })),
    favourites: (favourites.data ?? []).map((f) => ({ media: toMediaSummary(f.media), createdAt: f.created_at })),
    collections: (collections.data ?? []).map((c) => ({
      name: c.name,
      description: c.description,
      items: (collectionItems.data ?? [])
        .filter((i) => i.collection_id === c.id)
        .map((i) => ({ mediaId: i.media_id, note: i.note })),
    })),
    notes: notes.data ?? [],
    progress: (progress.data ?? []).map(toProgressEntry),
    history: history.data ?? [],
    searches: searches.data ?? [],
  }
  json(res, 200, payload, {
    'content-disposition': `attachment; filename="reelforge-export-${new Date().toISOString().slice(0, 10)}.json"`,
  })
}

