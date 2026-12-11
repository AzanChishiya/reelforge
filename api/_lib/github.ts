import { MANIFEST_FILENAMES, validateManifest, type ManifestValidation } from '../../src/lib/manifest.js'
import { ApiError } from './http.js'

export interface RepoRef {
  owner: string
  repo: string
}

export interface GitHubRepo {
  owner: string
  name: string
  description: string | null
  stars: number | null
  defaultBranch: string
  htmlUrl: string
  archived: boolean
  pushedAt: string | null
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/

/** Accepts https URLs, git+https, trailing .git, or "owner/repo". */
export function parseRepoUrl(input: string): RepoRef {
  const raw = input.trim()
  const ownerRepo = /^([\w.-]+)\/([\w.-]+)$/
  let owner: string | undefined
  let repo: string | undefined
  const simple = raw.match(ownerRepo)
  if (simple) {
    owner = simple[1]
    repo = simple[2]
  } else {
    try {
      const url = new URL(raw)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocol')
      if (!/(^|\.)github\.com$/i.test(url.hostname)) {
        throw new ApiError(400, 'unsupported_host', 'Only GitHub repositories are supported.')
      }
      const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/')
      owner = parts[0]
      repo = parts[1]
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(400, 'invalid_repository', 'Enter a valid GitHub repository URL.')
    }
  }
  if (!owner || !repo || !OWNER_RE.test(owner) || !REPO_RE.test(repo)) {
    throw new ApiError(400, 'invalid_repository', 'Enter a valid GitHub repository URL.')
  }
  return { owner, repo: repo.replace(/\.git$/i, '') }
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'ReelForge/1.0 (+https://github.com/AzanChishiya/reelforge)',
  }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  return headers
}

async function githubFetch(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(url, { headers: githubHeaders(), signal: controller.signal })
    if (res.status === 404) throw new ApiError(404, 'repository_not_found', 'That repository does not exist or is private.')
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get('x-ratelimit-remaining')
      throw new ApiError(
        429,
        'github_rate_limited',
        remaining === '0'
          ? 'GitHub rate limit reached. Try again later.'
          : 'GitHub refused the request. Try again later.',
      )
    }
    if (!res.ok) {
      throw new ApiError(502, 'github_unavailable', 'GitHub did not answer the request.')
    }
    return res
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(504, 'github_timeout', 'GitHub did not answer in time. Try again.')
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchRepo(ref: RepoRef): Promise<GitHubRepo> {
  const res = await githubFetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`)
  const body = (await res.json()) as Record<string, unknown>
  return {
    owner: String(body.owner && (body.owner as Record<string, unknown>).login) || ref.owner,
    name: String(body.name ?? ref.repo),
    description: (body.description as string) ?? null,
    stars: typeof body.stargazers_count === 'number' ? body.stargazers_count : null,
    defaultBranch: String(body.default_branch ?? 'main'),
    htmlUrl: String(body.html_url ?? `https://github.com/${ref.owner}/${ref.repo}`),
    archived: Boolean(body.archived),
    pushedAt: (body.pushed_at as string) ?? null,
  }
}

async function rawFile(owner: string, repo: string, branch: string, path: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${path}`,
      { headers: { 'user-agent': 'ReelForge/1.0' }, signal: controller.signal, cache: 'no-store' },
    )
    if (!res.ok) return null
    const text = await res.text()
    return text.length > 64_000 ? null : text
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export interface DiscoveredExtension {
  path: string
  manifestPath: string
  validation: ManifestValidation
}

async function listExampleDirs(owner: string, repo: string, branch: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/contents/extensions/examples?ref=${encodeURIComponent(branch)}`,
      { headers: githubHeaders() },
    )
    if (!res.ok) return []
    const entries = (await res.json()) as Array<{ type?: string; path?: string }>
    return entries.filter((e) => e.type === 'dir' && e.path).map((e) => e.path as string).slice(0, 20)
  } catch {
    return []
  }
}

/**
 * Read a repository and return every valid manifest it contains.
 * Supports a manifest at the repository root and the `extensions/examples/<name>`
 * layout used by the official ReelForge template.
 */
export async function discoverExtensions(
  ref: RepoRef,
  branch: string,
): Promise<{ found: DiscoveredExtension[]; errors: DiscoveredExtension[] }> {
  const found: DiscoveredExtension[] = []
  const errors: DiscoveredExtension[] = []
  const seen = new Set<string>()

  const collect = async (basePath: string) => {
    for (const filename of MANIFEST_FILENAMES) {
      const path = basePath ? `${basePath}/${filename}` : filename
      const raw = await rawFile(ref.owner, ref.repo, branch, path)
      if (!raw) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        errors.push({
          path: basePath || '.',
          manifestPath: path,
          validation: { ok: false, errors: ['Manifest is not valid JSON.'], warnings: [] },
        })
        continue
      }
      const validation = validateManifest(parsed)
      const id = validation.manifest?.id
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      const entry = { path: basePath || '.', manifestPath: path, validation }
      if (validation.ok) found.push(entry)
      else errors.push(entry)
      return
    }
  }

  await collect('')
  if (found.length === 0) {
    const dirs = await listExampleDirs(ref.owner, ref.repo, branch)
    for (const dir of dirs) {
      await collect(dir)
    }
  }
  return { found, errors }
}

export async function fetchExtensionSource(
  ref: RepoRef,
  branch: string,
  entryPath: string,
): Promise<string> {
  const source = await rawFile(ref.owner, ref.repo, branch, entryPath)
  if (!source || source.length < 20) {
    throw new ApiError(404, 'entry_not_found', `Extension entry "${entryPath}" was not found.`)
  }
  return source
}
