import { describe, expect, it } from 'vitest'
import { OutboundError, isBlockedIp, parseTarget } from '../../api/_lib/ssrf'

describe('IP blocklist', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '100.64.0.1',
    '169.254.169.254',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
  ])('blocks %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(true)
  })

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '203.0.113.9'])('allows %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(false)
  })

  it('blocks anything that is not an IP address', () => {
    expect(isBlockedIp('example.org')).toBe(true)
  })
})

describe('target validation', () => {
  it('accepts https on the default port', () => {
    expect(parseTarget('https://media.example.org/a.mp4').hostname).toBe('media.example.org')
  })

  it('accepts an explicit 443', () => {
    expect(parseTarget('https://media.example.org:443/a.mp4').port).toBe('')
  })

  it.each([
    ['ftp://media.example.org/a.mp4', 'invalid_scheme'],
    ['file:///etc/passwd', 'invalid_scheme'],
    ['https://media.example.org:8080/a.mp4', 'invalid_port'],
    ['https://user:pass@media.example.org/a.mp4', 'invalid_target'],
    ['not a url', 'invalid_target'],
  ])('rejects %s', (url, code) => {
    try {
      parseTarget(url)
      throw new Error('accepted')
    } catch (error) {
      expect(error).toBeInstanceOf(OutboundError)
      expect((error as OutboundError).code).toBe(code)
    }
  })

  it('drops the fragment so it cannot leak into the request path', () => {
    expect(parseTarget('https://media.example.org/a.mp4#t=10').hash).toBe('')
  })
})
