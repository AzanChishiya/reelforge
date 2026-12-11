import type {
  HistoryEntry,
  MediaSummary,
  MediaType,
  ProgressEntry,
  UserSettings,
} from '../../src/lib/types.js'
import { DEFAULT_SETTINGS } from '../../src/lib/types.js'

export function mediaId(extensionId: string, externalId: string): string {
  return `${extensionId}:${externalId}`.slice(0, 200)
}

export function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function num(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : undefined
}

export function toMediaSummary(row: any): MediaSummary {
  return {
    id: str(row.id),
    extensionId: str(row.extension_id),
    externalId: str(row.external_id),
    type: (str(row.type) || 'other') as MediaType,
    title: str(row.title, 'Untitled'),
    year: num(row.year),
    posterUrl: row.poster_url ?? undefined,
    backdropUrl: row.backdrop_url ?? undefined,
    description: row.description ?? undefined,
    genres: Array.isArray(row.genres) ? row.genres : [],
    runtimeSeconds: num(row.runtime_seconds),
    identifiers:
      row.metadata && typeof row.metadata === 'object' && row.metadata.identifiers
        ? row.metadata.identifiers
        : undefined,
  }
}

export function mediaRowFromInput(input: {
  extensionId: string
  externalId: string
  type: MediaType
  title: string
  year?: number | null
  posterUrl?: string | null
  backdropUrl?: string | null
  description?: string | null
  genres: string[]
  runtimeSeconds?: number | null
  identifiers?: Record<string, string>
}) {
  return {
    id: mediaId(input.extensionId, input.externalId),
    extension_id: input.extensionId,
    external_id: input.externalId,
    type: input.type,
    title: input.title,
    year: input.year ?? null,
    poster_url: input.posterUrl ?? null,
    backdrop_url: input.backdropUrl ?? null,
    description: input.description ?? null,
    genres: input.genres,
    runtime_seconds: input.runtimeSeconds ?? null,
    metadata: { identifiers: input.identifiers ?? {} },
    updated_at: new Date().toISOString(),
  }
}

export function toSettings(row: any): UserSettings {
  if (!row) return { ...DEFAULT_SETTINGS }
  return {
    theme: (row.theme ?? 'system') as UserSettings['theme'],
    accent: (row.accent ?? 'ember') as UserSettings['accent'],
    density: (row.density ?? 'comfortable') as UserSettings['density'],
    language: row.language ?? 'en',
    autoplayNext: row.autoplay_next ?? true,
    rememberPosition: row.remember_position ?? true,
    defaultSpeed: Number(row.default_speed ?? 1),
    preferredSubtitle: row.preferred_subtitle ?? null,
    preferredAudio: row.preferred_audio ?? null,
    autoUpdateExtensions: row.auto_update_extensions ?? true,
    keepHistory: row.keep_history ?? true,
    storeSearchHistory: row.store_search_history ?? true,
    preferences: (row.preferences as Record<string, unknown>) ?? {},
  }
}

export function toProgressEntry(row: any): ProgressEntry {
  return {
    mediaId: str(row.media_id),
    episodeId: str(row.episode_id, ''),
    positionSeconds: num(row.position_seconds) ?? 0,
    durationSeconds: num(row.duration_seconds) ?? null,
    completed: Boolean(row.completed),
    updatedAt: str(row.updated_at),
    media: row.media ? toMediaSummary(row.media) : undefined,
  }
}

export function toHistoryEntry(row: any): HistoryEntry {
  return {
    id: str(row.id),
    mediaId: str(row.media_id),
    episodeId: row.episode_id ?? null,
    positionSeconds: num(row.position_seconds) ?? 0,
    durationSeconds: num(row.duration_seconds) ?? null,
    completed: Boolean(row.completed),
    watchedAt: str(row.watched_at),
    media: row.media ? toMediaSummary(row.media) : undefined,
  }
}

export function toExtensionRecord(row: any, installation?: any | null, repositoryUrl?: string | null) {
  const manifest = row.manifest ?? {}
  const installedVersion = installation?.installed_version ?? null
  const compatibility: 'native' | 'metadata-only' =
    row.compatibility_mode === 'metadata-only' || manifest.schema === 'cloudstream'
      ? 'metadata-only'
      : 'native'
  const isDefault =
    typeof row.is_default === 'boolean' ? row.is_default : row.tier === 'official'
  return {
    id: str(row.id),
    name: str(row.name),
    description: str(row.description),
    version: str(row.version),
    author: str(row.author),
    iconUrl: row.icon_url ?? null,
    categories: Array.isArray(row.categories) ? row.categories : [],
    capabilities: Array.isArray(row.capabilities) ? row.capabilities : [],
    permissions: Array.isArray(row.permissions) ? row.permissions : [],
    sdkVersion: str(row.sdk_version),
    manifest,
    tier: str(row.tier, 'community'),
    status: str(row.status, 'active'),
    repositoryUrl: repositoryUrl ?? null,
    repositoryId: row.repository_id ?? null,
    entryPath: str(row.entry_path, 'extension.js'),
    updatedAt: str(row.updated_at),
    installed: Boolean(installation),
    enabled: installation ? Boolean(installation.enabled) : false,
    installedVersion,
    updateAvailable: Boolean(
      installation && installedVersion && installedVersion !== str(row.version),
    ),
    compatible: String(manifest.sdkVersion ?? row.sdk_version ?? '').split('.')[0] === '1',
    compatibility,
    isDefault: Boolean(isDefault),
  }
}
