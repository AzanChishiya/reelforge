import { z } from 'zod'
import type { ExtensionManifest, MediaType } from './types'

/** SDK version implemented by this ReelForge build. */
export const SDK_VERSION = '1.0'
export const SDK_MAJOR = 1
export const MANIFEST_FILENAMES = [
  'reelforge.json',
  'manifest.json',
  'extension.json',
  '.reelforge/manifest.json',
] as const
export const MEDIA_TYPES: MediaType[] = [
  'movie',
  'series',
  'anime',
  'documentary',
  'short',
  'other',
]
export const CAPABILITIES = ['browse', 'search', 'details', 'sources', 'subtitles'] as const

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

export const manifestSchema = z.object({
  id: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'Use lowercase letters, numbers, dots and dashes.'),
  name: z.string().min(2).max(60),
  description: z.string().min(10).max(500),
  version: z.string().regex(SEMVER, 'Use semantic versioning, for example 1.0.0.'),
  author: z.string().min(1).max(80),
  license: z.string().min(1).max(40),
  repository: z.string().url().optional(),
  homepage: z.string().url().optional(),
  icon: z.string().url().optional(),
  entry: z
    .string()
    .max(120)
    .regex(/^[\w./-]+\.js$/, 'Entry must be a relative .js path.')
    .refine((v) => !v.includes('..'), 'Entry must not contain "..".')
    .optional(),
  sdkVersion: z.string().regex(/^\d+\.\d+$/, 'Use MAJOR.MINOR, for example 1.0.'),
  categories: z.array(z.enum(MEDIA_TYPES as [MediaType, ...MediaType[]])).min(1),
  capabilities: z.array(z.enum(CAPABILITIES)).min(1),
  permissions: z.array(z.enum(CAPABILITIES)),
  allowedHosts: z
    .array(z.string().regex(HOST, 'Use a hostname like archive.org or *.archive.org.'))
    .max(12),
})

export type ManifestInput = z.infer<typeof manifestSchema>

export interface ManifestValidation {
  ok: boolean
  manifest?: ExtensionManifest
  errors: string[]
  warnings: string[]
}

export function sdkMajor(version: string): number {
  const [major] = version.split('.')
  return Number.parseInt(major ?? '0', 10)
}

export function isCompatible(manifest: Pick<ExtensionManifest, 'sdkVersion'>): boolean {
  return sdkMajor(manifest.sdkVersion) === SDK_MAJOR
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

/**
 * Validate an untrusted manifest object. Never throws: returns a report that is
 * safe to show to users and to persist as an installation error.
 */
export function validateManifest(input: unknown): ManifestValidation {
  const parsed = manifestSchema.safeParse(input)
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 8).map((i) => {
        const path = i.path.join('.')
        return path ? `${path}: ${i.message}` : i.message
      }),
      warnings: [],
    }
  }
  const data = parsed.data
  const warnings: string[] = []
  const permissions = new Set(data.permissions)
  for (const cap of data.capabilities) {
    if (!permissions.has(cap)) permissions.add(cap)
  }
  if (!data.capabilities.includes('search')) {
    warnings.push('The extension cannot answer search requests, so it will not appear in search.')
  }
  if (data.capabilities.includes('sources') && data.allowedHosts.length === 0) {
    warnings.push('The extension declares playback sources but no allowed hosts. Sources will be blocked.')
  }
  if (!isCompatible(data)) {
    return {
      ok: false,
      errors: [
        `SDK ${data.sdkVersion} is not compatible with ReelForge SDK ${SDK_VERSION}. Major version must be ${SDK_MAJOR}.`,
      ],
      warnings,
    }
  }

  const manifest: ExtensionManifest = {
    ...data,
    entry: data.entry ?? 'extension.js',
    permissions: [...permissions],
  }
  return { ok: true, manifest, errors: [], warnings }
}

export function hostAllowed(host: string, allowedHosts: string[]): boolean {
  const target = host.toLowerCase()
  return allowedHosts.some((rule) => {
    const r = rule.toLowerCase()
    if (r.startsWith('*.')) {
      const base = r.slice(2)
      return target === base || target.endsWith(`.${base}`)
    }
    return target === r
  })
}

/**
 * Build a Content-Security-Policy for one extension sandbox.
 *
 * The document runs in a sandboxed iframe without `allow-same-origin`, so its
 * origin is opaque. `'self'` does not reliably match there; the deployment
 * origin is passed explicitly instead.
 */
export function sandboxCsp(allowedHosts: string[], origin?: string, nonce?: string): string {
  const self = origin ?? "'self'"
  const sources = allowedHosts.map((h) => `https://${h}`).join(' ')
  // `blob:` is needed because the extension module is imported from a blob URL
  // built from the source the host already fetched and validated.
  const script = [`${self}`, 'blob:', nonce ? `'nonce-${nonce}'` : ''].filter(Boolean).join(' ')
  return [
    "default-src 'none'",
    `script-src ${script}`,
    `connect-src ${self} ${sources}`.trim(),
    `img-src ${self} data: https:`,
    "style-src 'unsafe-inline'",
    "media-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${self}`,
  ].join('; ')
}

/**
 * The origin that the browser used to load the app. Proxies can rewrite Host,
 * so a same-origin iframe request's Referer is the most reliable signal.
 */
export function sandboxOrigin(headers: {
  host?: string | string[]
  'x-forwarded-host'?: string | string[]
  'x-forwarded-proto'?: string | string[]
  referer?: string | string[]
  origin?: string | string[]
}): string {
  const pick = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value)
  for (const candidate of [pick(headers.origin), pick(headers.referer)]) {
    if (!candidate) continue
    try {
      const origin = new URL(candidate).origin
      if (origin.startsWith('http')) return origin
    } catch {
      // Fall through to the header-derived origin.
    }
  }
  return requestOrigin(headers)
}

export function requestOrigin(headers: {
  host?: string | string[]
  'x-forwarded-host'?: string | string[]
  'x-forwarded-proto'?: string | string[]
}): string {
  const pick = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value)
  const host = pick(headers['x-forwarded-host']) ?? pick(headers.host) ?? 'localhost:3000'
  const proto =
    pick(headers['x-forwarded-proto']) ??
    (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')
  return `${proto.split(',')[0]}://${host.split(',')[0]}`
}
