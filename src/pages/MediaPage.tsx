import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions, type MediaDetailResult } from '@/contexts/ExtensionsContext'
import { api } from '@/lib/api'
import { formatRuntime, percent, safeHostname } from '@/lib/format'
import { parseMediaId } from '@/lib/media'
import { movieJsonLd, usePageMeta } from '@/lib/seo'
import { validateManifest } from '@/lib/manifest'
import type { MediaSummary } from '@/lib/types'
import { Poster } from '@/components/Media'
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Input,
  Skeleton,
  Textarea,
  Tooltip,
  useToast,
} from '@/components/ui'
import { Icon } from '@/components/Icon'

export default function MediaPage() {
  const params = useParams()
  const rawId = decodeURIComponent(params.id ?? '')
  const { extensionId, externalId } = parseMediaId(rawId)
  const navigate = useNavigate()
  const { push: toast } = useToast()
  const {
    extensions,
    installed,
    details,
    loading: extensionsLoading,
    health,
    report,
  } = useExtensions()
  const {

    isWatchlisted,
    isFavourite,
    toggleWatchlist,
    toggleFavourite,
    progressFor,
    noteFor,
    saveNote,
    library,
    createCollection,
  } = useApp()

  const [detail, setDetail] = useState<MediaDetailResult | null>(null)
  const [fallback, setFallback] = useState<MediaSummary | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'missing-cell'>('loading')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [collectionOpen, setCollectionOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState('broken')
  const [reportDetails, setReportDetails] = useState('')
  const [newCollection, setNewCollection] = useState('')
  const [busy, setBusy] = useState(false)

  const extension = extensions.find((ext) => ext.id === extensionId)
  const isInstalled = installed.some((ext) => ext.id === extensionId)
  const installedKey = installed.map((ext) => `${ext.id}@${ext.version}`).join(',')
  const progress = progressFor(rawId)

  useEffect(() => {
    let alive = true
    if (!extensionId || !externalId) {
      setState('error')
      setError('This media link is not valid.')
      return
    }
    if (extensionsLoading) return
    setState('loading')
    if (!isInstalled) {
      // Show whatever metadata is cached, then explain the missing source.
      fetch(`/api/media?id=${encodeURIComponent(rawId)}`, { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: { data?: { media?: MediaSummary } } | null) => {
          if (!alive) return
          if (payload?.data?.media) setFallback(payload.data.media)
          setState('missing-cell')
        })
        .catch(() => alive && setState('missing-cell'))
      return
    }
    void details({ id: rawId, extensionId, externalId })
      .then((result) => {
        if (!alive) return
        if (result) {
          setDetail(result)
          setState('ready')
        } else {
          setError(
            health[extensionId]?.lastError ??
              'The extension could not load this item. The source may be temporarily unavailable.',
          )
          setState('error')
        }
      })
      .catch((err: Error) => {
        if (!alive) return
        setError(err.message)
        setState('error')
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawId, extensionId, externalId, isInstalled, installedKey, extensionsLoading])

  const display: (MediaSummary & Partial<MediaDetailResult>) | null = detail ?? fallback
  const manifestCheck = extension ? validateManifest(extension.manifest) : null

  usePageMeta({
    title: display?.title ?? 'Media',
    description: display?.description?.slice(0, 200) ?? 'Media details on ReelForge.',
    path: `/media/${encodeURIComponent(rawId)}`,
    image: display?.posterUrl,
    type: 'video.movie',
    noindex: state !== 'ready',
    jsonLd: display
      ? movieJsonLd({
          title: display.title,
          year: display.year,
          description: display.description,
          poster: display.posterUrl,
          url: `${window.location.origin}/media/${encodeURIComponent(rawId)}`,
          provider: extension?.name,
        })
      : undefined,
  })

  useEffect(() => {
    if (rawId) setNote(noteFor(rawId))
  }, [rawId, noteFor])

  const sources = useMemo(() => detail?.sources ?? [], [detail])
  const watchlisted = isWatchlisted(rawId)
  const favourite = isFavourite(rawId)

  if (state === 'loading') {
    return (
      <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
        <Skeleton className="aspect-[2/3] w-full rounded-2xl" />
        <div className="space-y-4 pt-2">
          <Skeleton className="h-8 w-3/5" />
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="h-24 w-full" />
          <div className="flex gap-2">
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-32" />
          </div>
        </div>
      </div>
    )
  }

  if (state === 'missing-cell') {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <EmptyState
          icon="puzzle"
          title={display ? `“${display.title}” comes from ${extension?.name ?? extensionId}` : 'That source is not installed'}
          description="Install or enable the extension that provides this item to load its metadata and playback sources."
          action={
            <div className="flex gap-2">
              <Button onClick={() => navigate('/extensions')} icon="puzzle">
                Open extensions
              </Button>
              <Button variant="secondary" onClick={() => navigate('/discover')}>
                Browse discover
              </Button>
            </div>
          }
        />
        {display && (
          <Card className="flex gap-4 p-4">
            <div className="w-24 shrink-0">
              <Poster media={display} className="aspect-[2/3]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-fg">{display.title}</h2>
              <p className="mt-1 text-[12.5px] text-muted">Cached metadata only. Playback needs the source extension.</p>
            </div>
          </Card>
        )}
      </div>
    )
  }

  if (state === 'error' || !display) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <EmptyState
          icon="alert"
          title="This item could not be loaded"
          description={error || 'The extension did not return details for this item.'}
          action={
            <div className="flex gap-2">
              <Button onClick={() => window.location.reload()} icon="refresh">
                Retry
              </Button>
              <Button variant="secondary" onClick={() => navigate('/discover')}>
                Back to discover
              </Button>
            </div>
          }
        />
        {extension && (
          <p className="text-center text-[12px] text-faint">
            Source: {extension.name} v{extension.version}
            {health[extensionId]?.lastError ? ` · ${health[extensionId]?.lastError}` : ''}
          </p>
        )}
      </div>
    )
  }

  const resume = progress && !progress.completed && progress.positionSeconds > 20

  return (
    <div className="space-y-8">
      <nav className="flex items-center gap-1.5 text-[12px] text-faint">
        <Link to="/" className="hover:text-fg">
          Home
        </Link>
        <Icon name="chevronRight" size={12} />
        <Link to="/discover" className="hover:text-fg">
          Discover
        </Link>
        <Icon name="chevronRight" size={12} />
        <span className="truncate text-muted">{display.title}</span>
      </nav>

      <div className="grid gap-7 md:grid-cols-[210px_1fr] lg:grid-cols-[250px_1fr] lg:gap-10">
        <div className="space-y-3">
          <Poster media={display} className="aspect-[2/3] w-full shadow-lift" eager />
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              variant={watchlisted ? 'secondary' : 'primary'}
              icon={watchlisted ? 'check' : 'bookmark'}
              onClick={() => void toggleWatchlist(display)}
            >
              {watchlisted ? 'Saved' : 'Watchlist'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon="star"
              onClick={() => void toggleFavourite(display)}
              aria-pressed={favourite}
            >
              {favourite ? 'Favourited' : 'Favourite'}
            </Button>
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {extension && (
                <Badge tone={extension.tier === 'official' ? 'accent' : 'neutral'}>
                  <Icon name="puzzle" size={11} />
                  {extension.name}
                </Badge>
              )}
              {display.license && <Badge tone="ok">{display.license}</Badge>}
              <Badge tone="neutral" className="capitalize">
                {display.type}
              </Badge>
            </div>
            <h1 className="text-balance text-[28px] font-semibold leading-[1.1] tracking-[-0.025em] text-fg sm:text-[34px]">
              {display.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              {display.year && <span>{display.year}</span>}
              {display.runtimeSeconds ? <span>{formatRuntime(display.runtimeSeconds)}</span> : null}
              {display.genres.slice(0, 4).map((genre) => (
                <Link
                  key={genre}
                  to={`/search?q=${encodeURIComponent(genre)}`}
                  className="rounded-full border border-line px-2 py-0.5 text-[11.5px] hover:border-accent/30 hover:text-fg"
                >
                  {genre}
                </Link>
              ))}
            </div>
          </div>

          {resume && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/25 bg-accent/5 px-3.5 py-2.5">
              <Icon name="clock" size={16} className="text-accent" />
              <p className="text-[12.5px] text-fg">
                You stopped at {percent(progress.positionSeconds, progress.durationSeconds)}% — resume where you left off.
              </p>
              <Button
                size="sm"
                className="ml-auto"
                onClick={() => navigate(`/watch/${encodeURIComponent(rawId)}`)}
                icon="play"
              >
                Resume
              </Button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {sources.length > 0 ? (
              <Button size="lg" icon="play" onClick={() => navigate(`/watch/${encodeURIComponent(rawId)}`)}>
                Play {sources[0].quality ? `· ${sources[0].quality}` : ''}
              </Button>
            ) : (
              <Button size="lg" icon="play" disabled>
                No playback source
              </Button>
            )}
            <Button size="lg" variant="secondary" icon="edit" onClick={() => setNoteOpen(true)}>
              {note ? 'Edit note' : 'Add note'}
            </Button>
            <Button size="lg" variant="secondary" icon="plus" onClick={() => setCollectionOpen(true)}>
              Collection
            </Button>
            {display.providerUrl && (
              <a href={display.providerUrl} target="_blank" rel="noreferrer noopener">
                <Button size="lg" variant="ghost" icon="external">
                  {safeHostname(display.providerUrl)}
                </Button>
              </a>
            )}
          </div>

          {display.description && (
            <p className="max-w-3xl whitespace-pre-line text-[14px] leading-relaxed text-muted">{display.description}</p>
          )}

          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-fg">Playback sources</h2>
              {sources.length > 0 && <span className="text-[11.5px] text-faint">{sources.length} available</span>}
            </div>
            {sources.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-4 py-5 text-[12.5px] text-muted">
                The extension did not return a playable source for this item. This can happen when the provider
                removes a file or when the item only offers formats this browser cannot play.
              </p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {sources.map((source) => (
                  <li key={source.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-raised text-muted">
                      <Icon name="film" size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-fg">
                        {source.label}
                        {source.quality ? ` · ${source.quality}` : ''}
                      </p>
                      <p className="text-[11.5px] text-muted">
                        {source.provider} · {source.format.toUpperCase()}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(`/watch/${encodeURIComponent(rawId)}?source=${encodeURIComponent(source.id)}`)}
                    >
                      Play
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {display.cast && display.cast.length > 0 && (
            <section>
              <h2 className="mb-2 text-[14px] font-semibold text-fg">Credits</h2>
              <div className="flex flex-wrap gap-2">
                {display.cast.slice(0, 12).map((person) => (
                  <span key={person.name} className="rounded-lg border border-line px-2.5 py-1 text-[12px] text-muted">
                    {person.name}
                    {person.role && <span className="text-faint"> · {person.role}</span>}
                  </span>
                ))}
              </div>
            </section>
          )}

          <section className="flex flex-wrap items-center gap-3 border-t border-line pt-4 text-[11.5px] text-faint">
            <span>
              Metadata from {extension?.name ?? extensionId} v{extension?.version ?? '—'} · sandboxed extension
            </span>
            <Tooltip label="Report a broken or malicious extension">
              <button onClick={() => setReportOpen(true)} className="inline-flex items-center gap-1 hover:text-danger">
                <Icon name="alert" size={12} />
                Report source
              </button>
            </Tooltip>
            {manifestCheck && !manifestCheck.ok && <span className="text-danger">Manifest warning: {manifestCheck.errors[0]}</span>}
          </section>
        </div>
      </div>

      <Dialog
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="Personal note"
        description="Notes are private to your account and never shared with extensions."
        footer={
          <>
            <Button variant="secondary" onClick={() => setNoteOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true)
                await saveNote(display, note.trim())
                setBusy(false)
                setNoteOpen(false)
              }}
            >
              Save note
            </Button>
          </>
        }
      >
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} placeholder="Why did you save this?" />
      </Dialog>

      <Dialog
        open={collectionOpen}
        onClose={() => setCollectionOpen(false)}
        title="Add to a collection"
        description="Collections are private and sync with your account."
      >
        <div className="space-y-3">
          {library.collections.length === 0 && (
            <p className="text-[12.5px] text-muted">You have no collections yet. Create one below.</p>
          )}
          {library.collections.map((collection) => (
            <button
              key={collection.id}
              onClick={async () => {
                await api.addToCollection(collection.id, display)
                toast({ title: `Added to ${collection.name}`, tone: 'success' })
                setCollectionOpen(false)
              }}
              className="flex w-full items-center justify-between rounded-lg border border-line px-3 py-2.5 text-left text-[13px] text-fg transition-colors hover:border-accent/40"
            >
              <span className="flex items-center gap-2">
                <Icon name="library" size={15} className="text-muted" />
                {collection.name}
              </span>
              <span className="text-[11.5px] text-faint">{collection.itemCount}</span>
            </button>
          ))}
          <div className="flex gap-2 border-t border-line pt-3">
            <Input
              value={newCollection}
              onChange={(event) => setNewCollection(event.target.value)}
              placeholder="New collection name"
              maxLength={60}
            />
            <Button
              variant="secondary"
              disabled={newCollection.trim().length < 1}
              onClick={async () => {
                const created = await createCollection(newCollection.trim())
                if (created) {
                  await api.addToCollection(created.id, display)
                  setNewCollection('')
                  setCollectionOpen(false)
                }
              }}
            >
              Create
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Report this extension"
        description="Reports go to moderators. Include what you expected and what happened."
        footer={
          <>
            <Button variant="secondary" onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await report(extensionId, reportReason, reportDetails)
                setReportOpen(false)
                setReportDetails('')
              }}
            >
              Send report
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Reason">
            <select
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
            >
              <option value="broken">Broken or unreliable</option>
              <option value="misleading">Misleading metadata</option>
              <option value="copyright">Rights concern</option>
              <option value="malicious">Malicious behaviour</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Details" optional>
            <Textarea
              value={reportDetails}
              onChange={(event) => setReportDetails(event.target.value)}
              maxLength={2000}
              placeholder="What happened?"
            />
          </Field>
          <Checkbox
            checked={true}
            onChange={() => undefined}
            label="I understand reports are reviewed by a moderator and may result in the extension being disabled."
          />
        </div>
      </Dialog>

    </div>
  )
}
