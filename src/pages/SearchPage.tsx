import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { useDebounced } from '@/hooks/useCatalog'
import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { dedupeResults } from '@/extensions/normalize'
import type { MediaSummary } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import { MediaGridSkeleton, MediaRow } from '@/components/Media'
import { Badge, Button, EmptyState, Select, Skeleton } from '@/components/ui'
import { Icon } from '@/components/Icon'

interface SearchPayload {
  cached: MediaSummary[]
  library: MediaSummary[]
  watchlist: MediaSummary[]
  history: (MediaSummary & { watchedAt: string })[]
  recentSearches?: string[]
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const initial = params.get('q') ?? ''
  const [input, setInput] = useState(initial)
  const [type, setType] = useState('all')
  const [source, setSource] = useState('all')
  const debounced = useDebounced(input, 340)
  const { search, installed, loading: extensionsLoading } = useExtensions()
  const { user, toast } = useApp()

  const [remote, setRemote] = useState<MediaSummary[]>([])
  const [local, setLocal] = useState<SearchPayload>({ cached: [], library: [], watchlist: [], history: [] })
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [recent, setRecent] = useState<string[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const recorded = useRef<string>('')

  usePageMeta({
    title: input ? `Search: ${input}` : 'Search',
    description: 'Search across your installed sources, cached metadata, your library and watchlist.',
    path: '/search',
    noindex: Boolean(input),
  })

  useEffect(() => {
    const query = debounced.trim()
    if (query.length < 2) {
      setRemote([])
      setLocal({ cached: [], library: [], watchlist: [], history: [] })
      setLoading(false)
      setErrors([])
      return
    }
    let cancelled = false
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setParams({ q: query }, { replace: true })

    const remotePromise = search(query, { limit: 30 })
    const localPromise = api.search(query, controller.signal).catch(() => null)

    void Promise.all([remotePromise, localPromise])
      .then(([remoteResult, localResult]) => {
        if (cancelled) return
        setRemote(remoteResult.items)
        setErrors(remoteResult.errors)
        if (localResult) {
          setLocal({
            cached: localResult.cached,
            library: localResult.library,
            watchlist: localResult.watchlist,
            history: localResult.history,
            recentSearches: localResult.recentSearches,
          })
          if (localResult.recentSearches?.length) setRecent(localResult.recentSearches)
        }
        if (user && recorded.current !== query && remoteResult.items.length > 0) {
          recorded.current = query
          void api.recordSearch(query, remoteResult.items.length).then(() => {
            api.search(query).then((r) => r.recentSearches && setRecent(r.recentSearches)).catch(() => undefined)
          })
        }
      })
      .finally(() => !cancelled && setLoading(false))

    return () => {
      cancelled = true
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, search, user])

  const allResults = useMemo(() => dedupeResults([...remote, ...local.cached]), [remote, local.cached])

  const sources = useMemo(() => {
    const map = new Map<string, string>()
    allResults.forEach((item) => map.set(item.extensionId, item.extensionId))
    installed.forEach((ext) => map.set(ext.id, ext.name))
    return [...map.entries()].map(([id, name]) => ({ id, name }))
  }, [allResults, installed])

  const filtered = useMemo(
    () =>
      allResults.filter((item) => {
        if (type !== 'all' && item.type !== type) return false
        if (source !== 'all' && item.extensionId !== source) return false
        return true
      }),
    [allResults, type, source],
  )

  const hasSources = installed.length > 0
  const showEmpty = !loading && input.trim().length >= 2 && filtered.length === 0 && local.library.length === 0

  // A pasted link is never fetched or installed from here. Repository links go to
  // the review dialog, which loads nothing until the user approves it.
  const pastedLink = /^https?:\/\//i.test(input.trim()) ? input.trim() : ''
  const pastedRepository =
    pastedLink !== '' &&
    (/\.json(\?|#|$)/i.test(pastedLink) || /^https?:\/\/(raw\.githubusercontent\.com|github\.com)\//i.test(pastedLink))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Search"
        title="Find something to watch"
        description="Searches run in parallel across your installed extensions, then merge with cached metadata and your library."
      />

      <div className="space-y-3">
        <div className="relative">
          <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
          <input
            autoFocus
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search titles, genres, years…"
            aria-label="Search media"
            className="h-13 w-full rounded-2xl border border-line bg-surface py-3.5 pl-11 pr-11 text-[15px] text-fg outline-none transition-colors focus:border-accent/50 focus:ring-2 focus:ring-accent/15"
          />
          {input && (
            <button
              onClick={() => setInput('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-faint hover:text-fg"
            >
              <Icon name="x" size={16} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={type} onChange={(event) => setType(event.target.value)} className="h-9 w-auto text-[12.5px]">
            <option value="all">All types</option>
            <option value="movie">Movies</option>
            <option value="anime">Animation</option>
            <option value="documentary">Documentaries</option>
            <option value="short">Shorts</option>
            <option value="series">Series</option>
          </Select>
          <Select value={source} onChange={(event) => setSource(event.target.value)} className="h-9 w-auto text-[12.5px]">
            <option value="all">All sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          {installed.map((ext) => (
            <Badge key={ext.id} tone="neutral">
              <Icon name="puzzle" size={11} />
              {ext.name}
            </Badge>
          ))}
          {local.watchlist.length > 0 && <Badge tone="accent">{local.watchlist.length} in watchlist</Badge>}
        </div>

        {recent.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-medium text-faint">Recent:</span>
            {recent.slice(0, 8).map((term) => (
              <button
                key={term}
                onClick={() => setInput(term)}
                className="rounded-full border border-line px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:border-accent/30 hover:text-fg"
              >
                {term}
              </button>
            ))}
            {user && (
              <button
                onClick={async () => {
                  toast({ title: 'Search history is cleared from the settings page' })
                }}
                className="text-[11.5px] text-faint underline-offset-2 hover:underline"
              >
                Manage
              </button>
            )}
          </div>
        )}
      </div>

      {pastedLink &&
        (pastedRepository ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/25 bg-accent/5 px-4 py-3">
            <div>
              <p className="text-[13px] font-medium text-fg">Repository link detected</p>
              <p className="text-[11.5px] text-muted">
                Nothing is downloaded or installed until you review the schema and permissions.
              </p>
            </div>
            <Link to={`/extensions?repo=${encodeURIComponent(pastedLink)}`}>
              <Button size="sm" variant="secondary" icon="puzzle">
                Review repository
              </Button>
            </Link>
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] text-muted">
            This looks like a link, not a title. Direct media links and playlists are resolved by an
            installed source extension before they reach the player, so they do not run here.
          </div>
        ))}

      {errors.length > 0 && (
        <div className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-[12.5px] text-danger">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}

      {input.trim().length < 2 ? (
        <div className="space-y-6">
          <EmptyState
            icon="search"
            title={hasSources ? 'Start typing to search' : 'Install a source first'}
            description={
              hasSources
                ? 'Results from your installed extensions, library and watchlist appear here as you type.'
                : 'ReelForge needs at least one extension to reach a media catalogue. The official Internet Archive extension is free and ready.'
            }
            action={
              !hasSources && (
                <Link to="/extensions">
                  <Button icon="puzzle">Open extensions</Button>
                </Link>
              )
            }
          />
          {local.recentSearches && local.recentSearches.length > 0 && (
            <div>
              <p className="label mb-2">Recent searches</p>
              <div className="flex flex-wrap gap-1.5">
                {local.recentSearches.map((term) => (
                  <button
                    key={term}
                    onClick={() => setInput(term)}
                    className="rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] text-muted hover:border-accent/30 hover:text-fg"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : loading || extensionsLoading ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-[12.5px] text-muted">
            <Skeleton className="h-3 w-24" />
          </div>
          <MediaGridSkeleton count={12} />
        </div>
      ) : showEmpty ? (
        <EmptyState
          icon="search"
          title={`No results for “${input.trim()}”`}
          description={
            hasSources
              ? 'Try a shorter query or a different spelling. Some catalogues only index titles.'
              : 'No extension is installed, so no catalogue can be queried.'
          }
        />
      ) : (
        <div className="space-y-9">
          <MediaRow
            title={`Results (${filtered.length})`}
            subtitle="Merged from your installed sources. Duplicate titles are hidden."
            items={filtered}
          />
          {local.library.length > 0 && (
            <MediaRow title="In your library" items={local.library} subtitle="Cached metadata you already saved." />
          )}
          {local.history.length > 0 && (
            <MediaRow title="From your history" items={local.history} />
          )}
          {filtered.length > 0 && filtered.length < 6 && (
            <div className="text-[12px] text-faint">
              Tip: press <kbd className="rounded border border-line px-1">⌘K</kbd> anywhere to open the command palette.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
