import type { Res } from '../_lib/http.js'
import {
  ApiError,
  assertCsrf,
  assertMethod,
  fail,
  ok,
  queryParam,
  readBody,
  type Req,
} from '../_lib/http.js'
import { requireAdmin } from '../_lib/auth.js'
import { db, throwIfDbError } from '../_lib/supabase.js'
import { toExtensionRecord } from '../_lib/serialize.js'
import { isBlockedIp } from '../_lib/ssrf.js'
import { TokenError, signToken, verifyToken } from '../_lib/token.js'
import { counterSnapshot } from '../_lib/log.js'

export default async function handler(req: Req, res: Res) {
  try {
    const auth = await requireAdmin(req)
    const action = String(queryParam(req, 'action') ?? '')
    switch (action) {
      case 'stats':
        return await stats(req, res)
      case 'reports':
        return await reports(auth.user.id, req, res)
      case 'extensions':
        return await extensions(auth.user.id, req, res)
      case 'events':
        return await events(req, res)
      case 'audit':
        return await audit(req, res)
      case 'diagnostics':
        return await diagnostics(req, res)
      default:
        throw new ApiError(404, 'not_found', 'Unknown admin action.')
    }
  } catch (error) {
    fail(res, error)
  }
}

async function countOf(table: string, build?: (q: any) => any): Promise<number> {
  let query = db().from(table).select('*', { count: 'exact', head: true })
  if (build) query = build(query)
  const { count } = await query
  return count ?? 0
}

async function stats(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const [users, media, extensionsCount, installations, openReports, errors24h, events24h, history] =
    await Promise.all([
      countOf('rf_users'),
      countOf('rf_media_items'),
      countOf('rf_extensions'),
      countOf('rf_installations'),
      countOf('rf_extension_reports', (q) => q.eq('status', 'open')),
      countOf('rf_extension_errors', (q) => q.gte('created_at', since)),
      countOf('rf_app_events', (q) => q.gte('created_at', since)),
      countOf('rf_watch_history'),
    ])
  const { data: recentEvents } = await db()
    .from('rf_app_events')
    .select('kind, name, duration_ms, created_at')
    .order('created_at', { ascending: false })
    .limit(10)
  ok(res, {
    stats: {
      users,
      mediaItems: media,
      extensions: extensionsCount,
      installations,
      openReports,
      errors24h,
      events24h,
      historyRows: history,
    },
    recentEvents: recentEvents ?? [],
  })
}

async function reports(actorId: string, req: Req, res: Res) {
  assertMethod(req, 'GET', 'POST')
  const supa = db()
  if (req.method === 'GET') {
    const { data, error } = await supa
      .from('rf_extension_reports')
      .select('*, extension:rf_extensions(name, version)')
      .order('created_at', { ascending: false })
      .limit(100)
    throwIfDbError(error)
    ok(res, { reports: data ?? [] })
    return
  }
  assertCsrf(req)
  const body = (await readBody(req)) as { id?: unknown; status?: unknown }
  const status = body?.status === 'resolved' ? 'resolved' : body?.status === 'dismissed' ? 'dismissed' : null
  if (!status || typeof body?.id !== 'string') {
    throw new ApiError(400, 'invalid_request', 'Provide a report id and status.')
  }
  const { error } = await supa
    .from('rf_extension_reports')
    .update({ status, resolved_at: new Date().toISOString() })
    .eq('id', body.id)
  throwIfDbError(error)
  await supa.from('rf_admin_audit').insert({
    actor_id: actorId,
    action: `report.${status}`,
    target: body.id,
  })
  ok(res, { ok: true })
}

async function extensions(actorId: string, req: Req, res: Res) {
  const supa = db()
  if (req.method === 'GET') {
    const { data, error } = await supa
      .from('rf_extensions')
      .select('*, repository:rf_repositories(url)')
      .order('tier', { ascending: true })
    throwIfDbError(error)
    ok(res, {
      extensions: (data ?? []).map((e: any) => toExtensionRecord(e, null, e.repository?.url ?? null)),
    })
    return
  }
  assertMethod(req, 'POST')
  assertCsrf(req)
  const body = (await readBody(req)) as { extensionId?: unknown; status?: unknown }
  const status = body?.status
  if (typeof body?.extensionId !== 'string' || (status !== 'active' && status !== 'disabled')) {
    throw new ApiError(400, 'invalid_request', 'Provide an extension id and a valid status.')
  }
  const { error } = await supa
    .from('rf_extensions')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', body.extensionId)
  throwIfDbError(error)
  await supa.from('rf_admin_audit').insert({
    actor_id: actorId,
    action: `extension.${status}`,
    target: body.extensionId,
  })
  ok(res, { ok: true })
}

async function events(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const { data, error } = await db()
    .from('rf_app_events')
    .select('kind, name, duration_ms, meta, created_at')
    .order('created_at', { ascending: false })
    .limit(100)
  throwIfDbError(error)
  ok(res, { events: data ?? [] })
}

interface DiagnosticCheck {
  name: string
  status: 'pass' | 'fail' | 'warn'
  detail: string
}

function tokenChecks(secret: string | undefined): DiagnosticCheck[] {
  const checks: DiagnosticCheck[] = []
  const usable = Boolean(secret && secret.length >= 16)
  checks.push({
    name: 'MEDIA_PROXY_SECRET configured',
    status: usable ? 'pass' : 'fail',
    detail: usable ? 'Present.' : 'Missing or too short.',
  })
  if (!usable) return checks
  const now = Date.now()
  const payload = { targetUrl: 'https://example.org/a.mp4', allowedHeaders: {}, exp: now + 60_000, nonce: 'a'.repeat(32) }
  const token = signToken(payload, secret!)
  const ok = (() => {
    try {
      verifyToken(token, secret!, now)
      return true
    } catch {
      return false
    }
  })()
  checks.push({ name: 'Valid token accepted', status: ok ? 'pass' : 'fail', detail: ok ? 'Round trip works.' : 'Verification failed.' })

  const cases: Array<[string, string, string]> = [
    ['Malformed token rejected', 'not-a-token', 'token_malformed'],
    ['Oversized token rejected', 'a'.repeat(5000), 'token_too_large'],
    ['Wrong signature rejected', `${token.split('.')[0]}.${'A'.repeat(43)}`, 'token_signature'],
    ['Expired token rejected', signToken({ ...payload, exp: now - 1000 }, secret!), 'token_expired'],
  ]
  for (const [name, candidate, expected] of cases) {
    try {
      verifyToken(candidate, secret!, now)
      checks.push({ name, status: 'fail', detail: 'The token was accepted.' })
    } catch (error) {
      const code = error instanceof TokenError ? error.code : 'unknown'
      checks.push({
        name,
        status: code === expected ? 'pass' : 'fail',
        detail: code === expected ? 'Rejected as expected.' : `Rejected with ${code}.`,
      })
    }
  }
  return checks
}

async function diagnostics(_req: Req, res: Res) {
  assertMethod(_req, 'GET')
  const checks: DiagnosticCheck[] = [...tokenChecks(process.env.MEDIA_PROXY_SECRET)]

  const blocked = ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '100.64.0.1', '::1', 'fe80::1', 'fc00::1']
  const allowed = ['8.8.8.8', '1.1.1.1']
  const blockedOk = blocked.every((ip) => isBlockedIp(ip))
  const allowedOk = allowed.every((ip) => !isBlockedIp(ip))
  checks.push({
    name: 'DNS IP blocklist',
    status: blockedOk && allowedOk ? 'pass' : 'fail',
    detail: blockedOk && allowedOk ? 'Private and metadata ranges are blocked.' : 'Blocklist has a gap.',
  })

  try {
    const supa = db()
    const { count, error } = await supa
      .from('rf_extensions')
      .select('id', { count: 'exact', head: true })
      .eq('tier', 'official')
      .eq('status', 'active')
    checks.push({
      name: 'First-party defaults seeded',
      status: error ? 'fail' : (count ?? 0) > 0 ? 'pass' : 'warn',
      detail: error ? 'Database read failed.' : `${count ?? 0} official extension(s) are active.`,
    })
  } catch {
    checks.push({ name: 'First-party defaults seeded', status: 'fail', detail: 'Database is not reachable.' })
  }

  const failed = checks.filter((check) => check.status === 'fail').length
  ok(res, {
    status: failed === 0 ? 'ok' : 'degraded',
    checks,
    counters: counterSnapshot(),
  })
}

async function audit(req: Req, res: Res) {
  assertMethod(req, 'GET')
  const { data, error } = await db()
    .from('rf_admin_audit')
    .select('*, actor:rf_users(username)')
    .order('created_at', { ascending: false })
    .limit(100)
  throwIfDbError(error)
  ok(res, { audit: data ?? [] })
}
