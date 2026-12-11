import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from '@/lib/api'
import { cacheGet, cacheSet } from '@/lib/cache'
import { validateManifest } from '@/lib/manifest'
import type { ExtensionRecord, MediaSummary, PlaybackSource, RepositoryInfo, SubtitleTrack } from '@/lib/types'
import { dedupeResults, parseDetailsResult, parseSearchResult, parseSourcesResult } from '@/extensions/normalize'
import { ExtensionError, ExtensionSandbox } from '@/extensions/runtime'
import { useApp } from './AppContext'

export interface ExtensionHealth {
  state: 'idle' | 'ok' | 'error' | 'timeout'
  lastError?: string
  lastSuccessAt?: number
  lastAttemptAt?: number
}

export interface BrowseResult {
  items: MediaSummary[]
  total?: number
  errors: string[]
}

export interface MediaDetailResult extends MediaSummary {
  cast?: { name: string; role?: string; character?: string }[]
  crew?: { name: string; role?: string }[]
  sources?: PlaybackSource[]
  subtitles?: SubtitleTrack[]
  providerUrl?: string
  license?: string
}

interface ExtensionsContextValue {
  extensions: ExtensionRecord[]
  repositories: (RepositoryInfo & { extensionCount?: number })[]
  loading: boolean
  error: string | null
  installed: ExtensionRecord[]
  health: Record<string, ExtensionHealth>
  refresh: () => Promise<void>
  install: (extensionId: string) => Promise<boolean>
  uninstall: (extensionId: string) => Promise<void>
  toggle: (extensionId: string, enabled: boolean) => Promise<void>
  addRepository: (url: string, approved?: boolean) => Promise<{ discovered: number; errors: string[]; compatibility?: string } | null>
  removeRepository: (id: string) => Promise<void>
  syncRepository: (id: string) => Promise<void>
  report: (extensionId: string, reason: string, details: string) => Promise<void>
  browse: (category: string, options?: { page?: number; sort?: string; limit?: number }) => Promise<BrowseResult>
  search: (query: string, options?: { limit?: number }) => Promise<BrowseResult>
  details: (media: { id: string; extensionId: string; externalId: string }) => Promise<MediaDetailResult | null>
  sources: (media: { id: string; extensionId: string; externalId: string }) => Promise<{
    sources: PlaybackSource[]
    subtitles: SubtitleTrack[]
  } | null>
  disposeAll: () => void
}

const ExtensionsContext = createContext<ExtensionsContextValue | null>(null)

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0
  const workers = Array.from({ length: Math.min(limit, items.length) || 1 }, async () => {
    while (index < items.length) {
      const current = index
      index += 1
      results[current] = await fn(items[current])
    }
  })
  await Promise.all(workers)
  return results
}

export function ExtensionsProvider({ children }: { children: ReactNode }) {
  const { user, toast } = useApp()
  const [extensions, setExtensions] = useState<ExtensionRecord[]>([])
  const [repositories, setRepositories] = useState<ExtensionsContextValue['repositories']>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [health, setHealth] = useState<Record<string, ExtensionHealth>>({})
  const sandboxes = useRef(new Map<string, { sandbox: ExtensionSandbox; ready: Promise<void> }>())

  const markHealth = useCallback((id: string, patch: Partial<ExtensionHealth>) => {
    setHealth((current) => ({
      ...current,
      [id]: Object.assign({ state: 'idle' as const }, current[id] ?? {}, patch),
    }))
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      if (user) {
        const data = await api.extensions()
        setExtensions(data.extensions)
        setRepositories(data.repositories)
      } else {
        const data = await api.catalog()
        setExtensions(data.extensions)
        setRepositories([])
      }
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const disposeAll = useCallback(() => {
    sandboxes.current.forEach((entry) => entry.sandbox.dispose())
    sandboxes.current.clear()
  }, [])

  useEffect(() => disposeAll, [disposeAll])

  const installed = useMemo(
    () => extensions.filter((ext) => ext.installed && ext.enabled && ext.status === 'active'),
    [extensions],
  )

  const getSandbox = useCallback(
    async (ext: ExtensionRecord): Promise<ExtensionSandbox> => {
      const existing = sandboxes.current.get(ext.id)
      if (existing) {
        await existing.ready
        return existing.sandbox
      }
      const validation = validateManifest(ext.manifest)
      if (!validation.ok || !validation.manifest) {
        throw new ExtensionError('invalid_manifest', validation.errors[0] ?? 'The extension manifest is not valid.')
      }
      // Fetch the module text over an authenticated request, then hand it to the
      // sandbox. The frame stays opaque-origin and never needs credentials.
      const source = await api.extensionSource(ext.id)
      if (!source.url) throw new ExtensionError('source_unavailable', 'The extension source is not available.')
      const sourceResponse = await fetch(source.url, { credentials: 'same-origin' })
      if (!sourceResponse.ok) {
        throw new ExtensionError('source_unavailable', 'The extension source could not be loaded.')
      }
      const code = await sourceResponse.text()
      const sandbox = new ExtensionSandbox(validation.manifest, (message) => {
        console.warn(message)
      })
      const ready = sandbox
        .init(code)
        .then(() => {
          markHealth(ext.id, { state: 'ok', lastSuccessAt: Date.now() })
        })
        .catch((err) => {
          markHealth(ext.id, {
            state: err instanceof ExtensionError && err.code === 'timeout' ? 'timeout' : 'error',
            lastError: (err as Error).message,
            lastAttemptAt: Date.now(),
          })
          sandboxes.current.delete(ext.id)
          sandbox.dispose()
          throw err
        })
      sandboxes.current.set(ext.id, { sandbox, ready })
      await ready
      return sandbox
    },
    [markHealth],
  )

  const callExtension = useCallback(
    async <T,>(ext: ExtensionRecord, method: string, args: unknown[]): Promise<T> => {
      try {
        const sandbox = await getSandbox(ext)
        const result = await sandbox.call<T>(method, args, 14_000)
        markHealth(ext.id, { state: 'ok', lastSuccessAt: Date.now() })
        return result
      } catch (err) {
        const message = err instanceof Error ? err.message : 'The extension failed.'
        markHealth(ext.id, {
          state: err instanceof ExtensionError && err.code === 'timeout' ? 'timeout' : 'error',
          lastError: message,
          lastAttemptAt: Date.now(),
        })
        void api.logExtensionError(ext.id, method, message)
        throw err
      }
    },
    [getSandbox, markHealth],
  )

  const browse = useCallback(
    async (category: string, options: { page?: number; sort?: string; limit?: number } = {}) => {
      const candidates = installed.filter((ext) => ext.capabilities.includes('browse'))
      if (candidates.length === 0) {
        return { items: [], errors: [] }
      }
      const page = options.page ?? 1
      const limit = options.limit ?? 24
      const results = await mapWithConcurrency(candidates, 3, async (ext) => {
        const cacheKey = `browse:${ext.id}:${category}:${page}:${options.sort ?? 'popular'}:${limit}`
        const cached = await cacheGet<MediaSummary[]>(cacheKey)
        if (cached) return { items: cached, error: null as string | null }
        try {
          const data = await callExtension<unknown>(ext, 'browse', [{ category, page, limit, sort: options.sort }])
          const items = parseSearchResult(data, ext.id)
          // Never cache an empty page: a transient upstream failure would
          // otherwise look like "no results" for the whole TTL.
          if (items.length > 0) void cacheSet(cacheKey, items, 15 * 60_000)
          return { items, error: null }
        } catch (err) {
          return { items: [] as MediaSummary[], error: `${ext.name}: ${(err as Error).message}` }
        }
      })
      return {
        items: dedupeResults(results.flatMap((r) => r.items)),
        errors: results.map((r) => r.error).filter((e): e is string => Boolean(e)),
      }
    },
    [installed, callExtension],
  )

  const search = useCallback(
    async (query: string, options: { limit?: number } = {}) => {
      const candidates = installed.filter((ext) => ext.capabilities.includes('search'))
      if (!query.trim() || candidates.length === 0) return { items: [], errors: [] }
      const limit = options.limit ?? 24
      const results = await mapWithConcurrency(candidates, 3, async (ext) => {
        const cacheKey = `search:${ext.id}:${query.trim().toLowerCase()}:${limit}`
        const cached = await cacheGet<MediaSummary[]>(cacheKey)
        if (cached) return { items: cached, error: null as string | null }
        try {
          const data = await callExtension<unknown>(ext, 'search', [query, { limit }])
          const items = parseSearchResult(data, ext.id)
          void cacheSet(cacheKey, items, 5 * 60_000)
          return { items, error: null }
        } catch (err) {
          return { items: [] as MediaSummary[], error: `${ext.name}: ${(err as Error).message}` }
        }
      })
      return {
        items: dedupeResults(results.flatMap((r) => r.items)),
        errors: results.map((r) => r.error).filter((e): e is string => Boolean(e)),
      }
    },
    [installed, callExtension],
  )

  const findExtension = useCallback(
    (extensionId: string) => installed.find((ext) => ext.id === extensionId) ?? null,
    [installed],
  )

  const details = useCallback(
    async (media: { id: string; extensionId: string; externalId: string }) => {
      const ext = findExtension(media.extensionId)
      if (!ext) return null
      const cacheKey = `details:${media.id}:${ext.version}`
      const cached = await cacheGet<MediaDetailResult>(cacheKey)
      if (cached) return cached
      try {
        let result: MediaDetailResult | null = null
        if (ext.capabilities.includes('details')) {
          const data = await callExtension<unknown>(ext, 'details', [media.externalId])
          result = parseDetailsResult(data, ext.id)
        }
        if (!result) {
          return null
        }
        if (!result.sources && ext.capabilities.includes('sources')) {
          const raw = await callExtension<unknown>(ext, 'sources', [media.externalId])
          const sources = parseSourcesResult(raw)
          result = { ...result, sources: sources.sources, subtitles: sources.subtitles }
        }
        void cacheSet(cacheKey, result, 20 * 60_000)
        return result
      } catch (err) {
        markHealth(ext.id, { lastError: (err as Error).message })
        return null
      }
    },
    [findExtension, callExtension, markHealth],
  )

  const sources = useCallback(
    async (media: { id: string; extensionId: string; externalId: string }) => {
      const ext = findExtension(media.extensionId)
      if (!ext || !ext.capabilities.includes('sources')) return null
      try {
        const raw = await callExtension<unknown>(ext, 'sources', [media.externalId])
        return parseSourcesResult(raw)
      } catch {
        return null
      }
    },
    [findExtension, callExtension],
  )

  const install = useCallback(
    async (extensionId: string) => {
      const target = extensions.find((ext) => ext.id === extensionId)
      try {
        await api.installExtension(extensionId, target?.permissions ?? [])
        await refresh()
        toast({ title: 'Extension installed', tone: 'success' })
        return true
      } catch (err) {
        toast({
          title: 'Installation failed',
          description: (err as Error).message,
          tone: 'error',
        })
        return false
      }
    },
    [extensions, refresh, toast],
  )

  const uninstall = useCallback(
    async (extensionId: string) => {
      const entry = sandboxes.current.get(extensionId)
      entry?.sandbox.dispose()
      sandboxes.current.delete(extensionId)
      try {
        await api.uninstallExtension(extensionId)
        await refresh()
        toast({ title: 'Extension removed' })
      } catch (err) {
        toast({ title: 'Could not remove the extension', description: (err as Error).message, tone: 'error' })
      }
    },
    [refresh, toast],
  )

  const toggle = useCallback(
    async (extensionId: string, enabled: boolean) => {
      try {
        await api.toggleExtension(extensionId, enabled)
        setExtensions((current) => current.map((ext) => (ext.id === extensionId ? { ...ext, enabled } : ext)))
        if (!enabled) {
          sandboxes.current.get(extensionId)?.sandbox.dispose()
          sandboxes.current.delete(extensionId)
        }
      } catch (err) {
        toast({ title: 'Could not change the extension', description: (err as Error).message, tone: 'error' })
      }
    },
    [toast],
  )

  const addRepository = useCallback(
    async (url: string, approved = false) => {
      try {
        const result = await api.addRepository(url, { approved })
        await refresh()
        if (result.discovered > 0) {
          toast({
            title: `${result.discovered} extension${result.discovered === 1 ? '' : 's'} found`,
            description: 'Review the permissions, then install.',
            tone: 'success',
          })
        } else {
          toast({
            title: 'Repository has no usable extension',
            description: result.errors[0] ?? 'No ReelForge manifest was found.',
            tone: 'error',
          })
        }
        return result
      } catch (err) {
        toast({ title: 'Repository could not be added', description: (err as Error).message, tone: 'error' })
        return null
      }
    },
    [refresh, toast],
  )

  const removeRepository = useCallback(
    async (id: string) => {
      try {
        await api.removeRepository(id)
        await refresh()
        toast({ title: 'Repository removed' })
      } catch (err) {
        toast({ title: 'Could not remove the repository', description: (err as Error).message, tone: 'error' })
      }
    },
    [refresh, toast],
  )

  const syncRepository = useCallback(
    async (id: string) => {
      try {
        const result = await api.syncRepository(id)
        await refresh()
        toast({
          title: result.discovered > 0 ? 'Repository refreshed' : 'No extensions found',
          description: result.discovered > 0 ? `${result.discovered} extension(s) available.` : result.errors[0],
          tone: result.discovered > 0 ? 'success' : 'error',
        })
      } catch (err) {
        toast({ title: 'Refresh failed', description: (err as Error).message, tone: 'error' })
      }
    },
    [refresh, toast],
  )

  const report = useCallback(
    async (extensionId: string, reason: string, details: string) => {
      try {
        await api.reportExtension(extensionId, reason, details)
        toast({ title: 'Report sent', description: 'A moderator will review this extension.', tone: 'success' })
      } catch (err) {
        toast({ title: 'Report failed', description: (err as Error).message, tone: 'error' })
      }
    },
    [toast],
  )

  const value = useMemo<ExtensionsContextValue>(
    () => ({
      extensions,
      repositories,
      loading,
      error,
      installed,
      health,
      refresh,
      install,
      uninstall,
      toggle,
      addRepository,
      removeRepository,
      syncRepository,
      report,
      browse,
      search,
      details,
      sources,
      disposeAll,
    }),
    [
      extensions,
      repositories,
      loading,
      error,
      installed,
      health,
      refresh,
      install,
      uninstall,
      toggle,
      addRepository,
      removeRepository,
      syncRepository,
      report,
      browse,
      search,
      details,
      sources,
      disposeAll,
    ],
  )

  return <ExtensionsContext.Provider value={value}>{children}</ExtensionsContext.Provider>
}

export function useExtensions(): ExtensionsContextValue {
  const ctx = useContext(ExtensionsContext)
  if (!ctx) throw new Error('useExtensions must be used inside ExtensionsProvider')
  return ctx
}

export type { ExtensionRecord }
