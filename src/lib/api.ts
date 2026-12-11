import type {
  Collection,
  ExtensionRecord,
  ExtensionManifest,
  HistoryEntry,
  LibraryMedia,
  MediaSummary,
  ProgressEntry,
  PublicUser,
  RepositoryInfo,
  UserSettings,
} from './types'

export class ApiError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  keepalive?: boolean
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  if ((options.method ?? 'GET') !== 'GET') headers['x-reelforge-csrf'] = '1'

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      signal: options.signal,
      keepalive: options.keepalive,
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new ApiError(0, 'network_error', 'The network is unavailable. Check your connection.')
  }

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; details?: unknown } })?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'request_failed',
      error?.message ?? 'The request failed.',
      error?.details,
    )
  }
  const data = (payload as { data?: unknown })?.data
  return (data ?? payload) as T
}

export interface MeResponse {
  user: PublicUser | null
  settings: UserSettings | null
  counts?: { watchlist: number; inProgress: number; extensions: number }
}

export const api = {
  me: () => request<MeResponse>('/api/auth/me'),
  register: (body: { email: string; password: string; username: string; displayName?: string }) =>
    request<{ user: PublicUser; settings: UserSettings }>('/api/auth/register', { method: 'POST', body }),
  login: (body: { email: string; password: string }) =>
    request<{ user: PublicUser; settings: UserSettings }>('/api/auth/login', { method: 'POST', body }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: {} }),
  updateProfile: (body: Record<string, unknown>) =>
    request<{ user: PublicUser }>('/api/auth/profile', { method: 'POST', body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/password', { method: 'POST', body }),
  updateSettings: (body: Partial<UserSettings>) =>
    request<{ settings: UserSettings }>('/api/auth/settings', { method: 'POST', body }),
  sessions: () =>
    request<{
      sessions: { id: string; userAgent: string; createdAt: string; lastSeenAt: string; current: boolean }[]
    }>('/api/auth/sessions'),
  revokeOtherSessions: () => request<{ ok: boolean }>('/api/auth/sessions', { method: 'POST', body: {} }),
  deleteAccount: (password: string) => request<{ ok: boolean }>('/api/auth/delete', { method: 'POST', body: { password } }),

  library: () =>
    request<{
      watchlist: LibraryMedia[]
      favourites: LibraryMedia[]
      collections: Collection[]
      collectionItems: { collection_id: string; media_id: string; note: string | null }[]
      progress: ProgressEntry[]
      history: HistoryEntry[]
      notes: { mediaId: string; note: string }[]
    }>('/api/library/summary'),

  toggleList: (kind: 'watchlist' | 'favourites', media: MediaSummary, remove: boolean) =>
    request<{ mediaId: string; active: boolean }>(`/api/library/${kind}`, {
      method: remove ? 'DELETE' : 'POST',
      body: remove ? { mediaId: media.id } : { mediaId: media.id, media },
    }),

  createCollection: (name: string, description?: string) =>
    request<{ collection: Collection }>('/api/library/collections', {
      method: 'POST',
      body: { name, description },
    }),
  deleteCollection: (id: string) =>
    request<{ ok: boolean }>(`/api/library/collections?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  collectionItems: (collectionId: string) =>
    request<{ items: { media: MediaSummary; note: string | null }[] }>(
      `/api/library/collection-items?collectionId=${encodeURIComponent(collectionId)}`,
    ),
  addToCollection: (collectionId: string, media: MediaSummary) =>
    request<{ ok: boolean }>('/api/library/collection-items', {
      method: 'POST',
      body: { collectionId, mediaId: media.id, media },
    }),
  removeFromCollection: (collectionId: string, mediaId: string) =>
    request<{ ok: boolean }>(
      `/api/library/collection-items?collectionId=${encodeURIComponent(collectionId)}&mediaId=${encodeURIComponent(mediaId)}`,
      { method: 'DELETE' },
    ),
  saveNote: (media: MediaSummary, note: string) =>
    request<{ ok: boolean }>('/api/library/notes', {
      method: note ? 'POST' : 'DELETE',
      body: { mediaId: media.id, media, note },
    }),

  progress: (mediaId?: string) =>
    request<{ progress: ProgressEntry[] }>(`/api/progress${mediaId ? `?mediaId=${encodeURIComponent(mediaId)}` : ''}`),
  saveProgress: (body: {
    media: MediaSummary
    episodeId: string
    positionSeconds: number
    durationSeconds: number | null
    completed: boolean
  }) => request<{ savedAt: string }>('/api/progress', { method: 'POST', body, keepalive: true }),

  history: (limit = 60) => request<{ history: HistoryEntry[] }>(`/api/history?limit=${limit}`),
  removeHistory: (id: string) =>
    request<{ removed: string }>(`/api/history?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearHistory: () => request<{ cleared: boolean }>('/api/history?id=all', { method: 'DELETE' }),

  search: (query: string, signal?: AbortSignal) =>
    request<{
      query: string
      cached: MediaSummary[]
      library: MediaSummary[]
      watchlist: MediaSummary[]
      history: (MediaSummary & { watchedAt: string })[]
      recentSearches?: string[]
    }>(`/api/search?q=${encodeURIComponent(query)}`, { signal }),
  recordSearch: (query: string, resultCount: number) =>
    request<{ recorded: boolean }>('/api/search', { method: 'POST', body: { query, resultCount } }).catch(() => ({
      recorded: false,
    })),
  rememberMedia: (item: MediaSummary) =>
    request<{ id: string }>('/api/media', { method: 'POST', body: { item } }).catch(() => ({ id: item.id })),

  extensions: () =>
    request<{ extensions: ExtensionRecord[]; repositories: (RepositoryInfo & { extensionCount?: number })[] }>(
      '/api/extensions/list',
    ),
  catalog: () => request<{ extensions: ExtensionRecord[] }>('/api/extensions/catalog'),
  previewRepository: (url: string) =>
    request<{ preview: RepositoryPreview }>('/api/extensions/preview', {
      method: 'POST',
      body: { url },
    }),
  addRepository: (url: string, options: { approved?: boolean } = {}) =>
    request<{
      repositoryId: string
      discovered: number
      errors: string[]
      schema?: string
      compatibility?: 'native' | 'metadata-only'
    }>('/api/extensions/repositories', {
      method: 'POST',
      body: { url, approved: options.approved === true },
    }),
  removeRepository: (id: string) =>
    request<{ removed: string }>(`/api/extensions/repositories?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  syncRepository: (repositoryId: string) =>
    request<{ discovered: number; errors: string[] }>('/api/extensions/sync', {
      method: 'POST',
      body: { repositoryId },
    }),
  installExtension: (extensionId: string, permissions: string[] = []) =>
    request<{ installed: boolean; version: string }>('/api/extensions/install', {
      method: 'POST',
      body: { extensionId, acceptPermissions: true, permissions },
    }),
  uninstallExtension: (extensionId: string) =>
    request<{ installed: boolean }>('/api/extensions/uninstall', { method: 'POST', body: { extensionId } }),
  toggleExtension: (extensionId: string, enabled: boolean) =>
    request<{ enabled: boolean }>('/api/extensions/toggle', {
      method: 'POST',
      body: { extensionId, enabled },
    }),
  extensionSource: (extensionId: string) =>
    request<{ url: string; official?: boolean }>(
      `/api/extensions/source?extensionId=${encodeURIComponent(extensionId)}`,
    ),
  reportExtension: (extensionId: string, reason: string, details: string) =>
    request<{ reported: boolean }>('/api/extensions/report', {
      method: 'POST',
      body: { extensionId, reason, details },
    }),
  logExtensionError: (extensionId: string, kind: string, message: string) =>
    request<{ logged: boolean }>('/api/extensions/error', {
      method: 'POST',
      body: { extensionId, kind, message },
    }).catch(() => ({ logged: false })),

  trackEvent: (body: {
    kind: 'error' | 'playback' | 'extension' | 'performance' | 'cache' | 'api'
    name: string
    durationMs?: number | null
    meta?: Record<string, string | number | boolean | null>
  }) => request<{ recorded: boolean }>('/api/events', { method: 'POST', body }).catch(() => ({ recorded: false })),

  adminStats: () =>
    request<{
      stats: Record<string, number>
      recentEvents: { kind: string; name: string; duration_ms: number | null; created_at: string }[]
    }>('/api/admin/stats'),
  adminReports: () =>
    request<{ reports: Record<string, unknown>[] }>('/api/admin/reports'),
  resolveReport: (id: string, status: 'resolved' | 'dismissed') =>
    request<{ ok: boolean }>('/api/admin/reports', { method: 'POST', body: { id, status } }),
  adminExtensions: () => request<{ extensions: ExtensionRecord[] }>('/api/admin/extensions'),
  setExtensionStatus: (extensionId: string, status: 'active' | 'disabled') =>
    request<{ ok: boolean }>('/api/admin/extensions', { method: 'POST', body: { extensionId, status } }),
  adminEvents: () =>
    request<{ events: { kind: string; name: string; duration_ms: number | null; created_at: string }[] }>(
      '/api/admin/events',
    ),
  adminAudit: () => request<{ audit: Record<string, unknown>[] }>('/api/admin/audit'),

  manifestExample: () => request<{ manifest: ExtensionManifest }>('/api/extensions/catalog').catch(() => ({ extensions: [] })),
}

export interface RepositoryPreviewExtension {
  id: string
  name: string
  version: string
  author: string
  description: string
  compatibility: 'native' | 'metadata-only'
  capabilities: string[]
  permissions: string[]
  allowedHosts: string[]
}

export interface RepositoryPreview {
  url: string
  origin: string
  schema: 'reelforge' | 'cloudstream-repo' | 'cloudstream-plugins' | 'unknown'
  owner: string
  name: string
  description: string | null
  extensions: RepositoryPreviewExtension[]
  permissions: { network: string[]; capabilities: string[] }
  warnings: string[]
  errors: string[]
  installable: boolean
}

export type { ExtensionManifest }
