import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Req, Res } from '../_lib/http.js'
import { ApiError, assertMethod, clientIp, fail } from '../_lib/http.js'
import { rateLimit } from '../_lib/ratelimit.js'
import { OutboundError, readBodyLimited, requestPinned, resolvePublicTarget } from '../_lib/ssrf.js'
import { TokenError, signToken, verifyToken, type ProxyTokenPayload } from '../_lib/token.js'
import { HlsError, rewritePlaylist } from '../_lib/hls.js'
import { log, newRequestId } from '../_lib/log.js'

export const runtime = 'nodejs'

const MEDIA_TYPES = [
  'video/',
  'audio/',
  'application/octet-stream',
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'application/dash+xml',
  'audio/mpegurl',
  'text/plain',
]
const PLAYLIST_TYPES = ['application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl']
const MAX_REDIRECTS = 3
const UPSTREAM_TIMEOUT_MS = 10_000
const PLAYLIST_LIMIT = 2 * 1024 * 1024

function secret(): string {
  const value = process.env.MEDIA_PROXY_SECRET
  if (!value || value.length < 16) {
    throw new ApiError(503, 'proxy_not_configured', 'The media proxy is not configured.')
  }
  return value
}

function singleToken(req: Req): string {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const values = url.searchParams.getAll('token')
  if (values.length !== 1) {
    throw new ApiError(400, 'token_invalid', 'Exactly one media token is required.')
  }
  return values[0]!
}

function forwardHeaders(payload: ProxyTokenPayload, req: Req): Record<string, string> {
  const headers: Record<string, string> = {
    accept: '*/*',
    'accept-encoding': 'identity',
    'user-agent': 'ReelForge-MediaProxy/1.0',
  }
  for (const [name, value] of Object.entries(payload.allowedHeaders)) {
    headers[name.toLowerCase()] = value
  }
  const range = req.headers.range
  if (typeof range === 'string' && /^bytes=\d*-\d*(,\d*-\d*)?$/.test(range.trim())) {
    headers.range = range.trim().slice(0, 100)
  }
  return headers
}

async function follow(targetUrl: string, headers: Record<string, string>, method: 'GET' | 'HEAD', signal: AbortSignal) {
  let current = targetUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const resolved = await resolvePublicTarget(current)
    // Every hop is resolved and pinned again before it is contacted.
    const response = await requestPinned({
      target: resolved,
      method,
      headers,
      timeoutMs: UPSTREAM_TIMEOUT_MS,
      signal,
    })
    const status = response.statusCode ?? 0
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume()
      if (hop === MAX_REDIRECTS) {
        throw new ApiError(502, 'too_many_redirects', 'The media host redirected too many times.')
      }
      current = new URL(response.headers.location, resolved.url).toString()
      continue
    }
    return { response, url: resolved.url }
  }
  throw new ApiError(502, 'too_many_redirects', 'The media host redirected too many times.')
}

function contentTypeOf(response: IncomingMessage, url: URL): string {
  const header = String(response.headers['content-type'] ?? '').toLowerCase().split(';')[0]?.trim() ?? ''
  if (header) return header
  const path = url.pathname.toLowerCase()
  if (path.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl'
  if (path.endsWith('.mpd')) return 'application/dash+xml'
  if (path.endsWith('.mp4')) return 'video/mp4'
  if (path.endsWith('.webm')) return 'video/webm'
  if (path.endsWith('.ts')) return 'video/mp2t'
  if (path.endsWith('.m4s')) return 'video/iso.segment'
  return ''
}

function typeAllowed(type: string): boolean {
  if (!type) return false
  return MEDIA_TYPES.some((prefix) => type.startsWith(prefix))
}

export default async function handler(req: Req, res: Res) {
  const requestId = newRequestId()
  const started = Date.now()
  let upstream: IncomingMessage | null = null
  const controller = new AbortController()
  let closed = false
  req.on('close', () => {
    closed = true
    controller.abort()
    upstream?.destroy()
  })

  try {
    assertMethod(req, 'GET', 'HEAD')
    await rateLimit(`media-proxy:${clientIp(req)}`, 240, 60)

    const token = singleToken(req)
    let payload: ProxyTokenPayload
    try {
      payload = verifyToken(token, secret())
    } catch (error) {
      if (error instanceof TokenError) {
        throw new ApiError(error.code === 'token_expired' ? 401 : 400, error.code, error.message)
      }
      throw new ApiError(400, 'token_invalid', 'The media token is not valid.')
    }

    const method = (req.method ?? 'GET').toUpperCase() === 'HEAD' ? 'HEAD' : 'GET'
    const headers = forwardHeaders(payload, req)
    const { response, url } = await follow(payload.targetUrl, headers, method, controller.signal)
    upstream = response

    const status = response.statusCode ?? 502
    if (status === 401 || status === 403) {
      response.resume()
      throw new ApiError(502, 'upstream_denied', 'The media host refused the request.')
    }
    if (status >= 400) {
      response.resume()
      throw new ApiError(502, 'upstream_error', `The media host answered ${status}.`)
    }

    const type = contentTypeOf(response, url)
    if (!typeAllowed(type)) {
      response.resume()
      throw new ApiError(415, 'unsupported_media_type', 'The media host returned a type this proxy does not serve.')
    }

    const isPlaylist = PLAYLIST_TYPES.includes(type) || url.pathname.toLowerCase().endsWith('.m3u8')
    if (isPlaylist) {
      const body = await readBodyLimited(response, PLAYLIST_LIMIT)
      const text = body.toString('utf8')
      if (!text.includes('#EXTM3U')) {
        throw new ApiError(422, 'invalid_playlist', 'The media host did not return an HLS playlist.')
      }
      const proxySecret = secret()
      let rewritten
      try {
        rewritten = rewritePlaylist(text, (uri) => {
          const absolute = new URL(uri, url).toString()
          const child = signToken(
            {
              targetUrl: absolute,
              allowedHeaders: payload.allowedHeaders,
              exp: Date.now() + 5 * 60_000,
              nonce: randomBytes(16).toString('hex'),
              ...(payload.sub ? { sub: payload.sub } : {}),
            },
            proxySecret,
          )
          return `/api/media/proxy?token=${encodeURIComponent(child)}`
        })
      } catch (error) {
        if (error instanceof HlsError) {
          throw new ApiError(422, error.code, error.message)
        }
        throw error
      }
      res.writeHead(200, {
        'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      })
      res.end(rewritten.text)
      log('info', 'media.proxy.playlist', {
        requestId,
        kind: rewritten.kind,
        uris: rewritten.uris,
        host: url.hostname,
        ms: Date.now() - started,
      })
      return
    }

    const passthrough: Record<string, string> = {
      'content-type': type,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=60',
    }
    for (const header of ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const value = response.headers[header]
      if (typeof value === 'string') passthrough[header] = value
    }
    res.writeHead(status, passthrough)
    if (method === 'HEAD') {
      response.resume()
      res.end()
      return
    }
    response.pipe(res)
    if (closed) response.destroy()
    log('info', 'media.proxy.stream', {
      requestId,
      status,
      host: url.hostname,
      bytes: response.headers['content-length'] ?? null,
      ms: Date.now() - started,
    })
  } catch (error) {
    if (closed) return
    if (error instanceof OutboundError) {
      log('warn', 'media.proxy.blocked', { requestId, code: error.code, status: error.status })
      fail(res, new ApiError(error.status, error.code, error.message))
      return
    }
    log('warn', 'media.proxy.rejected', {
      requestId,
      code: (error as ApiError)?.code ?? 'error',
      ms: Date.now() - started,
    })
    fail(res, error)
  }
}
