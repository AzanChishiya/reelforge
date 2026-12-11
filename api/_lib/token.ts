import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Signed media proxy tokens.
 *
 * Format: base64url(payload).base64url(HMAC-SHA256(secret, encodedPayload))
 * The payload is JSON: { targetUrl, allowedHeaders, exp, nonce, sub? }.
 */

export const MAX_TOKEN_LENGTH = 4096
export const MAX_TTL_MS = 20 * 60_000
export const ALLOWED_HEADERS = new Set(['referer', 'origin', 'user-agent'])

export interface ProxyTokenPayload {
  targetUrl: string
  allowedHeaders: Record<string, string>
  exp: number
  nonce: string
  sub?: string
}

export type TokenErrorCode = 'token_missing' | 'token_too_large' | 'token_malformed' | 'token_signature' | 'token_expired' | 'token_invalid'

export class TokenError extends Error {
  code: TokenErrorCode
  constructor(code: TokenErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

function encode(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url')
}

function digest(secret: string, encodedPayload: string): Buffer {
  return createHmac('sha256', secret).update(encodedPayload).digest()
}

/** Constant-time comparison that never throws on a length mismatch. */
export function safeEqual(provided: Buffer, expected: Buffer): boolean {
  if (provided.length !== expected.length) return false
  try {
    return timingSafeEqual(provided, expected)
  } catch {
    return false
  }
}

const NONCE = /^[0-9a-f]{16,64}$/

/** True when a string carries a control character (CR, LF, NUL and friends). */
export function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function signToken(payload: ProxyTokenPayload, secret: string): string {
  const encoded = encode(JSON.stringify(payload))
  return `${encoded}.${encode(digest(secret, encoded))}`
}

export function decodeTarget(token: string): ProxyTokenPayload {
  if (typeof token !== 'string' || token.length === 0) {
    throw new TokenError('token_missing', 'A media token is required.')
  }
  if (Buffer.byteLength(token, 'utf8') > MAX_TOKEN_LENGTH) {
    throw new TokenError('token_too_large', 'The media token is too large.')
  }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new TokenError('token_malformed', 'The media token is malformed.')
  }
  const [encoded] = parts
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    throw new TokenError('token_malformed', 'The media token is malformed.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TokenError('token_invalid', 'The media token payload is not an object.')
  }
  const record = payload as Record<string, unknown>
  if (typeof record.targetUrl !== 'string' || record.targetUrl.length === 0) {
    throw new TokenError('token_invalid', 'The media token has no target.')
  }
  if (typeof record.exp !== 'number' || !Number.isFinite(record.exp)) {
    throw new TokenError('token_invalid', 'The media token has no expiry.')
  }
  if (typeof record.nonce !== 'string' || !NONCE.test(record.nonce)) {
    throw new TokenError('token_invalid', 'The media token nonce is not valid.')
  }
  if (record.sub !== undefined && typeof record.sub !== 'string') {
    throw new TokenError('token_invalid', 'The media token subject is not valid.')
  }
  const headers = record.allowedHeaders
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) {
    throw new TokenError('token_invalid', 'The media token headers are not valid.')
  }
  const entries = Object.entries(headers as Record<string, unknown>)
  if (entries.length > 4) throw new TokenError('token_invalid', 'The media token has too many headers.')
  for (const [name, value] of entries) {
    if (!ALLOWED_HEADERS.has(name.toLowerCase())) {
      throw new TokenError('token_invalid', 'The media token requests a header that is not allowed.')
    }
    if (typeof value !== 'string' || value.length === 0 || value.length > 1024) {
      throw new TokenError('token_invalid', 'The media token header value is not valid.')
    }
    if (hasControlChars(value)) {
      throw new TokenError('token_invalid', 'The media token header value contains control characters.')
    }
    if (/(cookie|authorization)/i.test(value)) {
      throw new TokenError('token_invalid', 'The media token header value carries a credential.')
    }
  }
  return {
    targetUrl: record.targetUrl,
    allowedHeaders: headers as Record<string, string>,
    exp: record.exp,
    nonce: record.nonce,
    ...(typeof record.sub === 'string' ? { sub: record.sub } : {}),
  }
}

/**
 * Verify a token. The signature is compared in constant time, and the length
 * check happens first so mismatched buffers never reach timingSafeEqual.
 */
export function verifyToken(token: string, secret: string, now = Date.now()): ProxyTokenPayload {
  if (!secret || secret.length < 16) {
    throw new TokenError('token_invalid', 'The media proxy is not configured.')
  }
  const parts = token.split('.')
  if (parts.length !== 2) {
    // decodeTarget does the strict shape checks and raises the right code.
    decodeTarget(token)
    throw new TokenError('token_malformed', 'The media token is malformed.')
  }
  const payload = decodeTarget(token)
  const provided = Buffer.from(parts[1], 'base64url')
  const expected = digest(secret, parts[0])
  if (!safeEqual(provided, expected)) {
    throw new TokenError('token_signature', 'The media token signature is not valid.')
  }
  if (now > payload.exp) {
    throw new TokenError('token_expired', 'The media token has expired.')
  }
  if (payload.exp - now > MAX_TTL_MS) {
    throw new TokenError('token_invalid', 'The media token expires too far in the future.')
  }
  return payload
}
