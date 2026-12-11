import { randomBytes } from 'node:crypto'
import type { Req, Res } from '../_lib/http.js'
import { ApiError, assertCsrf, assertMethod, fail, ok, readBody } from '../_lib/http.js'
import { requireAuth } from '../_lib/auth.js'
import { db } from '../_lib/supabase.js'
import { rateLimit } from '../_lib/ratelimit.js'
import { parseTarget } from '../_lib/ssrf.js'
import { MAX_TTL_MS, hasControlChars, signToken } from '../_lib/token.js'
import { hostAllowed } from '../../src/lib/manifest.js'
import { log, newRequestId } from '../_lib/log.js'

export const runtime = 'nodejs'

const DEFAULT_TTL_MS = 10 * 60_000

/**
 * Issue a short-lived token for /api/media/proxy.
 *
 * The caller must have a session and the CSRF header. Headers are never taken
 * from the client on trust: Referer and Origin are only accepted when their
 * host is declared by an installed extension, and no credential-like value is
 * allowed through.
 */
export default async function handler(req: Req, res: Res) {
  const requestId = newRequestId()
  try {
    assertMethod(req, 'POST')
    assertCsrf(req)
    const auth = await requireAuth(req)
    await rateLimit(`media-sign:${auth.user.id}`, 120, 60)

    const body = (await readBody(req)) as { url?: unknown; headers?: unknown; ttlSeconds?: unknown }
    const rawUrl = typeof body?.url === 'string' ? body.url : ''
    const target = parseTarget(rawUrl)

    const secret = process.env.MEDIA_PROXY_SECRET
    if (!secret || secret.length < 16) {
      throw new ApiError(503, 'proxy_not_configured', 'The media proxy is not configured.')
    }

    const supa = db()
    const { data: installs } = await supa
      .from('rf_installations')
      .select('extension_id, extension:rf_extensions(id, manifest, status)')
      .eq('user_id', auth.user.id)
    const allowedHosts = new Set<string>()
    for (const row of installs ?? []) {
      const manifest = (row as any)?.extension?.manifest
      if (!manifest || (row as any).extension?.status === 'disabled') continue
      for (const host of Array.isArray(manifest.allowedHosts) ? manifest.allowedHosts : []) {
        allowedHosts.add(String(host).toLowerCase())
      }
    }
    if (!hostAllowed(target.hostname.toLowerCase(), [...allowedHosts])) {
      throw new ApiError(403, 'host_not_allowed', 'No installed extension may access that host.')
    }

    const requested = body?.headers && typeof body.headers === 'object' ? (body.headers as Record<string, unknown>) : {}
    const allowedHeaders: Record<string, string> = {}
    for (const [rawName, rawValue] of Object.entries(requested).slice(0, 4)) {
      const name = rawName.toLowerCase()
      if (!['referer', 'origin', 'user-agent'].includes(name)) {
        throw new ApiError(400, 'header_not_allowed', `The "${name}" header cannot be forwarded.`)
      }
      if (typeof rawValue !== 'string') {
        throw new ApiError(400, 'header_invalid', 'Header values must be strings.')
      }
      if (hasControlChars(rawValue) || rawValue.length > 1024) {
        throw new ApiError(400, 'header_invalid', 'That header value is not allowed.')
      }
      if (/(cookie|authorization)/i.test(rawValue)) {
        throw new ApiError(400, 'header_invalid', 'Credential headers cannot be forwarded.')
      }
      if (name === 'referer' || name === 'origin') {
        let source: URL
        try {
          source = new URL(rawValue)
        } catch {
          throw new ApiError(400, 'header_invalid', 'That header is not a valid URL.')
        }
        if (!hostAllowed(source.hostname.toLowerCase(), [...allowedHosts])) {
          throw new ApiError(403, 'header_host_not_allowed', 'That header points to a host no extension may use.')
        }
      }
      allowedHeaders[name] = name === 'user-agent' ? rawValue.slice(0, 256) : rawValue
    }

    const requestedTtl = typeof body?.ttlSeconds === 'number' ? body.ttlSeconds * 1000 : DEFAULT_TTL_MS
    const ttl = Math.min(Math.max(60_000, requestedTtl), MAX_TTL_MS)
    const exp = Date.now() + ttl
    const token = signToken(
      {
        targetUrl: target.toString(),
        allowedHeaders,
        exp,
        nonce: randomBytes(16).toString('hex'),
        sub: auth.user.id,
      },
      secret,
    )

    log('info', 'media.sign', { requestId, userId: auth.user.id, host: target.hostname, ttl })
    ok(res, {
      url: `/api/media/proxy?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(exp).toISOString(),
    })
  } catch (error) {
    log('warn', 'media.sign.rejected', { requestId, code: (error as ApiError)?.code })
    fail(res, error)
  }
}
