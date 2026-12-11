import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { useBrowse } from '@/hooks/useCatalog'
import { usePageMeta } from '@/lib/seo'
import { formatRelative, percent } from '@/lib/format'
import { Button, Card, EmptyState, ProgressBar, Badge } from '@/components/ui'
import { Icon } from '@/components/Icon'
import { MediaRow, Poster } from '@/components/Media'

const QUICK_CATEGORIES = [
  { id: 'movies', label: 'Feature films', icon: 'film' as const },
  { id: 'animation', label: 'Animation', icon: 'sparkle' as const },
  { id: 'documentaries', label: 'Documentaries', icon: 'book' as const },
  { id: 'shorts', label: 'Short films', icon: 'list' as const },
  { id: 'public-domain', label: 'Public domain', icon: 'shield' as const },
]

export default function HomePage() {
  const { user, library, settings } = useApp()
  const { installed, loading: extensionsLoading } = useExtensions()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const movies = useBrowse('movies', { sort: 'popular' })
  const animation = useBrowse('animation', { sort: 'popular' })
  const shorts = useBrowse('shorts', { sort: 'newest' })

  usePageMeta({
    title: user ? `Welcome back, ${user.displayName ?? user.username}` : undefined,
    description:
      'Discover public-domain films, animation and shorts from your installed sources, and play them in one unified player.',
    path: '/',
  })

  const continueWatching = useMemo(
    () => library.progress.filter((entry) => entry.media && !entry.completed).slice(0, 6),
    [library.progress],
  )
  const watchlist = useMemo(() => library.watchlist.slice(0, 12), [library.watchlist])
  const hasSources = installed.length > 0

  return (
    <div className="space-y-10">
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.7]"
          style={{
            backgroundImage:
              'radial-gradient(120% 120% at 0% 0%, rgb(var(--c-accent) / 0.10) 0%, transparent 55%), radial-gradient(80% 80% at 100% 0%, rgb(var(--c-accent) / 0.06) 0%, transparent 60%)',
          }}
        />
        <div className="relative px-6 py-10 sm:px-10 sm:py-14">
          <p className="label mb-3">{user ? 'Your workspace' : 'Open media client'}</p>
          <h1 className="max-w-2xl text-balance text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg sm:text-[42px]">
            {user ? `Welcome back, ${user.displayName ?? user.username}.` : 'Your media. Your sources. One experience.'}
          </h1>
          <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-muted">
            {user
              ? 'Pick up where you stopped, add something to your watchlist, or browse new public-domain films from your installed sources.'
              : 'ReelForge connects to extension repositories you choose. Browse authorised and public-domain catalogues, then play in one consistent player.'}
          </p>

          <form
            className="mt-6 flex max-w-xl gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`)
            }}
            role="search"
          >
            <div className="relative flex-1">
              <Icon name="search" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search films, animation, documentaries…"
                aria-label="Search media"
                className="h-11 w-full rounded-xl border border-line bg-bg pl-10 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent/50 focus:ring-2 focus:ring-accent/15"
              />
            </div>
            <Button type="submit" size="lg" icon="search" className="shrink-0">
              Search
            </Button>
          </form>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {hasSources ? (
              installed.slice(0, 4).map((ext) => (
                <Badge key={ext.id} tone={ext.tier === 'official' ? 'accent' : 'neutral'}>
                  <Icon name="puzzle" size={11} />
                  {ext.name}
                </Badge>
              ))
            ) : (
              <Badge tone="gold">
                <Icon name="alert" size={11} />
                No sources installed
              </Badge>
            )}
            {!user && (
              <Link to="/login?mode=register" className="text-[12.5px] font-medium text-accent hover:underline">
                Create a free account to sync your library
              </Link>
            )}
          </div>
        </div>
      </section>

      {continueWatching.length > 0 && (
        <section className="space-y-3.5">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-fg">Continue watching</h2>
              <p className="mt-0.5 text-[12.5px] text-muted">Resume from your last saved position.</p>
            </div>
            <Link to="/library" className="text-[12.5px] font-medium text-muted hover:text-accent">
              Open library
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {continueWatching.map((entry) => (
              <Card key={`${entry.mediaId}:${entry.episodeId}`} className="group flex gap-3.5 p-2.5 transition-colors hover:border-accent/30">
                <Link to={`/media/${encodeURIComponent(entry.mediaId)}`} className="w-[74px] shrink-0">
                  {entry.media && <Poster media={entry.media} className="aspect-[2/3]" />}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <Link
                    to={`/media/${encodeURIComponent(entry.mediaId)}`}
                    className="clamp-2 text-[13.5px] font-medium leading-snug text-fg hover:text-accent"
                  >
                    {entry.media?.title ?? entry.mediaId}
                  </Link>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    {percent(entry.positionSeconds, entry.durationSeconds)}% · {formatRelative(entry.updatedAt)}
                  </p>
                  <div className="mt-2">
                    <ProgressBar value={percent(entry.positionSeconds, entry.durationSeconds)} />
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <Button
                      size="sm"
                      icon="play"
                      onClick={() =>
                        navigate(
                          `/watch/${encodeURIComponent(entry.mediaId)}${entry.episodeId ? `?episode=${encodeURIComponent(entry.episodeId)}` : ''}`,
                        )
                      }
                    >
                      Resume
                    </Button>
                    <Button size="sm" variant="quiet" onClick={() => navigate(`/media/${encodeURIComponent(entry.mediaId)}`)}>
                      Details
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      <MediaRow
        title="Popular public-domain films"
        subtitle="Ranked by downloads within the Internet Archive public-domain collections."
        items={movies.items}
        loading={movies.loading || extensionsLoading}
        action={{ label: 'Browse all', to: '/discover?category=movies' }}
        empty={
          <EmptyState
            icon="puzzle"
            title={installed.length ? 'No results from your sources' : 'Install a source to start browsing'}
            description={
              installed.length
                ? 'The extension returned no items for this category.'
                : 'Add the official Internet Archive extension to browse public-domain films, animation and shorts.'
            }
            action={
              installed.length ? (
                <Button onClick={movies.reload} variant="secondary" icon="refresh">
                  Try again
                </Button>
              ) : (
                <Button onClick={() => navigate('/extensions')} icon="puzzle">
                  Open extensions
                </Button>
              )
            }
          />
        }
      />

      {watchlist.length > 0 && (
        <MediaRow
          title="Your watchlist"
          subtitle={`${library.watchlist.length} saved ${library.watchlist.length === 1 ? 'title' : 'titles'}.`}
          items={watchlist.map((entry) => entry.media)}
          action={{ label: 'Manage', to: '/library' }}
        />
      )}

      <MediaRow
        title="Animation and cartoons"
        subtitle="Classic animation collections from the Internet Archive."
        items={animation.items}
        loading={animation.loading || extensionsLoading}
        action={{ label: 'Browse animation', to: '/discover?category=animation' }}
      />

      <MediaRow
        title="Short films and ephemeral cinema"
        subtitle="Prelinger-style shorts and early cinema, recently added."
        items={shorts.items}
        loading={shorts.loading || extensionsLoading}
        action={{ label: 'Browse shorts', to: '/discover?category=shorts' }}
      />

      <section className="space-y-3.5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-fg">Quick access</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {QUICK_CATEGORIES.map((category) => (
            <Link
              key={category.id}
              to={`/discover?category=${category.id}`}
              className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 transition-all hover:-translate-y-0.5 hover:border-accent/30 hover:shadow-soft"
            >
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-raised text-muted group-hover:bg-accent/10 group-hover:text-accent">
                <Icon name={category.icon} size={16} />
              </span>
              <span className="text-[13px] font-medium text-fg">{category.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">Installed extensions</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                Extensions run in an isolated sandbox. Each one can only reach the hosts it declares in its manifest.
              </p>
            </div>
            <Link to="/extensions" className="shrink-0 text-[12.5px] font-medium text-accent hover:underline">
              Manage
            </Link>
          </div>
          <div className="mt-4 space-y-2">
            {installed.length === 0 && (
              <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-[12.5px] text-muted">
                No extensions installed yet.
              </p>
            )}
            {installed.map((ext) => (
              <div key={ext.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-raised text-muted">
                  <Icon name="puzzle" size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-fg">{ext.name}</p>
                  <p className="text-[11.5px] text-muted">
                    v{ext.version} · {ext.capabilities.length} capabilities
                  </p>
                </div>
                <Badge tone={ext.updateAvailable ? 'gold' : ext.tier === 'official' ? 'accent' : 'neutral'}>
                  {ext.updateAvailable ? 'Update' : ext.tier}
                </Badge>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">Preferences</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Theme, playback defaults and privacy controls are applied instantly and synced to your account.
            </p>
            <dl className="mt-4 space-y-2 text-[12.5px]">
              <div className="flex justify-between">
                <dt className="text-muted">Theme</dt>
                <dd className="font-medium capitalize text-fg">{settings.theme}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Accent</dt>
                <dd className="font-medium capitalize text-fg">{settings.accent}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Autoplay next</dt>
                <dd className="font-medium text-fg">{settings.autoplayNext ? 'On' : 'Off'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Save history</dt>
                <dd className="font-medium text-fg">{settings.keepHistory ? 'On' : 'Off'}</dd>
              </div>
            </dl>
          </div>
          <Link to="/settings" className="mt-5">
            <Button variant="secondary" className="w-full" icon="sliders">
              Open settings
            </Button>
          </Link>
        </Card>
      </section>

      {!user && (
        <Card className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[16px] font-semibold text-fg">Keep your library in sync</h2>
            <p className="mt-1 max-w-lg text-[13px] leading-relaxed text-muted">
              A free account stores your watchlist, collections and playback position across devices. You can export or
              delete your data at any time.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => navigate('/login')}>
              Sign in
            </Button>
            <Button onClick={() => navigate('/login?mode=register')}>Create account</Button>
          </div>
        </Card>
      )}
    </div>
  )
}
