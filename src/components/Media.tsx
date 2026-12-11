import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { MediaSummary } from '@/lib/types'
import { cx, formatRuntime, percent } from '@/lib/format'
import { Badge, ProgressBar, Skeleton } from './ui'
import { Icon } from './Icon'

const FALLBACK_TONES = [
  'from-ink-800 to-ink-600',
  'from-ember-700/80 to-ember-500/60',
  'from-glacier-600/80 to-glacier-400/50',
  'from-ink-700 to-ember-700/60',
]

function toneFor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) % 997
  return FALLBACK_TONES[hash % FALLBACK_TONES.length]
}

export function Poster({
  media,
  className,
  eager,
}: {
  media: MediaSummary
  className?: string
  eager?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const showImage = media.posterUrl && !failed
  return (
    <div className={cx('relative overflow-hidden rounded-2xl bg-raised', className)}>
      {showImage ? (
        <img
          src={media.posterUrl}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-500 ease-premium group-hover:scale-[1.03]"
        />
      ) : (
        <div className={cx('flex h-full w-full items-center justify-center bg-gradient-to-br', toneFor(media.id))}>
          <span className="px-3 text-center text-[13px] font-semibold leading-tight text-white/90">
            {media.title.slice(0, 60)}
          </span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition-opacity duration-300 group-hover:opacity-100">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-white/90 text-ink-950 shadow-lg">
          <Icon name="play" size={18} filled />
        </span>
      </span>
    </div>
  )
}

export function MediaCard({
  media,
  progress,
  badge,
  eager,
  className,
}: {
  media: MediaSummary
  progress?: { position: number; duration?: number | null }
  badge?: string
  eager?: boolean
  className?: string
}) {
  const pct = progress ? percent(progress.position, progress.duration) : 0
  return (
    <Link
      to={`/media/${encodeURIComponent(media.id)}`}
      className={cx('group block focus-visible:outline-none', className)}
      aria-label={`${media.title}${media.year ? `, ${media.year}` : ''}`}
    >
      <div className="relative">
        <Poster media={media} eager={eager} className="aspect-[2/3] w-full" />
        {badge && (
          <span className="absolute left-2 top-2 rounded-md bg-ink-950/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white backdrop-blur">
            {badge}
          </span>
        )}
        {pct > 0 && (
          <div className="absolute inset-x-2 bottom-2">
            <ProgressBar value={pct} className="bg-white/30" />
          </div>
        )}
      </div>
      <div className="mt-2.5 space-y-0.5">
        <p className="clamp-2 text-[13.5px] font-medium leading-snug text-fg group-hover:text-accent">
          {media.title}
        </p>
        <p className="flex items-center gap-1.5 text-[12px] text-muted">
          {media.year && <span>{media.year}</span>}
          {media.year && media.runtimeSeconds ? <span className="text-faint">·</span> : null}
          {media.runtimeSeconds ? <span>{formatRuntime(media.runtimeSeconds)}</span> : null}
          {!media.year && !media.runtimeSeconds && <span className="capitalize">{media.type}</span>}
        </p>
      </div>
    </Link>
  )
}

export function MediaGrid({ items, className }: { items: MediaSummary[]; className?: string }) {
  return (
    <div
      className={cx(
        'grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6',
        className,
      )}
    >
      {items.map((media, index) => (
        <MediaCard key={media.id} media={media} eager={index < 6} />
      ))}
    </div>
  )
}

export function MediaGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="space-y-2.5">
          <Skeleton className="aspect-[2/3] w-full rounded-2xl" />
          <Skeleton className="h-3.5 w-4/5" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      ))}
    </div>
  )
}

export function MediaRow({
  title,
  subtitle,
  items,
  action,
  loading,
  empty,
}: {
  title: string
  subtitle?: string
  items: MediaSummary[]
  action?: { label: string; to: string }
  loading?: boolean
  empty?: React.ReactNode
}) {
  if (!loading && items.length === 0 && !empty) return null
  return (
    <section className="space-y-3.5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12.5px] text-muted">{subtitle}</p>}
        </div>
        {action && (
          <Link
            to={action.to}
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted transition-colors hover:text-accent"
          >
            {action.label}
            <Icon name="chevronRight" size={14} />
          </Link>
        )}
      </div>
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="space-y-2.5">
              <Skeleton className="aspect-[2/3] w-full rounded-2xl" />
              <Skeleton className="h-3.5 w-4/5" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div>{empty}</div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {items.slice(0, 12).map((media, index) => (
            <MediaCard key={media.id} media={media} eager={index < 6} />
          ))}
        </div>
      )}
    </section>
  )
}

export function SourceBadge({ extensionName, tier }: { extensionName: string; tier?: string }) {
  return (
    <Badge tone={tier === 'official' ? 'accent' : 'neutral'}>
      <Icon name="puzzle" size={11} />
      {extensionName}
    </Badge>
  )
}
