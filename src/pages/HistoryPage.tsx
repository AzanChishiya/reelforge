import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { formatRelative, percent } from '@/lib/format'
import type { HistoryEntry } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import { Poster } from '@/components/Media'
import { Badge, Button, Card, Dialog, EmptyState, ProgressBar, Skeleton, useToast } from '@/components/ui'
import { Icon } from '@/components/Icon'

export default function HistoryPage() {
  const { settings, saveSettings } = useApp()
  const { push: toast } = useToast()
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [confirmClear, setConfirmClear] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unfinished' | 'completed'>('all')

  usePageMeta({ title: 'History', description: 'Your recent viewing activity.', path: '/history', noindex: true })

  const load = async () => {
    setLoading(true)
    try {
      const data = await api.history(120)
      setHistory(data.history)
    } catch {
      setHistory([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const visible = history.filter((entry) =>
    filter === 'all' ? true : filter === 'completed' ? entry.completed : !entry.completed,
  )

  const remove = async (id: string) => {
    setHistory((current) => current.filter((entry) => entry.id !== id))
    try {
      await api.removeHistory(id)
    } catch {
      toast({ title: 'Could not remove that item', tone: 'error' })
      void load()
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="History"
        title="Viewing history"
        description="Private to your account. Administrators cannot see your viewing history."
        actions={
          <>
            <div className="flex gap-1 rounded-lg border border-line bg-surface p-1">
              {(['all', 'unfinished', 'completed'] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-medium capitalize ${filter === value ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}
                >
                  {value}
                </button>
              ))}
            </div>
            <Button variant="secondary" icon="trash" onClick={() => setConfirmClear(true)} disabled={history.length === 0}>
              Clear history
            </Button>
          </>
        }
      />

      {!settings.keepHistory && (
        <div className="rounded-xl border border-gold/30 bg-gold/5 px-4 py-3 text-[12.5px] text-fg">
          History saving is off. New playback is not recorded.{' '}
          <button onClick={() => void saveSettings({ keepHistory: true })} className="text-accent hover:underline">
            Turn it back on
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon="clock"
          title={history.length === 0 ? 'Nothing watched yet' : 'No items match this filter'}
          description={
            history.length === 0
              ? 'Play something and it will appear here with your progress.'
              : 'Switch the filter to see other entries.'
          }
          action={
            <Link to="/discover">
              <Button icon="compass">Discover media</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {visible.map((entry) => (
            <Card key={entry.id} className="flex items-center gap-3.5 p-3">
              <Link to={`/media/${encodeURIComponent(entry.mediaId)}`} className="w-12 shrink-0">
                {entry.media && <Poster media={entry.media} className="aspect-[2/3]" />}
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/media/${encodeURIComponent(entry.mediaId)}`}
                    className="truncate text-[13.5px] font-medium text-fg hover:text-accent"
                  >
                    {entry.media?.title ?? 'Unknown title'}
                  </Link>
                  <Badge tone={entry.completed ? 'ok' : 'neutral'}>{entry.completed ? 'Completed' : 'Unfinished'}</Badge>
                </div>
                <p className="mt-0.5 text-[11.5px] text-muted">
                  {formatRelative(entry.watchedAt)}
                  {entry.durationSeconds ? ` · ${percent(entry.positionSeconds, entry.durationSeconds)}% watched` : ''}
                </p>
                {!entry.completed && entry.durationSeconds ? (
                  <div className="mt-1.5 max-w-sm">
                    <ProgressBar value={percent(entry.positionSeconds, entry.durationSeconds)} />
                  </div>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                <Link to={`/watch/${encodeURIComponent(entry.mediaId)}`}>
                  <Button size="sm" variant="secondary" icon="play">
                    <span className="hidden sm:inline">{entry.completed ? 'Rewatch' : 'Resume'}</span>
                  </Button>
                </Link>
                <button
                  onClick={() => void remove(entry.id)}
                  aria-label="Remove from history"
                  className="grid h-8 w-8 place-items-center rounded-lg text-faint transition-colors hover:bg-raised hover:text-danger"
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear all history?"
        description="This removes every history entry. Playback progress is kept so you can continue watching."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                try {
                  await api.clearHistory()
                  setHistory([])
                  toast({ title: 'History cleared' })
                } catch {
                  toast({ title: 'Could not clear history', tone: 'error' })
                }
                setConfirmClear(false)
              }}
            >
              Clear history
            </Button>
          </>
        }
      />
    </div>
  )
}
