import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import type { MediaSummary } from '@/lib/types'
import { cx } from '@/lib/format'
import { Icon, type IconName } from './Icon'
import { Spinner } from './ui'

interface Command {
  id: string
  label: string
  hint?: string
  icon: IconName
  to: string
}

const SECTIONS: Command[] = [
  { id: 'home', label: 'Go to Home', icon: 'home', to: '/' },
  { id: 'discover', label: 'Discover', icon: 'compass', to: '/discover' },
  { id: 'search', label: 'Search all sources', icon: 'search', to: '/search' },
  { id: 'library', label: 'Library and watchlist', icon: 'library', to: '/library' },
  { id: 'history', label: 'Viewing history', icon: 'clock', to: '/history' },
  { id: 'extensions', label: 'Extensions', icon: 'puzzle', to: '/extensions' },
  { id: 'settings', label: 'Settings', icon: 'settings', to: '/settings' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'wave', to: '/diagnostics' },
  { id: 'developer', label: 'Developer docs', icon: 'code', to: '/developer' },
]

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const { library } = useApp()
  const { search, installed } = useExtensions()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [results, setResults] = useState<MediaSummary[]>([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setResults([])
      setActive(0)
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open])

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(async () => {
      const response = await search(query, { limit: 6 })
      if (cancelled) return
      setResults(response.items.slice(0, 6))
      setLoading(false)
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, open, search])

  const recent = useMemo<MediaSummary[]>(
    () => library.history.slice(0, 4).map((entry) => entry.media).filter((m): m is MediaSummary => Boolean(m)),
    [library.history],
  )

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sections = SECTIONS.filter((command) => !q || command.label.toLowerCase().includes(q))
    const commands = q ? sections : SECTIONS.slice(0, 6)
    return {
      commands,
      media: results,
      recent: q ? [] : recent,
    }
  }, [query, results, recent])

  const flat = useMemo(
    () => [
      ...items.commands.map((c) => ({ kind: 'command' as const, id: c.id, to: c.to })),
      ...items.media.map((m) => ({ kind: 'media' as const, id: m.id, to: `/media/${encodeURIComponent(m.id)}` })),
      ...items.recent.map((m) => ({ kind: 'media' as const, id: m.id, to: `/media/${encodeURIComponent(m.id)}` })),
    ],
    [items],
  )

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActive((current) => (flat.length ? (current + 1) % flat.length : 0))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActive((current) => (flat.length ? (current - 1 + flat.length) % flat.length : 0))
      } else if (event.key === 'Enter') {
        const item = flat[active]
        if (item) {
          event.preventDefault()
          navigate(item.to)
          onClose()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, flat, active, navigate, onClose])

  useEffect(() => setActive(0), [query])

  if (!open) return null

  let index = -1
  const nextIndex = () => {
    index += 1
    return index
  }

  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center p-4 pt-[10vh] sm:pt-[14vh]">
      <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative w-full max-w-xl animate-scale-in overflow-hidden rounded-2xl border border-line bg-surface shadow-lift"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Icon name="search" size={17} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={installed.length ? 'Search media, or jump to a page…' : 'Jump to a page…'}
            className="h-13 w-full bg-transparent py-3.5 text-sm text-fg outline-none placeholder:text-faint"
            aria-label="Search or jump to"
          />
          {loading && <Spinner size={15} />}
          <kbd className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-faint sm:block">Esc</kbd>
        </div>

        <div className="max-h-[56vh] overflow-y-auto p-2">
          {items.commands.length > 0 && (
            <div className="mb-1">
              <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">
                Navigate
              </p>
              {items.commands.map((command) => {
                const itemIndex = nextIndex()
                return (
                  <button
                    key={command.id}
                    onClick={() => {
                      navigate(command.to)
                      onClose()
                    }}
                    onMouseEnter={() => setActive(itemIndex)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition-colors',
                      active === itemIndex ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/70',
                    )}
                  >
                    <Icon name={command.icon} size={16} />
                    {command.label}
                  </button>
                )
              })}
            </div>
          )}

          {items.media.length > 0 && (
            <div className="mb-1">
              <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">
                Media
              </p>
              {items.media.map((media) => {
                const itemIndex = nextIndex()
                return (
                  <button
                    key={media.id}
                    onClick={() => {
                      navigate(`/media/${encodeURIComponent(media.id)}`)
                      onClose()
                    }}
                    onMouseEnter={() => setActive(itemIndex)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                      active === itemIndex ? 'bg-raised' : 'hover:bg-raised/70',
                    )}
                  >
                    <span className="grid h-9 w-6 shrink-0 place-items-center overflow-hidden rounded bg-raised">
                      {media.posterUrl ? (
                        <img src={media.posterUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <Icon name="film" size={12} className="text-faint" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] text-fg">{media.title}</span>
                      <span className="block text-[11.5px] text-faint">
                        {media.year ?? 'Unknown year'} · {media.extensionId}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {items.recent.length > 0 && (
            <div>
              <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">
                Recently played
              </p>
              {items.recent.map((media) => {
                const itemIndex = nextIndex()
                return (
                  <button
                    key={media.id}
                    onClick={() => {
                      navigate(`/media/${encodeURIComponent(media.id)}`)
                      onClose()
                    }}
                    onMouseEnter={() => setActive(itemIndex)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                      active === itemIndex ? 'bg-raised' : 'hover:bg-raised/70',
                    )}
                  >
                    <Icon name="clock" size={15} className="text-faint" />
                    <span className="truncate text-[13.5px] text-fg">{media.title}</span>
                  </button>
                )
              })}
            </div>
          )}

          {flat.length === 0 && (
            <p className="px-3 py-8 text-center text-[13px] text-muted">
              {query.length < 2 ? 'Type to search.' : installed.length ? 'No matches.' : 'Install an extension to search media.'}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
