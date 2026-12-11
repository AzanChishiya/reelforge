import { describe, expect, it } from 'vitest'
import { MAX_TOKEN_LENGTH, MAX_TTL_MS, TokenError, signToken, verifyToken } from '../../api/_lib/token'

const SECRET = 'test-secret-with-enough-length'
const now = 1_700_000_000_000

function payload(overrides: Record<string, unknown> = {}) {
  return {
    targetUrl: 'https://media.example.org/movie.mp4',
    allowedHeaders: { Referer: 'https://media.example.org/' },
    exp: now + 60_000,
    nonce: 'a'.repeat(32),
    sub: 'user-1',
    ...overrides,
  }
}

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    return error instanceof TokenError ? error.code : 'unknown'
  }
  return 'accepted'
}

describe('media proxy tokens', () => {
  it('round trips a signed payload', () => {
    const token = signToken(payload(), SECRET)
    const verified = verifyToken(token, SECRET, now)
    expect(verified.targetUrl).toBe('https://media.example.org/movie.mp4')
    expect(verified.allowedHeaders).toEqual({ Referer: 'https://media.example.org/' })
    expect(verified.sub).toBe('user-1')
  })

  it('rejects a malformed token', () => {
    expect(codeOf(() => verifyToken('not-a-token', SECRET, now))).toBe('token_malformed')
  })

  it('rejects an oversized token before decoding it', () => {
    expect(codeOf(() => verifyToken('a'.repeat(MAX_TOKEN_LENGTH + 1), SECRET, now))).toBe('token_too_large')
  })

  it('rejects a token with a mismatched signature length without throwing a buffer error', () => {
    const [encoded] = signToken(payload(), SECRET).split('.')
    expect(codeOf(() => verifyToken(`${encoded}.short`, SECRET, now))).toBe('token_signature')
  })

  it('rejects a token signed with another secret', () => {
    const token = signToken(payload(), 'another-secret-value-1234')
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_signature')
  })

  it('rejects an expired token', () => {
    const token = signToken(payload({ exp: now - 1 }), SECRET)
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_expired')
  })

  it('rejects a lifetime longer than the maximum', () => {
    const token = signToken(payload({ exp: now + MAX_TTL_MS + 60_000 }), SECRET)
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_invalid')
  })

  it('rejects header names outside the allowlist', () => {
    const token = signToken(payload({ allowedHeaders: { Cookie: 'session=1' } }), SECRET)
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_invalid')
  })

  it('rejects header values with control characters', () => {
    const token = signToken(payload({ allowedHeaders: { Referer: 'https://a.test/\r\nX-Evil: 1' } }), SECRET)
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_invalid')
  })

  it('rejects a payload without a nonce', () => {
    const token = signToken(payload({ nonce: '' }), SECRET)
    expect(codeOf(() => verifyToken(token, SECRET, now))).toBe('token_invalid')
  })

  it('refuses to verify when the secret is not configured', () => {
    const token = signToken(payload(), SECRET)
    expect(codeOf(() => verifyToken(token, '', now))).toBe('token_invalid')
  })
})
