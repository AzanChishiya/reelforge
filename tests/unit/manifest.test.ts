import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  hostAllowed,
  isCompatible,
  sandboxCsp,
  sandboxOrigin,
  validateManifest,
} from '../../src/lib/manifest'

const baseManifest = {
  id: 'org.example.source',
  name: 'Example Source',
  description: 'A test extension that returns public-domain media metadata.',
  version: '1.0.0',
  author: 'Test Author',
  license: 'MIT',
  entry: 'extension.js',
  sdkVersion: '1.0',
  categories: ['movie'],
  capabilities: ['search', 'details', 'sources'],
  permissions: ['search', 'details', 'sources'],
  allowedHosts: ['archive.org', '*.archive.org'],
}

describe('validateManifest', () => {
  it('accepts a well-formed manifest', () => {
    const result = validateManifest(baseManifest)
    expect(result.ok).toBe(true)
    expect(result.manifest?.id).toBe('org.example.source')
    expect(result.errors).toHaveLength(0)
  })

  it('rejects a manifest with an invalid id', () => {
    const result = validateManifest({ ...baseManifest, id: 'Not Valid!' })
    expect(result.ok).toBe(false)
    expect(result.errors.join(' ')).toMatch(/id/i)
  })

  it('rejects non-semver versions', () => {
    const result = validateManifest({ ...baseManifest, version: 'v1' })
    expect(result.ok).toBe(false)
  })

  it('rejects a traversal entry path', () => {
    const result = validateManifest({ ...baseManifest, entry: '../../evil.js' })
    expect(result.ok).toBe(false)
  })

  it('rejects an incompatible SDK major version', () => {
    const result = validateManifest({ ...baseManifest, sdkVersion: '2.0' })
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/not compatible/i)
  })

  it('unions capabilities into permissions', () => {
    const result = validateManifest({ ...baseManifest, permissions: ['search'] })
    expect(result.ok).toBe(true)
    expect(result.manifest?.permissions).toContain('details')
    expect(result.manifest?.permissions).toContain('sources')
  })

  it('warns when a source extension declares no hosts', () => {
    const result = validateManifest({ ...baseManifest, allowedHosts: [] })
    expect(result.ok).toBe(true)
    expect(result.warnings.join(' ')).toMatch(/allowed hosts/i)
  })

  it('rejects unknown capabilities', () => {
    const result = validateManifest({ ...baseManifest, capabilities: ['search', 'telepathy'] })
    expect(result.ok).toBe(false)
  })
})

describe('hostAllowed', () => {
  it('matches exact hosts', () => {
    expect(hostAllowed('archive.org', ['archive.org'])).toBe(true)
    expect(hostAllowed('evil.org', ['archive.org'])).toBe(false)
  })

  it('matches wildcard subdomains only', () => {
    expect(hostAllowed('ia800.us.archive.org', ['*.archive.org'])).toBe(true)
    expect(hostAllowed('archive.org', ['*.archive.org'])).toBe(true)
    expect(hostAllowed('notarchive.org', ['*.archive.org'])).toBe(false)
  })

  it('is case insensitive', () => {
    expect(hostAllowed('ARCHIVE.ORG', ['archive.org'])).toBe(true)
  })
})

describe('sandboxCsp', () => {
  it('locks the sandbox down to declared hosts', () => {
    const csp = sandboxCsp(['archive.org', '*.archive.org'])
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('https://archive.org')
    expect(csp).toContain('https://*.archive.org')
    expect(csp).toContain("frame-ancestors 'self'")

    expect(
      sandboxOrigin({
        host: 'localhost:3000',
        referer: 'https://pv-demo.freebuff.site/extensions',
      }),
    ).toBe('https://pv-demo.freebuff.site')
    expect(sandboxOrigin({ host: 'reelforge.example', 'x-forwarded-proto': 'https' })).toBe(
      'https://reelforge.example',
    )

    const scoped = sandboxCsp(['archive.org'], 'https://reelforge.vercel.app')
    expect(scoped).toContain('script-src https://reelforge.vercel.app')
    expect(scoped).toContain('frame-ancestors https://reelforge.vercel.app')
  })
})

describe('versions', () => {
  it('compares semantic versions', () => {
    expect(compareVersions('1.2.0', '1.1.9')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1)
  })

  it('checks SDK compatibility by major version', () => {
    expect(isCompatible({ sdkVersion: '1.4' })).toBe(true)
    expect(isCompatible({ sdkVersion: '2.0' })).toBe(false)
  })
})
