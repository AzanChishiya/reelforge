import type { IncomingMessage, ServerResponse } from 'node:http'

export interface Req extends IncomingMessage {
  query?: Record<string, string | string[]>
  body?: unknown
}

export type Res = ServerResponse

export class ApiError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function json(res: Res, status: number, body: unknown, headers: Record<string, string> = {}) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  res.end(payload)
}

export function ok(res: Res, data: unknown, headers?: Record<string, string>) {
  json(res, 200, { data }, headers)
}

export function fail(res: Res, error: unknown) {
  if (error instanceof ApiError) {
    json(res, error.status, {
      error: { code: error.code, message: error.message, details: error.details },
    })
    return
  }
  // Never leak internals or stack traces to clients.
  console.error('[api] unhandled error', error instanceof Error ? error.message : 'unknown')
  json(res, 500, { error: { code: 'internal_error', message: 'Something went wrong. Try again.' } })
}

export function queryParam(req: Req, name: string): string | undefined {
  const direct = req.query?.[name]
  if (typeof direct === 'string') return direct
  if (Array.isArray(direct)) return direct[0]
  const url = new URL(req.url ?? '/', 'http://localhost')
  const value = url.searchParams.get(name)
  if (value !== null) return value
  return Array.isArray(direct) ? direct[0] : undefined
}

export function parseCookies(req: Req): Record<string, string> {
  const header = req.headers.cookie
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  }
  return out
}

export function setCookie(
  res: Res,
  name: string,
  value: string,
  opts: { maxAge?: number; httpOnly?: boolean; sameSite?: 'Lax' | 'Strict' | 'None'; path?: string } = {},
) {
  const secure = process.env.NODE_ENV === 'production' || (process.env.APP_URL ?? '').startsWith('https')
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path ?? '/'}`,
    `SameSite=${opts.sameSite ?? 'Lax'}`,
  ]
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`)
  if (opts.httpOnly !== false) parts.push('HttpOnly')
  if (secure) parts.push('Secure')
  appendSetCookie(res, parts.join('; '))
}

export function clearCookie(res: Res, name: string) {
  setCookie(res, name, '', { maxAge: 0 })
}

function appendSetCookie(res: Res, cookie: string) {
  const existing = res.getHeader('set-cookie')
  if (!existing) {
    res.setHeader('set-cookie', cookie)
  } else if (Array.isArray(existing)) {
    res.setHeader('set-cookie', [...existing, cookie])
  } else {
    res.setHeader('set-cookie', [String(existing), cookie])
  }
}

export function readBody(req: Req, limit = 262_144): Promise<unknown> {
  if (req.body !== undefined) return Promise.resolve(req.body)
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new ApiError(413, 'payload_too_large', 'Request body is too large.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve(null)
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new ApiError(400, 'invalid_json', 'Request body must be valid JSON.'))
      }
    })
    req.on('error', () => reject(new ApiError(400, 'bad_request', 'Could not read request body.')))
  })
}

export function assertMethod(req: Req, ...allowed: string[]) {
  const method = (req.method ?? 'GET').toUpperCase()
  if (!allowed.includes(method)) {
    throw new ApiError(405, 'method_not_allowed', `Use ${allowed.join(' or ')} for this endpoint.`)
  }
}

/**
 * CSRF defence for cookie-authenticated JSON APIs.
 * Mutations must carry `x-reelforge-csrf: 1`, a custom header that simple
 * cross-site form posts cannot set and that cross-origin fetch cannot send
 * without a (rejected) CORS preflight. When an Origin header is present it must
 * match the request host as well.
 */
export function assertCsrf(req: Req) {
  const method = (req.method ?? 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return
  const header = req.headers['x-reelforge-csrf']
  if (header !== '1') {
    throw new ApiError(403, 'csrf_failed', 'Missing cross-site request forgery token header.')
  }
  const secFetchSite = String(req.headers['sec-fetch-site'] ?? '')
  if (secFetchSite && !['same-origin', 'same-site', 'none'].includes(secFetchSite)) {
    throw new ApiError(403, 'csrf_failed', 'Cross-site requests are not allowed.')
  }
  const origin = req.headers.origin
  if (!origin) return
  // The browser already told us the request is same-origin; proxies may rewrite
  // the Host header, so the stricter host comparison is skipped in that case.
  if (secFetchSite === 'same-origin') return
  const allowed = new Set<string>()
  const forwarded = req.headers['x-forwarded-host']
  for (const value of [req.headers.host, Array.isArray(forwarded) ? forwarded[0] : forwarded]) {
    if (value) allowed.add(String(value))
  }
  if (process.env.APP_URL) {
    try {
      allowed.add(new URL(process.env.APP_URL).host)
    } catch {
      // Ignore an invalid APP_URL; the header checks still apply.
    }
  }
  try {
    // Behind a preview proxy the public hostname can differ from the upstream
    // Host header, so accept any configured origin that the request presents.
    const originHost = new URL(origin).host
    if (!allowed.has(originHost) && !allowed.has(originHost.split(':')[0]!)) {
      throw new ApiError(403, 'origin_mismatch', 'Request origin is not allowed.')
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(403, 'origin_mismatch', 'Request origin is not allowed.')
  }
}

export function clientIp(req: Req): string {
  const forwarded = req.headers['x-forwarded-for']
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded
  return (raw ?? req.socket?.remoteAddress ?? 'unknown').split(',')[0]!.trim()
}

export function securityHeaders(headers: Record<string, string> = {}): Record<string, string> {
  return {
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-frame-options': 'DENY',
    ...headers,
  }
}

export function trimString(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}
