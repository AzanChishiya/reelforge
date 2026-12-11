import type { SupabaseClient } from '@supabase/supabase-js'
import { ApiError } from './http.js'
import { discoverExtensions, fetchRepo, parseRepoUrl, type RepoRef } from './github.js'
import { inspectRepository, type RepositoryPreview } from './repositoryInspection.js'
import { log } from './log.js'

export const OFFICIAL_REPOSITORIES = [
  (process.env.OFFICIAL_REPO_URL ?? 'https://github.com/AzanChishiya/reelforge').toLowerCase().replace(/\.git$/, ''),
]

export function normaliseRepoUrl(owner: string, repo: string): string {
  return `https://github.com/${owner}/${repo}`.toLowerCase()
}

function tierFor(userId: string | null, url: string): 'official' | 'community' | 'local' {
  if (userId) return 'local'
  return OFFICIAL_REPOSITORIES.includes(url.toLowerCase().replace(/\.git$/, '')) ? 'official' : 'community'
}

/** True for a first-party default, whether or not migration 0002 is applied. */
export function isDefaultExtension(row: any): boolean {
  const flagged = typeof row?.is_default === 'boolean' ? row.is_default : row?.tier === 'official'
  const active = typeof row?.is_active === 'boolean' ? row.is_active : true
  return Boolean(flagged && active && row?.status === 'active')
}

/** Compatibility label for an extension row, with a pre-migration fallback. */
export function compatibilityOf(row: any): 'native' | 'metadata-only' {
  if (row?.compatibility_mode === 'metadata-only') return 'metadata-only'
  if (row?.compatibility_mode === 'native') return 'native'
  return row?.manifest?.schema === 'cloudstream' ? 'metadata-only' : 'native'
}

/**
 * Persist a CloudStream repository. The plugins are stored as metadata only:
 * `.cs3` files are compiled Android bytecode and never execute in a browser.
 */
async function addCloudStreamRepository(
  supa: SupabaseClient,
  preview: RepositoryPreview,
  userId: string,
): Promise<{ repositoryId: string; discovered: number; errors: string[]; schema: string; compatibility: 'metadata-only' }> {
  const url = preview.url.toLowerCase().replace(/\.git$/, '')
  const { data: existing } = await supa.from('rf_repositories').select('id, user_id').eq('url', url).maybeSingle()
  if (existing && existing.user_id !== null && existing.user_id !== userId) {
    throw new ApiError(409, 'repository_exists', 'That repository was added by another account.')
  }

  const { data: repoRow, error } = await supa
    .from('rf_repositories')
    .upsert(
      {
        user_id: userId,
        url,
        owner: preview.owner.slice(0, 100),
        name: preview.name.slice(0, 100),
        description: preview.description,
        stars: null,
        default_branch: 'main',
        status: preview.installable ? 'verified' : 'invalid',
        error: preview.errors[0] ?? null,
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: 'url' },
    )
    .select('*')
    .single()
  if (error) {
    log('error', 'extensions.cloudstream_write_failed', { message: error.message })
    throw new ApiError(500, 'repository_write_failed', 'Could not save the repository.')
  }

  for (const plugin of preview.extensions.slice(0, 40)) {
    const { data: clash } = await supa.from('rf_extensions').select('id, repository_id').eq('id', plugin.id).maybeSingle()
    if (clash && clash.repository_id && clash.repository_id !== repoRow.id) continue
    const manifest = {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      version: plugin.version,
      author: plugin.author,
      license: 'unknown',
      entry: 'extension.js',
      sdkVersion: '1.0',
      categories: ['other'],
      capabilities: [],
      permissions: [],
      allowedHosts: [],
      schema: 'cloudstream',
      compatibility: 'metadata-only',
    }
    const { error: extError } = await supa.from('rf_extensions').upsert(
      {
        id: plugin.id,
        repository_id: repoRow.id,
        name: plugin.name,
        description: plugin.description,
        version: plugin.version,
        author: plugin.author,
        icon_url: null,
        categories: ['other'],
        capabilities: [],
        permissions: [],
        sdk_version: '1.0',
        manifest,
        entry_path: 'metadata-only',
        tier: 'community',
        // Visible in the catalog, but install is refused for metadata-only rows.
        status: 'active',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    )
    if (extError) log('error', 'extensions.cloudstream_extension_failed', { message: extError.message })
  }

  return {
    repositoryId: repoRow.id,
    discovered: preview.extensions.length,
    errors: preview.errors.slice(0, 5),
    schema: preview.schema,
    compatibility: 'metadata-only',
  }
}

export async function addRepository(
  supa: SupabaseClient,
  rawUrl: string,
  userId: string | null,
  options: { approved?: boolean } = {},
): Promise<{
  repositoryId: string
  discovered: number
  errors: string[]
  schema?: string
  compatibility?: 'native' | 'metadata-only'
}> {
  if (!userId) throw new ApiError(401, 'unauthenticated', 'Sign in to add a repository.')

  // Inspect first. Nothing is saved until the schema is known and the caller
  // has passed the preview gate.
  const preview = await inspectRepository(rawUrl)
  if (preview.schema !== 'reelforge') {
    if (options.approved !== true) {
      throw new ApiError(409, 'preview_required', 'Review and approve the repository before adding it.', {
        preview,
      })
    }
    if (!preview.installable) {
      throw new ApiError(422, 'repository_empty', preview.errors[0] ?? 'That repository contains nothing usable.')
    }
    return addCloudStreamRepository(supa, preview, userId)
  }

  const ref = parseRepoUrl(rawUrl)
  const repo = await fetchRepo(ref)
  const url = normaliseRepoUrl(ref.owner, ref.repo)

  const { data: existing } = await supa
    .from('rf_repositories')
    .select('id, user_id')
    .eq('url', url)
    .maybeSingle()
  if (existing && existing.user_id !== null && existing.user_id !== userId) {
    throw new ApiError(409, 'repository_exists', 'That repository was added by another account.')
  }
  if (existing && existing.user_id === null) {
    // Already curated by the platform: report the extensions it provides.
    const { count } = await supa
      .from('rf_extensions')
      .select('id', { count: 'exact', head: true })
      .eq('repository_id', existing.id)
    return { repositoryId: existing.id, discovered: count ?? 0, errors: [] }
  }

  const { data: repoRow, error } = await supa
    .from('rf_repositories')
    .upsert(
      {
        user_id: userId,
        url,
        owner: repo.owner,
        name: repo.name,
        description: repo.description,
        stars: repo.stars,
        default_branch: repo.defaultBranch,
        status: 'pending',
        error: null,
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: 'url' },
    )
    .select('*')
    .single()
  if (error) {
    console.error('[extensions] repository write failed', error.message)
    throw new ApiError(500, 'repository_write_failed', 'Could not save the repository.')
  }

  const result = await syncRepository(supa, repoRow, repo)
  return {
    repositoryId: repoRow.id,
    discovered: result.discovered,
    errors: result.errors,
    schema: 'reelforge',
    compatibility: 'native',
  }
}

export async function syncRepository(
  supa: SupabaseClient,
  repoRow: any,
  known?: Awaited<ReturnType<typeof fetchRepo>>,
): Promise<{ discovered: number; errors: string[] }> {
  // Metadata-only repositories have no runnable code to re-scan.
  const imported = repoRow.url && !repoRow.url.startsWith('https://github.com/')
  if (imported) {
    const { count } = await supa
      .from('rf_extensions')
      .select('id', { count: 'exact', head: true })
      .eq('repository_id', repoRow.id)
    return { discovered: count ?? 0, errors: [] }
  }
  const ref: RepoRef = { owner: repoRow.owner, repo: repoRow.name }
  let repo = known
  try {
    if (!repo) repo = await fetchRepo(ref)
  } catch (error) {
    await supa
      .from('rf_repositories')
      .update({
        status: 'unavailable',
        error: error instanceof Error ? error.message : 'Repository is unavailable.',
        last_synced_at: new Date().toISOString(),
      })
      .eq('id', repoRow.id)
    if (error instanceof ApiError) throw error
    return { discovered: 0, errors: ['Repository is unavailable.'] }
  }

  const branch = repo.defaultBranch || repoRow.default_branch || 'main'
  const { found, errors } = await discoverExtensions(ref, branch)
  const tier = tierFor(repoRow.user_id, repoRow.url)

  for (const ext of found) {
    const manifest = ext.validation.manifest!
    const entryPath = ext.path === '.' ? manifest.entry : `${ext.path}/${manifest.entry}`
    const { data: clash } = await supa
      .from('rf_extensions')
      .select('id, repository_id')
      .eq('id', manifest.id)
      .maybeSingle()
    if (clash && clash.repository_id && clash.repository_id !== repoRow.id) continue

    // A moderator may have disabled the extension. A repository sync must not
    // switch it back on.
    const { data: current } = await supa
      .from('rf_extensions')
      .select('status')
      .eq('id', manifest.id)
      .maybeSingle()

    const { error } = await supa.from('rf_extensions').upsert(
      {
        id: manifest.id,
        repository_id: repoRow.id,
        name: manifest.name,
        description: manifest.description,
        version: manifest.version,
        author: manifest.author,
        icon_url: manifest.icon ?? null,
        categories: manifest.categories,
        capabilities: manifest.capabilities,
        permissions: manifest.permissions,
        sdk_version: manifest.sdkVersion,
        manifest,
        entry_path: entryPath,
        tier,
        status: current?.status === 'disabled' ? 'disabled' : 'active',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    )
    if (error) console.error('[extensions] extension upsert failed', error.message)
  }

  const errorMessages = errors.flatMap((e) => e.validation.errors)
  await supa
    .from('rf_repositories')
    .update({
      status: found.length > 0 ? 'verified' : 'invalid',
      error: found.length > 0 ? null : errorMessages[0] ?? 'No ReelForge manifest was found.',
      description: repo.description,
      stars: repo.stars,
      default_branch: branch,
      last_synced_at: new Date().toISOString(),
    })
    .eq('id', repoRow.id)

  return { discovered: found.length, errors: errorMessages.slice(0, 5) }
}

export async function loadExtension(supa: SupabaseClient, extensionId: string) {
  const { data, error } = await supa
    .from('rf_extensions')
    .select('*, repository:rf_repositories(*)')
    .eq('id', extensionId)
    .maybeSingle()
  if (error) {
    console.error('[extensions] lookup failed', error.message)
    throw new ApiError(500, 'lookup_failed', 'Could not load the extension.')
  }
  if (!data) throw new ApiError(404, 'extension_not_found', 'Extension not found.')
  return data
}

export async function assertInstalledRow(
  supa: SupabaseClient,
  userId: string,
  extensionId: string,
): Promise<any> {
  if (!extensionId) throw new ApiError(400, 'invalid_extension', 'Extension id is required.')
  const { data } = await supa
    .from('rf_installations')
    .select('*')
    .eq('user_id', userId)
    .eq('extension_id', extensionId)
    .maybeSingle()
  if (!data) throw new ApiError(403, 'not_installed', 'Install the extension before using it.')
  return data
}

/** A disabled extension must still be reachable so the user can enable it again. */
export async function assertInstalled(
  supa: SupabaseClient,
  userId: string,
  extensionId: string,
): Promise<any> {
  const data = await assertInstalledRow(supa, userId, extensionId)
  if (!data.enabled) throw new ApiError(403, 'extension_disabled', 'That extension is disabled.')
  return data
}
