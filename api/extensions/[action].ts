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
import { getAuth, requireAuth } from '../_lib/auth.js'
import { db, throwIfDbError } from '../_lib/supabase.js'
import { rateLimit } from '../_lib/ratelimit.js'
import { toExtensionRecord } from '../_lib/serialize.js'
import { randomBytes } from 'node:crypto'
import { sandboxCsp, sandboxOrigin } from '../../src/lib/manifest.js'
import { SANDBOX_BOOTSTRAP } from '../../src/extensions/sandboxBootstrap.js'
import { repoUrlSchema } from '../../src/lib/validation.js'
import {
  addRepository,
  assertInstalled,
  assertInstalledRow,
  compatibilityOf,
  isDefaultExtension,
  loadExtension,
  syncRepository,
} from '../_lib/extensionService.js'
import { inspectRepository } from '../_lib/repositoryInspection.js'
import { fetchExtensionSource } from '../_lib/github.js'

export default async function handler(req: Req, res: Res) {
  try {
    const action = String(queryParam(req, 'action') ?? '')
    switch (action) {
      case 'list':
        return await list(req, res)
      case 'catalog':
        return await catalog(req, res)
      case 'repositories':
        return await repositories(req, res)
      case 'preview':
        return await preview(req, res)
      case 'install':
        return await install(req, res)
      case 'uninstall':
        return await uninstall(req, res)
      case 'toggle':
        return await toggle(req, res)
      case 'sync':
        return await sync(req, res)
      case 'source':
        return await source(req, res)
      case 'sandbox':
        return await sandbox(req, res)
      case 'report':
        return await report(req, res)
      case 'error':
        return await logError(req, res)
      default:
        throw new ApiError(404, 'not_found', 'Unknown extension action.')
    }
  } catch (error) {
    fail(res, error)
  }
}

async function list(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await requireAuth(req)
  const supa = db()
  const [extensions, installations, repositories] = await Promise.all([
    supa.from('rf_extensions').select('*, repository:rf_repositories(*)').order('created_at', { ascending: true }),
    supa.from('rf_installations').select('*').eq('user_id', auth.user.id),
    supa
      .from('rf_repositories')
      .select('*')
      .or(`user_id.eq.${auth.user.id},user_id.is.null`)
      .order('created_at', { ascending: true }),
  ])
  throwIfDbError(extensions.error)
  const installMap = new Map((installations.data ?? []).map((i) => [i.extension_id, i]))
  ok(res, {
    extensions: (extensions.data ?? []).map((e) =>
      toExtensionRecord(e, installMap.get(e.id), e.repository?.url ?? null),
    ),
    repositories: (repositories.data ?? []).map((r) => ({
      id: r.id,
      url: r.url,
      owner: r.owner,
      name: r.name,
      description: r.description,
      stars: r.stars,
      defaultBranch: r.default_branch,
      status: r.status,
      error: r.error,
      lastSyncedAt: r.last_synced_at,
      tier: r.user_id ? 'local' : 'community',
      ownedByUser: Boolean(r.user_id),
    })),
  })
}

async function catalog(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const supa = db()
  const auth = await getAuth(req)
  const { data, error } = await supa
    .from('rf_extensions')
    .select('*, repository:rf_repositories(*)')
    .eq('status', 'active')
    .order('tier', { ascending: true })
    .limit(50)
  throwIfDbError(error)
  let installMap = new Map<string, any>()
  if (auth) {
    const { data: installs } = await supa
      .from('rf_installations')
      .select('*')
      .eq('user_id', auth.user.id)
    installMap = new Map((installs ?? []).map((i) => [i.extension_id, i]))
  }
  ok(res, {
    extensions: (data ?? []).map((e) => {
      // First-party defaults work before sign-in: the catalog treats them as an
      // enabled installation so the homepage is never empty for a guest.
      const installation = installMap.get(e.id) ?? (isDefaultExtension(e) ? { enabled: true } : null)
      return toExtensionRecord(e, installation, e.repository?.url ?? null)
    }),
  })
}

async function preview(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  await rateLimit(`repo-preview:${auth.user.id}`, 30, 3600)
  const body = (await readBody(req)) as { url?: unknown; approved?: unknown }
  const parsed = repoUrlSchema.safeParse(body?.url)
  if (!parsed.success) {
    throw new ApiError(400, 'invalid_repository', parsed.error.issues[0]?.message ?? 'Enter a repository URL.')
  }
  const result = await inspectRepository(parsed.data)
  ok(res, { preview: result })
}

async function repositories(req: Req, res: Res) {
  const auth = await requireAuth(req)
  const supa = db()
  if (req.method === 'GET') {
    const { data } = await supa
      .from('rf_repositories')
      .select('*, extension_count:rf_extensions(count)')
      .or(`user_id.eq.${auth.user.id},user_id.is.null`)
      .order('created_at', { ascending: true })
    ok(res, {
      repositories: (data ?? []).map((r: any) => ({
        id: r.id,
        url: r.url,
        owner: r.owner,
        name: r.name,
        description: r.description,
        stars: r.stars,
        defaultBranch: r.default_branch,
        status: r.status,
        error: r.error,
        lastSyncedAt: r.last_synced_at,
        tier: r.user_id ? 'local' : 'community',
        ownedByUser: Boolean(r.user_id),
        extensionCount: r.extension_count?.[0]?.count ?? 0,
      })),
    })
    return
  }

  assertCsrf(req)
  if (req.method === 'POST') {
    await rateLimit(`repo-add:${auth.user.id}`, 10, 3600)
    const body = (await readBody(req)) as { url?: unknown; approved?: unknown }
    const parsed = repoUrlSchema.safeParse(body?.url)
    if (!parsed.success) {
      throw new ApiError(400, 'invalid_repository', parsed.error.issues[0]?.message ?? 'Enter a repository URL.')
    }
    const result = await addRepository(supa, parsed.data, auth.user.id, {
      approved: body?.approved === true,
    })
    ok(res, result)
    return
  }

  if (req.method === 'DELETE') {
    assertCsrf(req)
    const id = String(queryParam(req, 'id') ?? '')
    const { data } = await supa.from('rf_repositories').select('id, user_id').eq('id', id).maybeSingle()
    if (!data) throw new ApiError(404, 'not_found', 'Repository not found.')
    if (data.user_id !== auth.user.id) {
      throw new ApiError(403, 'forbidden', 'You can only remove repositories you added.')
    }
    await supa.from('rf_extensions').delete().eq('repository_id', id)
    await supa.from('rf_repositories').delete().eq('id', id)
    ok(res, { removed: id })
    return
  }
  throw new ApiError(405, 'method_not_allowed', 'Unsupported method.')
}

async function install(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const body = (await readBody(req)) as {
    extensionId?: unknown
    acceptPermissions?: unknown
    permissions?: unknown
  }
  const extensionId = typeof body?.extensionId === 'string' ? body.extensionId : ''
  if (!extensionId) throw new ApiError(400, 'invalid_extension', 'Extension id is required.')
  if (body?.acceptPermissions !== true) {
    throw new ApiError(400, 'permissions_required', 'Accept the extension permissions to install it.')
  }
  const supa = db()
  const ext = await loadExtension(supa, extensionId)
  if (ext.status !== 'active') {
    throw new ApiError(409, 'extension_unavailable', 'That extension is not available.')
  }
  if (compatibilityOf(ext) === 'metadata-only') {
    throw new ApiError(409, 'metadata_only', 'This extension is metadata only and cannot run in the browser.')
  }
  const major = String(ext.sdk_version).split('.')[0]
  if (major !== '1') {
    throw new ApiError(409, 'incompatible', `ReelForge cannot run SDK ${ext.sdk_version} extensions yet.`)
  }

  // The permission set the user saw in the review dialog must match the manifest.
  const approved = Array.isArray(body?.permissions) ? body.permissions.map(String) : null
  const manifestPermissions = [...new Set((ext.permissions ?? []).map(String))].sort()
  if (ext.tier !== 'official') {
    if (!approved) {
      throw new ApiError(400, 'permissions_required', 'Review and accept the extension permissions.')
    }
    const seen = [...new Set(approved)].sort()
    if (seen.join(',') !== manifestPermissions.join(',')) {
      throw new ApiError(409, 'permissions_changed', 'The extension permissions changed. Review them again.')
    }
  }

  const { error } = await supa.from('rf_installations').upsert(
    {
      user_id: auth.user.id,
      extension_id: extensionId,
      installed_version: ext.version,
      enabled: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,extension_id' },
  )
  throwIfDbError(error)
  await supa.from('rf_user_activity').insert({
    user_id: auth.user.id,
    kind: 'extension.installed',
    payload: { extensionId, version: ext.version, permissions: manifestPermissions },
  })
  ok(res, { extensionId, installed: true, version: ext.version })
}

async function uninstall(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const body = (await readBody(req)) as { extensionId?: unknown }
  const extensionId = typeof body?.extensionId === 'string' ? body.extensionId : ''
  const supa = db()
  const ext = await supa.from('rf_extensions').select('tier').eq('id', extensionId).maybeSingle()
  if (ext.data?.tier === 'official') {
    throw new ApiError(409, 'official_extension', 'Official extensions can be disabled, but not removed.')
  }
  const { error } = await supa
    .from('rf_installations')
    .delete()
    .eq('user_id', auth.user.id)
    .eq('extension_id', extensionId)
  throwIfDbError(error)
  ok(res, { extensionId, installed: false })
}

async function toggle(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  const body = (await readBody(req)) as { extensionId?: unknown; enabled?: unknown }
  const extensionId = typeof body?.extensionId === 'string' ? body.extensionId : ''
  const enabled = body?.enabled === true
  // Only the installation itself is required here. A disabled extension must be
  // able to switch back on.
  await assertInstalledRow(db(), auth.user.id, extensionId)
  const { error } = await db()
    .from('rf_installations')
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq('user_id', auth.user.id)
    .eq('extension_id', extensionId)
  throwIfDbError(error)
  ok(res, { extensionId, enabled })
}

async function sync(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  await rateLimit(`repo-sync:${auth.user.id}`, 20, 3600)
  const body = (await readBody(req)) as { repositoryId?: unknown }
  const repositoryId = typeof body?.repositoryId === 'string' ? body.repositoryId : ''
  const supa = db()
  const { data: repo } = await supa.from('rf_repositories').select('*').eq('id', repositoryId).maybeSingle()
  if (!repo) throw new ApiError(404, 'not_found', 'Repository not found.')
  if (repo.user_id && repo.user_id !== auth.user.id) {
    throw new ApiError(403, 'forbidden', 'You can only refresh repositories you added.')
  }
  const result = await syncRepository(supa, repo)
  ok(res, result)
}

async function source(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await getAuth(req)
  const extensionId = String(queryParam(req, 'extensionId') ?? '')
  const supa = db()
  const ext = await loadExtension(supa, extensionId)
  if (ext.status !== 'active') {
    throw new ApiError(409, 'extension_unavailable', 'That extension is not available.')
  }
  if (auth) {
    await assertInstalled(supa, auth.user.id, extensionId)
  } else if (!isDefaultExtension(ext)) {
    // Guests may use first-party defaults only.
    throw new ApiError(401, 'unauthenticated', 'Sign in to load this extension.')
  }

  if (ext.tier === 'official') {
    json(res, 200, { data: { url: ext.entry_path, official: true } })
    return
  }
  const repo = ext.repository
  if (!repo) throw new ApiError(409, 'source_unavailable', 'This extension has no source repository.')
  if (!queryParam(req, 'raw')) {
    json(res, 200, {
      data: { url: `/api/extensions/source?extensionId=${encodeURIComponent(extensionId)}&raw=1` },
    })
    return
  }
  const code = await fetchExtensionSource(
    { owner: repo.owner, repo: repo.name },
    repo.default_branch,
    ext.entry_path,
  )
  res.writeHead(200, {
    'content-type': 'application/javascript; charset=utf-8',
    'cache-control': 'private, max-age=60',
    'x-content-type-options': 'nosniff',
  })
  res.end(code)
}

async function sandbox(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const auth = await getAuth(req)
  const extensionId = String(queryParam(req, 'extensionId') ?? '')
  const supa = db()
  const ext = await loadExtension(supa, extensionId)
  if (ext.status !== 'active') {
    throw new ApiError(409, 'extension_unavailable', 'That extension is not available.')
  }
  if (auth) {
    await assertInstalled(supa, auth.user.id, extensionId)
  } else if (!isDefaultExtension(ext)) {
    throw new ApiError(401, 'unauthenticated', 'Sign in to load this extension.')
  }
  const manifest = ext.manifest as { allowedHosts?: string[] }
  const origin = sandboxOrigin(req.headers)
  const nonce = randomBytes(16).toString('base64')
  const csp = sandboxCsp(
    Array.isArray(manifest.allowedHosts) ? manifest.allowedHosts : [],
    origin,
    nonce,
  )
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>ReelForge sandbox</title></head><body><script nonce="${nonce}">${SANDBOX_BOOTSTRAP}</script></body></html>`
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': csp,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    // Framing is controlled by the CSP above; X-Frame-Options would block the
    // sandbox document from rendering inside the app.
  })
  res.end(html)
}

async function report(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  const auth = await requireAuth(req)
  await rateLimit(`report:${auth.user.id}`, 10, 3600)
  const body = (await readBody(req)) as Record<string, unknown>
  const extensionId = typeof body.extensionId === 'string' ? body.extensionId.slice(0, 80) : ''
  const reason = typeof body.reason === 'string' ? body.reason.slice(0, 40) : ''
  const details = typeof body.details === 'string' ? body.details.slice(0, 2000) : ''
  const allowed = ['malicious', 'broken', 'misleading', 'copyright', 'other']
  if (!extensionId || !allowed.includes(reason)) {
    throw new ApiError(400, 'invalid_report', 'Choose a report reason.')
  }
  const known = await db().from('rf_extensions').select('id').eq('id', extensionId).maybeSingle()
  if (!known.data) throw new ApiError(404, 'extension_not_found', 'Extension not found.')
  const { error } = await db().from('rf_extension_reports').insert({
    user_id: auth.user.id,
    extension_id: extensionId,
    reason,
    details,
  })
  throwIfDbError(error)
  ok(res, { reported: true })
}

async function logError(req: Req, res: Res) {
  assertMethod(req, 'POST')
  assertCsrf(req)
  await rateLimit(`ext-error:${clientIp(req)}`, 40, 600)
  const auth = await getAuth(req)
  const body = (await readBody(req)) as Record<string, unknown>
  const extensionId = typeof body.extensionId === 'string' ? body.extensionId.slice(0, 80) : 'unknown'
  const kind = typeof body.kind === 'string' ? body.kind.slice(0, 40) : 'runtime'
  const message = typeof body.message === 'string' ? body.message.slice(0, 500) : 'Unknown error'
  await db().from('rf_extension_errors').insert({
    user_id: auth?.user.id ?? null,
    extension_id: extensionId,
    kind,
    message,
  })
  ok(res, { logged: true })
}
