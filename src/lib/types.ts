/** Shared domain types for ReelForge. */

export type MediaType = 'movie' | 'series' | 'anime' | 'documentary' | 'short' | 'other'

export type ExtensionTier = 'official' | 'community' | 'local'

export type ExtensionCapability = 'browse' | 'search' | 'details' | 'sources' | 'subtitles'

export interface SubtitleTrack {
  id: string
  label: string
  language: string
  url: string
  format: 'vtt' | 'srt'
  default?: boolean
}

export interface PlaybackSource {
  id: string
  provider: string
  label: string
  url: string
  format: 'mp4' | 'webm' | 'hls' | 'dash'
  quality?: string
  subtitles?: SubtitleTrack[]
  /** True when the extension verified the source responded successfully. */
  verified?: boolean
}

export interface Episode {
  id: string
  season: number
  episode: number
  title: string
  description?: string
  runtimeSeconds?: number
  stillUrl?: string
  airDate?: string
}

export interface CastMember {
  name: string
  role?: string
  character?: string
}

export interface MediaSummary {
  /** Deterministic id: `${extensionId}:${externalId}` */
  id: string
  extensionId: string
  externalId: string
  type: MediaType
  title: string
  year?: number
  posterUrl?: string
  backdropUrl?: string
  description?: string
  genres: string[]
  runtimeSeconds?: number
  /** Provider identifiers used for duplicate detection, e.g. { imdb: 'tt001' }. */
  identifiers?: Record<string, string>
}

export interface MediaDetails extends MediaSummary {
  cast?: CastMember[]
  crew?: CastMember[]
  seasons?: { season: number; episodes: Episode[] }[]
  sources?: PlaybackSource[]
  subtitles?: SubtitleTrack[]
  similar?: MediaSummary[]
  license?: string
  providerUrl?: string
}

export interface LibraryMedia {
  media: MediaSummary
  addedAt: string
  note?: string
}

export interface ProgressEntry {
  mediaId: string
  episodeId: string
  positionSeconds: number
  durationSeconds: number | null
  completed: boolean
  updatedAt: string
  media?: MediaSummary
}

export interface HistoryEntry {
  id: string
  mediaId: string
  episodeId: string | null
  positionSeconds: number
  durationSeconds: number | null
  completed: boolean
  watchedAt: string
  media?: MediaSummary
}

export interface Collection {
  id: string
  name: string
  description: string | null
  createdAt: string
  itemCount: number
  items?: LibraryMedia[]
}

export type UserRole = 'user' | 'moderator' | 'admin'

export interface PublicUser {
  id: string
  email: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  bio: string | null
  role: UserRole
  emailVerified: boolean
  createdAt: string
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'system'
  accent: 'ember' | 'glacier' | 'gold' | 'violet'
  density: 'comfortable' | 'compact'
  language: string
  autoplayNext: boolean
  rememberPosition: boolean
  defaultSpeed: number
  preferredSubtitle: string | null
  preferredAudio: string | null
  autoUpdateExtensions: boolean
  keepHistory: boolean
  storeSearchHistory: boolean
  preferences: Record<string, unknown>
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
  accent: 'ember',
  density: 'comfortable',
  language: 'en',
  autoplayNext: true,
  rememberPosition: true,
  defaultSpeed: 1,
  preferredSubtitle: null,
  preferredAudio: null,
  autoUpdateExtensions: true,
  keepHistory: true,
  storeSearchHistory: true,
  preferences: {},
}

export interface ExtensionManifest {
  id: string
  name: string
  description: string
  version: string
  author: string
  license: string
  repository?: string
  homepage?: string
  icon?: string
  entry: string
  sdkVersion: string
  categories: MediaType[]
  capabilities: ExtensionCapability[]
  permissions: ExtensionCapability[]
  allowedHosts: string[]
}

export interface RepositoryInfo {
  id: string
  url: string
  owner: string
  name: string
  description: string | null
  stars: number | null
  defaultBranch: string
  status: 'pending' | 'verified' | 'invalid' | 'unavailable'
  error: string | null
  lastSyncedAt: string | null
  tier: ExtensionTier
  ownedByUser: boolean
}

export interface ExtensionRecord {
  id: string
  name: string
  description: string
  version: string
  author: string
  iconUrl: string | null
  categories: MediaType[]
  capabilities: ExtensionCapability[]
  permissions: ExtensionCapability[]
  sdkVersion: string
  manifest: ExtensionManifest
  tier: ExtensionTier
  status: 'active' | 'disabled' | 'incompatible'
  repositoryUrl: string | null
  repositoryId: string | null
  entryPath: string
  updatedAt: string
  installed: boolean
  enabled: boolean
  installedVersion: string | null
  updateAvailable: boolean
  compatible: boolean
  /** `metadata-only` means the code cannot run in a browser (compiled bytecode). */
  compatibility: 'native' | 'metadata-only'
  isDefault: boolean
}

export interface MediaFilters {
  type?: MediaType | 'all'
  genre?: string
  yearFrom?: number
  yearTo?: number
  sort?: 'relevance' | 'newest' | 'oldest' | 'title'
}
