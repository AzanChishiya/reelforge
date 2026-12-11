import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../../api/_lib/auth'
import { parseRepoUrl } from '../../api/_lib/github'
import { dedupeResults, parseSearchResult } from '../../src/extensions/normalize'
import { dedupeMedia } from '../../api/_lib/media'
import { parseMediaId } from '../../src/lib/media'
import { formatClock, formatRuntime, percent } from '../../src/lib/format'
import { loginSchema, mediaInputSchema, repoUrlSchema } from '../../src/lib/validation'

describe('password hashing', () => {
  it('never stores the plaintext password', () => {
    const hash = hashPassword('correct horse 42')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(hash).not.toContain('correct horse 42')
  })

  it('verifies the correct password and rejects others', () => {
    const hash = hashPassword('another secret 7')
    expect(verifyPassword('another secret 7', hash)).toBe(true)
    expect(verifyPassword('another secret 8', hash)).toBe(false)
  })

  it('produces a unique salt per hash', () => {
    expect(hashPassword('same password 1')).not.toBe(hashPassword('same password 1'))
  })

  it('rejects malformed hashes without throwing', () => {
    expect(verifyPassword('x', 'not-a-hash')).toBe(false)
  })
})

describe('repository URL parsing', () => {
  it('accepts https URLs and owner/repo shorthand', () => {
    expect(parseRepoUrl('https://github.com/AzanChishiya/reelforge')).toEqual({
      owner: 'AzanChishiya',
      repo: 'reelforge',
    })
    expect(parseRepoUrl('owner/repo')).toEqual({ owner: 'owner', repo: 'repo' })
  })

  it('strips the .git suffix', () => {
    expect(parseRepoUrl('https://github.com/owner/repo.git').repo).toBe('repo')
  })

  it('rejects non-GitHub hosts', () => {
    expect(() => parseRepoUrl('https://gitlab.com/owner/repo')).toThrowError()
  })

  it('rejects invalid input', () => {
    expect(() => parseRepoUrl('javascript:alert(1)')).toThrowError()
    expect(repoUrlSchema.safeParse('ftp://github.com/a/b').success).toBe(false)
  })
})

describe('extension output validation', () => {
  it('rejects http poster URLs', () => {
    const payload = {
      items: [{ externalId: '1', title: 'Film', posterUrl: 'http://insecure.example/x.jpg' }],
    }
    expect(() => parseSearchResult(payload, 'org.example')).toThrowError()
  })

  it('rejects payloads with injected fields', () => {
    const payload = { items: [{ externalId: '1', title: 'Film', __proto__: { polluted: true } }] }
    const result = parseSearchResult(payload, 'org.example')
    expect(result[0].title).toBe('Film')
    expect((result[0] as unknown as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('maps external ids into namespaced media ids', () => {
    const result = parseSearchResult({ items: [{ externalId: 'abc', title: 'A Film' }] }, 'org.example')
    expect(result[0].id).toBe('org.example:abc')
    expect(result[0].type).toBe('other')
  })

  it('deduplicates by provider identifier', () => {
    const merged = dedupeResults([
      { id: 'a:1', extensionId: 'a', externalId: '1', type: 'movie', title: 'Film', genres: [], identifiers: { imdb: 'tt1' } },
      { id: 'b:9', extensionId: 'b', externalId: '9', type: 'movie', title: 'Film', genres: [], identifiers: { imdb: 'tt1' } },
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].id).toBe('a:1')
  })

  it('deduplicates server-side rows by identifier', () => {
    const merged = dedupeMedia([
      { id: 'a:1', identifiers: { imdb: 'tt2' } },
      { id: 'b:2', identifiers: { imdb: 'tt2' } },
      { id: 'c:3' },
    ])
    expect(merged).toHaveLength(2)
  })
})

describe('media ids', () => {
  it('splits on the first colon only', () => {
    expect(parseMediaId('org.reelforge.internet-archive:shadow_strikes')).toEqual({
      extensionId: 'org.reelforge.internet-archive',
      externalId: 'shadow_strikes',
    })
  })

  it('handles malformed ids safely', () => {
    expect(parseMediaId('nocolon')).toEqual({ extensionId: '', externalId: 'nocolon' })
  })
})

describe('input validation', () => {
  it('rejects weak passwords', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: '' }).success).toBe(false)
  })

  it('bounds media metadata', () => {
    expect(mediaInputSchema.safeParse({ extensionId: 'x', externalId: 'y', title: 'T', genres: [] }).success).toBe(false)
    expect(
      mediaInputSchema.safeParse({
        extensionId: 'org.example',
        externalId: 'y',
        title: 'A title',
        genres: ['Drama'],
      }).success,
    ).toBe(true)
  })
})

describe('formatting helpers', () => {
  it('formats clocks and runtimes', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(3661)).toBe('1:01:01')
    expect(formatRuntime(5400)).toBe('1h 30m')
    expect(formatRuntime(0)).toBe('')
  })

  it('clamps progress percentages', () => {
    expect(percent(50, 100)).toBe(50)
    expect(percent(500, 100)).toBe(100)
    expect(percent(10, 0)).toBe(0)
  })
})
