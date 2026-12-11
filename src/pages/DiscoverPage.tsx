import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { usePageMeta } from '@/lib/seo'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { filterMedia, sortMedia, type SortOption } from '@/lib/media'
import type { MediaSummary, MediaType } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import { MediaGrid, MediaGridSkeleton } from '@/components/Media'
import { Badge, Button, EmptyState, Select } from '@/components/ui'
import { Icon } from '@/components/Icon'

const CATEGORIES = [
  { id: 'movies', label: 'Movies', description: 'Feature-length public-domain cinema.' },
  { id: 'animation', label: 'Animation', description: 'Classic cartoons and animation collections.' },
  { id: 'documentaries', label: 'Documentaries', description: 'Ephemeral and documentary films.' },
  { id: 'shorts', label: 'Short films', description: 'Early cinema and short-form work.' },
  { id: 'public-domain', label: 'Public domain', description: 'Everything across the open collections.' },
]

const TYPES: { id: string; label: string }[] = [
  { id: 'all', label: 'All types' },
  { id: 'movie', label: 'Movies' },
  { id: 'anime', label: 'Animation' },
  { id: 'documentary', label: 'Documentaries' },
  { id: 'short', label: 'Shorts' },
  { id: 'series', label: 'Series' },
]

export default function DiscoverPage() {
  const [params, setParams] = useSearchParams()
  const category = params.get('category') ?? 'movies'
  const { browse, installed, loading: extensionsLoading } = useExtensions()

  const [items, setItems] = useState<MediaSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<'popular' | 'newest'>('popular')
  const [type, setType] = useState('all')
  const [yearFrom, setYearFrom] = useState('')
  const [yearTo, setYearTo] = useState('')
  const [genre, setGenre] = useState('all')

  const activeCategory = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0]
  const installedKey = installed.map((e) => `${e.id}@${e.version}`).join(',')

  usePageMeta({
    title: `${activeCategory.label} · Discover`,
    description: `Browse ${activeCategory.label.toLowerCase()} from your installed ReelForge sources.`,
    path: `/discover?category=${category}`,
  })

  useEffect(() => {
    let alive = true
    setLoading(true)
    setPage(1)
    void browse(category, { page: 1, sort, limit: 24 })
      .then((result) => {
        if (!alive) return
        setItems(result.items)
        setErrors(result.errors)
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [category, sort, browse, installedKey])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const next = page + 1
      const result = await browse(category, { page: next, sort, limit: 24 })
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id))
        return [...current, ...result.items.filter((item) => !seen.has(item.id))]
      })
      setPage(next)
    } finally {
      setLoadingMore(false)
    }
  }

  const genres = useMemo(() => {
    const set = new Set<string>()
    items.forEach((item) => item.genres.forEach((g) => set.add(g)))
    return [...set].slice(0, 14)
  }, [items])

  const visible = useMemo(() => {
    const filtered = filterMedia(items, {
      type: type as MediaType | 'all',
      genre: genre === 'all' ? undefined : genre,
      yearFrom: yearFrom ? Number(yearFrom) : undefined,
      yearTo: yearTo ? Number(yearTo) : undefined,
    })
    return sortMedia(filtered, sort as SortOption)
  }, [items, type, genre, yearFrom, yearTo, sort])

  const hasBrowse = installed.some((ext) => ext.capabilities.includes('browse'))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Discover"
        title={activeCategory.label}
        description={activeCategory.description}
        actions={
          <Badge tone={hasBrowse ? 'accent' : 'gold'}>
            <Icon name="puzzle" size={11} />
            {installed.length} source{installed.length === 1 ? '' : 's'}
          </Badge>
        }
      />

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        {CATEGORIES.map((c) => (
          <Link
            key={c.id}
            to={`/discover?category=${c.id}`}
            className={
              c.id === category
                ? 'shrink-0 rounded-full bg-accent px-3.5 py-1.5 text-[12.5px] font-medium text-accent-ink'
                : 'shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-accent/30 hover:text-fg'
            }
          >
            {c.label}
          </Link>
        ))}
      </div>

      <div className="grid gap-3 rounded-xl border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-faint">Sort</span>
          <Select value={sort} onChange={(event) => setSort(event.target.value as 'popular' | 'newest')}>
            <option value="popular">Most downloaded</option>
            <option value="newest">Newest first</option>
          </Select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-faint">Type</span>
          <Select value={type} onChange={(event) => setType(event.target.value)}>
            {TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-faint">Genre</span>
          <Select value={genre} onChange={(event) => setGenre(event.target.value)}>
            <option value="all">All genres</option>
            {genres.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-faint">From year</span>
          <input
            inputMode="numeric"
            value={yearFrom}
            onChange={(event) => setYearFrom(event.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="1900"
            className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-accent/50 focus:ring-2 focus:ring-accent/15"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-faint">To year</span>
          <input
            inputMode="numeric"
            value={yearTo}
            onChange={(event) => setYearTo(event.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="1999"
            className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-accent/50 focus:ring-2 focus:ring-accent/15"
          />
        </label>
      </div>

      {errors.length > 0 && (
        <div className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-[12.5px] text-danger">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}

      {loading || extensionsLoading ? (
        <MediaGridSkeleton count={12} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={hasBrowse ? 'compass' : 'puzzle'}
          title={hasBrowse ? 'Nothing matches these filters' : 'Add a source to browse'}
          description={
            hasBrowse
              ? 'Try a different category, or clear the type and year filters.'
              : 'Install an extension repository from the Extensions page. The official Internet Archive extension is ready to install.'
          }
          action={
            hasBrowse ? (
              <Button
                variant="secondary"
                icon="refresh"
                onClick={() => {
                  setType('all')
                  setGenre('all')
                  setYearFrom('')
                  setYearTo('')
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Link to="/extensions">
                <Button icon="puzzle">Open extensions</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="flex items-center justify-between text-[12.5px] text-muted">
            <p>
              {visible.length} item{visible.length === 1 ? '' : 's'} shown
              {items.length !== visible.length ? ` of ${items.length}` : ''}
            </p>
            <button
              className="font-medium text-accent hover:underline"
              onClick={() => setParams({ category }, { replace: true })}
            >
              Reset view
            </button>
          </div>
          <MediaGrid items={visible} />
          <div className="flex justify-center pt-2">
            <Button variant="secondary" onClick={loadMore} loading={loadingMore} icon="chevronDown">
              Load more
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
