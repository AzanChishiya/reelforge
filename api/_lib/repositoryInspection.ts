import { OutboundError, readBodyLimited, requestPinned, resolvePublicTarget } from './ssrf.js'
import { ApiError } from './http.js'
import { discoverExtensions, parseRepoUrl, type RepoRef } from './github.js'
import { validateManifest } from '../../src/lib/manifest.js'
import { metadataCache } from './cache.js'
import { log } from './log.js'

/**
 * Repository inspection for /api/extensions/preview.
 *
 * Everything here is read-only. A submitted URL is fetched with the fail-closed
 * outbound client (HTTPS, size cap, timeout, DNS checks, pinned socket), parsed
 * as JSON, and classified. No code from a repository is ever executed.
 */

export type RepositorySchema = 'reelforge' | 'cloudstream-repo' | 'cloudstream-plugins' | 'unknown'

export interface PreviewExtension {
  id: string
  name: string
  version: string
  author: string
  description: string
  compatibility: 'native' | 'metadata-only'
  capabilities: string[]
  permissions: string[]
  allowedHosts: string[]
  entry?: string
}

export interface RepositoryPreview {
  url: string
  origin: string
  schema: RepositorySchema
  owner: string
  name: string
  description: string | null
  extensions: PreviewExtension[]
  permissions: { network: string[]; capabilities: string[] }
  warnings: string[]
  errors: string[]
  installable: boolean
}

const JSON_LIMIT = 512 * 1024
const MAX_PLUGIN_LISTS = 4
const MAX_EXTENSIONS = 60
const REDIRECT_LIMIT = 2

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function text(value: unknown, max = 300): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export async function fetchJsonDocument(raw: string, signal?: AbortSignal): Promise<unknown> {
  let current = raw
  for (let hop = 0; hop <= REDIRECT_LIMIT; hop += 1) {
    const target = await resolvePublicTarget(current)
    const response = await requestPinned({
      target,
      method: 'GET',
      headers: { accept: 'application/json, text/plain;q=0.9', 'user-agent': 'ReelForge-RepositoryInspector/1.0' },
      timeoutMs: 8000,
      signal,
    })
    const status = response.statusCode ?? 0
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume()
      current = new URL(response.headers.location, target.url).toString()
      continue
    }
    if (status !== 200) {
      response.resume()
      throw new OutboundError(502, 'repository_unavailable', `The repository answered ${status}.`)
    }
    const type = String(response.headers['content-type'] ?? '').toLowerCase()
    if (type && !type.includes('json') && !type.includes('text/plain') && !type.includes('text/')) {
      response.resume()
      throw new OutboundError(415, 'not_json', 'That URL did not return JSON.')
    }
    const body = await readBodyLimited(response, JSON_LIMIT)
    try {
      return JSON.parse(body.toString('utf8'))
    } catch {
      throw new OutboundError(422, 'invalid_json', 'That file is not valid JSON.')
    }
  }
  throw new OutboundError(502, 'too_many_redirects', 'The repository redirected too many times.')
}

export function detectSchema(document: unknown): RepositorySchema {
  const record = asRecord(document)
  if (record && Array.isArray(record.pluginLists)) return 'cloudstream-repo'
  if (Array.isArray(document)) {
    const plugins = document.filter((entry) => {
      const item = asRecord(entry)
      return Boolean(item && text(item.internalName) && text(item.url))
    })
    if (plugins.length > 0) return 'cloudstream-plugins'
    return 'unknown'
  }
  if (record && (record.sdkVersion || record.capabilities || record.categories)) return 'reelforge'
  return 'unknown'
}

function cloudStreamExtensions(document: unknown): PreviewExtension[] {
  const list = Array.isArray(document) ? document : []
  const seen = new Set<string>()
  const out: PreviewExtension[] = []
  for (const entry of list.slice(0, MAX_EXTENSIONS)) {
    const item = asRecord(entry)
    if (!item) continue
    const internalName = text(item.internalName, 80)
    if (!internalName || seen.has(internalName)) continue
    seen.add(internalName)
    const url = text(item.url, 400)
    out.push({
      id: `cloudstream.${internalName.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 60)}`,
      name: text(item.name, 80) || internalName,
      version: text(item.version, 24) || '0.0.0',
      author: text(item.authors, 80) || text(item.author, 80) || 'Community',
      description: text(item.description, 300) || 'CloudStream plugin. Source code is compiled Kotlin (.cs3).',
      compatibility: 'metadata-only',
      capabilities: [],
      permissions: [],
      allowedHosts: [],
      entry: url || undefined,
    })
  }
  return out
}

async function previewCloudStream(document: unknown, url: URL): Promise<RepositoryPreview> {
  const warnings: string[] = []
  const errors: string[] = []
  let pluginsDocument: unknown = document
  const schema = detectSchema(document)

  if (schema === 'cloudstream-repo') {
    const record = asRecord(document)!
    const lists = (record.pluginLists as unknown[]).filter((entry) => typeof entry === 'string').slice(0, MAX_PLUGIN_LISTS)
    const merged: unknown[] = []
    for (const listUrl of lists) {
      try {
        const absolute = new URL(String(listUrl), url).toString()
        const fetched = await fetchJsonDocument(absolute)
        if (Array.isArray(fetched)) merged.push(...fetched)
        else errors.push('A plugin list did not contain an array.')
      } catch (error) {
        errors.push(error instanceof Error ? error.message : 'A plugin list could not be read.')
      }
    }
    pluginsDocument = merged
    warnings.push('CloudStream plugins are compiled Android Kotlin (.cs3) and cannot run in a browser sandbox.')
  }

  const extensions = cloudStreamExtensions(pluginsDocument)
  if (extensions.length === 0) errors.push('No CloudStream plugins were found in this file.')

  return {
    url: url.toString(),
    origin: url.origin,
    schema,
    owner: url.hostname,
    name: url.pathname.split('/').filter(Boolean).slice(-1)[0] ?? url.hostname,
    description: 'CloudStream repository. Imported for metadata only.',
    extensions,
    permissions: { network: [], capabilities: [] },
    warnings,
    errors,
    installable: extensions.length > 0,
  }
}

function nativePreview(document: unknown, url: URL): RepositoryPreview {
  const validation = validateManifest(document)
  const manifest = validation.manifest
  if (!validation.ok || !manifest) {
    return {
      url: url.toString(),
      origin: url.origin,
      schema: 'reelforge',
      owner: url.hostname,
      name: url.pathname.split('/').pop() ?? 'repository',
      description: null,
      extensions: [],
      permissions: { network: [], capabilities: [] },
      warnings: validation.warnings,
      errors: validation.errors,
      installable: false,
    }
  }
  return {
    url: url.toString(),
    origin: url.origin,
    schema: 'reelforge',
    owner: url.hostname,
    name: manifest.name,
    description: manifest.description,
    extensions: [
      {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        compatibility: 'native',
        capabilities: manifest.capabilities,
        permissions: manifest.permissions,
        allowedHosts: manifest.allowedHosts,
        entry: manifest.entry,
      },
    ],
    permissions: { network: manifest.allowedHosts, capabilities: manifest.permissions },
    warnings: validation.warnings,
    errors: [],
    installable: true,
  }
}

/** Inspect a GitHub repository that uses the native extensions/examples layout. */
async function previewGitHubRepository(ref: RepoRef): Promise<RepositoryPreview> {
  const repoUrl = `https://github.com/${ref.owner}/${ref.repo}`
  const attempt = await discoverExtensions(ref, 'main')
  const extensions: PreviewExtension[] = []
  const errors: string[] = []
  const hosts = new Set<string>()
  const capabilities = new Set<string>()
  for (const found of attempt.found.slice(0, 20)) {
    const manifest = found.validation.manifest!
    manifest.allowedHosts.forEach((host) => hosts.add(host))
    manifest.permissions.forEach((permission) => capabilities.add(permission))
    extensions.push({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      author: manifest.author,
      description: manifest.description,
      compatibility: 'native',
      capabilities: manifest.capabilities,
      permissions: manifest.permissions,
      allowedHosts: manifest.allowedHosts,
      entry: found.path === '.' ? manifest.entry : `${found.path}/${manifest.entry}`,
    })
  }
  for (const failed of attempt.errors.slice(0, 5)) {
    errors.push(`${failed.path}: ${failed.validation.errors[0] ?? 'Invalid manifest.'}`)
  }
  return {
    url: repoUrl,
    origin: 'https://github.com',
    schema: 'reelforge',
    owner: ref.owner,
    name: ref.repo,
    description: null,
    extensions,
    permissions: { network: [...hosts], capabilities: [...capabilities] },
    warnings: [],
    errors,
    installable: extensions.length > 0,
  }
}

export async function inspectRepository(rawInput: string): Promise<RepositoryPreview> {
  const input = rawInput.trim()
  if (!input) throw new ApiError(400, 'invalid_repository', 'Enter a repository URL.')
  if (input.length > 400) throw new ApiError(400, 'invalid_repository', 'That URL is too long.')

  return metadataCache.remember(`repo-preview:${input.toLowerCase()}`, async () => {
    try {
    let parsed: URL
    try {
      parsed = new URL(input)
    } catch {
      // owner/repo shorthand for a GitHub repository.
      return previewGitHubRepository(parseRepoUrl(input))
    }

    if (parsed.protocol !== 'https:') {
      throw new ApiError(400, 'invalid_repository', 'Repository URLs must use https.')
    }

    const isGitHub = parsed.hostname === 'github.com' || parsed.hostname === 'www.github.com'
    const isJson = /\.json$/i.test(parsed.pathname)
    if (isGitHub && !isJson) {
      return previewGitHubRepository(parseRepoUrl(input))
    }

    const document = await fetchJsonDocument(parsed.toString())
    const schema = detectSchema(document)
    if (schema === 'cloudstream-repo' || schema === 'cloudstream-plugins') {
      return previewCloudStream(document, parsed)
    }
    if (schema === 'reelforge') return nativePreview(document, parsed)
    throw new ApiError(422, 'unknown_schema', 'That JSON is not a ReelForge or CloudStream repository file.')
    } catch (error) {
      if (error instanceof OutboundError) {
        throw new ApiError(error.status >= 400 && error.status < 600 ? error.status : 502, 'repository_unavailable', error.message)
      }
      throw error
    }
  })
}

export { log }
