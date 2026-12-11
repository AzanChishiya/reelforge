import { isIP } from 'node:net'
import { promises as dns } from 'node:dns'
import https from 'node:https'
import http from 'node:http'
import type { IncomingMessage } from 'node:http'

/**
 * Fail-closed outbound HTTP for the media proxy and repository preview.
 *
 * Every hostname is resolved first, every resolved address is checked against
 * the private/loopback/link-local/metadata blocklist, and the validated address
 * is then pinned into the socket. The hostname is preserved for the HTTP Host
 * header and the TLS SNI name, so certificates still verify. If anything in this
 * chain fails, the request is refused. There is no unpinned fetch() fallback.
 */

export class OutboundError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const V4_BLOCKED: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

function v4ToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    const octet = Number(part)
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null
    value = value * 256 + octet
  }
  return value
}

export function isBlockedIpv4(ip: string): boolean {
  const value = v4ToInt(ip)
  if (value === null) return true
  return V4_BLOCKED.some(([base, bits]) => {
    const baseValue = v4ToInt(base)
    if (baseValue === null) return true
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
    return (value & mask) === (baseValue & mask)
  })
}

/** Expand a textual IPv6 address to its eight 16-bit groups. */
function expandIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase()
  const zone = text.indexOf('%')
  if (zone !== -1) text = text.slice(0, zone)
  // Mixed notation such as ::ffff:127.0.0.1 carries a dotted IPv4 tail.
  if (text.includes('.')) {
    const lastColon = text.lastIndexOf(':')
    const octets = text.slice(lastColon + 1).split('.').map(Number)
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
      return null
    }
    const high = ((octets[0]! << 8) | octets[1]!).toString(16)
    const low = ((octets[2]! << 8) | octets[3]!).toString(16)
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`
  }
  if (text.includes('::')) {
    const [head, tail] = text.split('::')
    const headParts = head ? head.split(':') : []
    const tailParts = tail ? tail.split(':') : []
    const missing = 8 - headParts.length - tailParts.length
    if (missing < 0) return null
    const full = [...headParts, ...Array.from({ length: missing }, () => '0'), ...tailParts]
    return full.length === 8 ? full.map((part) => Number.parseInt(part, 16)) : null
  }
  const parts = text.split(':')
  return parts.length === 8 ? parts.map((part) => Number.parseInt(part, 16)) : null
}

export function isBlockedIpv6(ip: string): boolean {
  const groups = expandIpv6(ip)
  if (!groups || groups.some((group) => Number.isNaN(group))) return true
  const [a, b] = groups
  const zeroPrefix = groups.slice(0, 5).every((group) => group === 0)
  if (zeroPrefix && groups[5] === 0 && groups[6] === 0) {
    // ::1 loopback, :: unspecified
    if (groups[7] === 1 || groups[7] === 0) return true
  }
  if (zeroPrefix && groups[5] === 0xffff) {
    // ::ffff:0:0/96 — check the embedded IPv4 address
    const embedded = `${groups[6]! >> 8}.${groups[6]! & 0xff}.${groups[7]! >> 8}.${groups[7]! & 0xff}`
    return isBlockedIpv4(embedded)
  }
  if ((a! & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((a! & 0xffc0) === 0xfe80) return true // fe80::/10 link local
  if ((a! & 0xff00) === 0xff00) return true // ff00::/8 multicast
  if (a === 0x2001 && b === 0x0db8) return true // documentation range
  return false
}

export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip)
  if (family === 4) return isBlockedIpv4(ip)
  if (family === 6) return isBlockedIpv6(ip)
  return true
}

/** Validate the URL shape before any DNS work happens. */
export function parseTarget(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new OutboundError(400, 'invalid_target', 'The media URL is not valid.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new OutboundError(400, 'invalid_scheme', 'Only http and https URLs are allowed.')
  }
  if (url.port !== '' && url.port !== '80' && url.port !== '443') {
    throw new OutboundError(400, 'invalid_port', 'Only ports 80 and 443 are allowed.')
  }
  if (url.username || url.password) {
    throw new OutboundError(400, 'invalid_target', 'URLs with credentials are not allowed.')
  }
  if (!url.hostname || url.hostname.length > 253) {
    throw new OutboundError(400, 'invalid_target', 'The media URL has no hostname.')
  }
  url.hash = ''
  return url
}

export interface ResolvedTarget {
  url: URL
  address: string
  family: 4 | 6
}

async function resolveWithTimeout(hostname: string, family: 4 | 6): Promise<string[]> {
  const attempt = family === 4 ? dns.resolve4(hostname) : dns.resolve6(hostname)
  return Promise.race([
    attempt.catch(() => [] as string[]),
    new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 3000)),
  ])
}

/**
 * Resolve every A and AAAA record. A single blocked address rejects the host,
 * because a later connection could land on it.
 */
export async function resolvePublicTarget(raw: string): Promise<ResolvedTarget> {
  const url = parseTarget(raw)
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const literal = isIP(hostname)
  if (literal) {
    if (isBlockedIp(hostname)) {
      throw new OutboundError(403, 'blocked_address', 'That address is not allowed.')
    }
    return { url, address: hostname, family: literal === 6 ? 6 : 4 }
  }

  const [v4, v6] = await Promise.all([resolveWithTimeout(hostname, 4), resolveWithTimeout(hostname, 6)])
  const addresses = [...v4.map((ip) => ({ ip, family: 4 as const })), ...v6.map((ip) => ({ ip, family: 6 as const }))]
  if (addresses.length === 0) {
    throw new OutboundError(503, 'dns_failed', 'The media host could not be resolved.')
  }
  if (addresses.some((entry) => isBlockedIp(entry.ip))) {
    throw new OutboundError(403, 'blocked_address', 'That host resolves to a private address.')
  }
  const chosen = addresses.find((entry) => entry.family === 4) ?? addresses[0]!
  return { url, address: chosen.ip, family: chosen.family }
}

export interface PinnedRequest {
  target: ResolvedTarget
  method: 'GET' | 'HEAD'
  headers: Record<string, string>
  timeoutMs: number
  signal?: AbortSignal
}

/**
 * Make the request against the validated IP. The socket connects to the pinned
 * address; Host and SNI keep the original hostname.
 */
export function requestPinned(options: PinnedRequest): Promise<IncomingMessage> {
  const { target, method, headers, timeoutMs, signal } = options
  const url = target.url
  const isHttps = url.protocol === 'https:'
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const chosen = { address: target.address, family: target.family }

  return new Promise<IncomingMessage>((resolve, reject) => {
    const transport = isHttps ? https : http
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: { host: url.host, ...headers },
        servername: isHttps && isIP(hostname) === 0 ? hostname : undefined,
        // Pin the socket to the address that passed the blocklist.
        lookup: (_host, _opts, callback) => {
          callback(null, chosen.address, chosen.family)
        },
        timeout: timeoutMs,
        agent: false,
      },
      resolve,
    )
    const timer = setTimeout(() => {
      request.destroy(new OutboundError(504, 'upstream_timeout', 'The media host did not answer in time.'))
    }, timeoutMs)
    request.on('response', () => clearTimeout(timer))
    request.on('error', (error) => {
      clearTimeout(timer)
      if (error instanceof OutboundError) reject(error)
      else reject(new OutboundError(502, 'upstream_failed', 'The media host did not answer.'))
    })
    request.on('timeout', () => {
      request.destroy(new OutboundError(504, 'upstream_timeout', 'The media host did not answer in time.'))
    })
    if (signal) {
      if (signal.aborted) {
        request.destroy(new OutboundError(499, 'client_closed', 'The client closed the request.'))
      } else {
        signal.addEventListener('abort', () => request.destroy(new OutboundError(499, 'client_closed', 'The client closed the request.')), {
          once: true,
        })
      }
    }
    request.end()
  })
}

/** Read a small body with a hard byte cap. */
export async function readBodyLimited(response: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBuffer)
    size += buffer.length
    if (size > limit) {
      response.destroy()
      throw new OutboundError(413, 'body_too_large', 'The upstream response is too large.')
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}
