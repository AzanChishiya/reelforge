import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { formatRelative } from '@/lib/format'
import type { Collection, LibraryMedia, MediaSummary } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import { MediaCard, MediaGrid, Poster } from '@/components/Media'
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, Tabs, Textarea, useToast } from '@/components/ui'


export default function LibraryPage() {
  const { library, noteFor, saveNote, removeCollection, createCollection } = useApp()
  const { push: toast } = useToast()
  const [tab, setTab] = useState('watchlist')
  const [openCollection, setOpenCollection] = useState<Collection | null>(null)
  const [collectionItems, setCollectionItems] = useState<{ media: MediaSummary; note: string | null }[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [noteTarget, setNoteTarget] = useState<MediaSummary | null>(null)
  const [noteText, setNoteText] = useState('')

  usePageMeta({ title: 'Library', description: 'Your watchlist, favourites, collections and notes.', path: '/library', noindex: true })

  const openCollectionItems = async (collection: Collection) => {
    setOpenCollection(collection)
    try {
      const data = await api.collectionItems(collection.id)
      setCollectionItems(data.items)
    } catch {
      setCollectionItems([])
      toast({ title: 'Could not load the collection', tone: 'error' })
    }
  }

  const notesMedia: LibraryMedia[] = library.watchlist.filter((entry) => noteFor(entry.media.id))
  const inProgress = library.progress.filter((entry) => entry.media && !entry.completed)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Library"
        title="Your collection"
        description="Everything you saved, organised and annotated. Synced to your account."
        actions={
          <Button onClick={() => setCreateOpen(true)} icon="plus">
            New collection
          </Button>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'watchlist', label: 'Watchlist', count: library.watchlist.length },
          { id: 'favourites', label: 'Favourites', count: library.favourites.length },
          { id: 'collections', label: 'Collections', count: library.collections.length },
          { id: 'progress', label: 'In progress', count: inProgress.length },
          { id: 'notes', label: 'Notes', count: notesMedia.length },
        ]}
      />

      {tab === 'watchlist' && (
        library.watchlist.length === 0 ? (
          <EmptyState
            icon="bookmark"
            title="Your watchlist is empty"
            description="Save something from a details page and it will appear here."
            action={
              <Link to="/discover">
                <Button icon="compass">Discover media</Button>
              </Link>
            }
          />
        ) : (
          <MediaGrid items={library.watchlist.map((entry) => entry.media)} />
        )
      )}

      {tab === 'favourites' && (
        library.favourites.length === 0 ? (
          <EmptyState icon="star" title="No favourites yet" description="Mark titles you love to find them quickly." />
        ) : (
          <MediaGrid items={library.favourites.map((entry) => entry.media)} />
        )
      )}

      {tab === 'collections' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {library.collections.length === 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <EmptyState
                icon="library"
                title="No collections"
                description="Group films into collections such as “Noir nights” or “Animation research”."
                action={<Button onClick={() => setCreateOpen(true)}>Create a collection</Button>}
              />
            </div>
          )}
          {library.collections.map((collection) => (
            <Card key={collection.id} className="flex flex-col justify-between p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-[14.5px] font-semibold text-fg">{collection.name}</h3>
                  <Badge tone="neutral">{collection.itemCount}</Badge>
                </div>
                {collection.description && <p className="mt-1 text-[12.5px] text-muted">{collection.description}</p>}
                <p className="mt-1 text-[11.5px] text-faint">Created {formatRelative(collection.createdAt)}</p>
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void openCollectionItems(collection)}>
                  Open
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  icon="trash"
                  onClick={async () => {
                    if (confirm(`Remove “${collection.name}”? Items stay in your library watchlist.`)) {
                      await removeCollection(collection.id)
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'progress' && (
        <div className="space-y-2.5">
          {inProgress.length === 0 && (
            <EmptyState icon="clock" title="Nothing in progress" description="Start watching and your position appears here." />
          )}
          {inProgress.map((entry) => (
            <Card key={`${entry.mediaId}-${entry.episodeId}`} className="flex items-center gap-3.5 p-3">
              <div className="w-12 shrink-0">{entry.media && <Poster media={entry.media} className="aspect-[2/3]" />}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium text-fg">{entry.media?.title}</p>
                <p className="text-[11.5px] text-muted">
                  {Math.floor(entry.positionSeconds / 60)} min watched · updated {formatRelative(entry.updatedAt)}
                </p>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full bg-accent"
                    style={{ width: `${entry.durationSeconds ? (entry.positionSeconds / entry.durationSeconds) * 100 : 0}%` }}
                  />
                </div>
              </div>
              <Link to={`/watch/${encodeURIComponent(entry.mediaId)}`}>
                <Button size="sm" icon="play">
                  Resume
                </Button>
              </Link>
            </Card>
          ))}
        </div>
      )}

      {tab === 'notes' && (
        <div className="space-y-2.5">
          {notesMedia.length === 0 && (
            <EmptyState icon="edit" title="No notes yet" description="Add a private note on any details page." />
          )}
          {notesMedia.map((entry) => (
            <Card key={entry.media.id} className="flex items-start gap-3.5 p-3">
              <div className="w-12 shrink-0">
                <Poster media={entry.media} className="aspect-[2/3]" />
              </div>
              <div className="min-w-0 flex-1">
                <Link to={`/media/${encodeURIComponent(entry.media.id)}`} className="text-[13.5px] font-medium text-fg hover:text-accent">
                  {entry.media.title}
                </Link>
                <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-muted">{noteFor(entry.media.id)}</p>
              </div>
              <Button
                size="sm"
                variant="quiet"
                icon="edit"
                onClick={() => {
                  setNoteTarget(entry.media)
                  setNoteText(noteFor(entry.media.id))
                }}
              >
                Edit
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New collection"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!name.trim()}
              onClick={async () => {
                const created = await createCollection(name.trim(), description.trim() || undefined)
                if (created) {
                  setName('')
                  setDescription('')
                  setCreateOpen(false)
                }
              }}
            >
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name">
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Noir nights" />
          </Field>
          <Field label="Description" optional>
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(openCollection)}
        onClose={() => setOpenCollection(null)}
        title={openCollection?.name ?? 'Collection'}
        description={openCollection?.description ?? undefined}
        wide
      >
        {collectionItems.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted">This collection is empty.</p>
        ) : (
          <div className="grid max-h-[50vh] grid-cols-2 gap-4 overflow-y-auto sm:grid-cols-3">
            {collectionItems.map((item) => (
              <div key={item.media.id} className="space-y-1.5">
                <MediaCard media={item.media} />
                <Button
                  size="sm"
                  variant="quiet"
                  icon="x"
                  onClick={async () => {
                    if (!openCollection) return
                    await api.removeFromCollection(openCollection.id, item.media.id)
                    setCollectionItems((current) => current.filter((entry) => entry.media.id !== item.media.id))
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(noteTarget)}
        onClose={() => setNoteTarget(null)}
        title={noteTarget ? `Note · ${noteTarget.title}` : 'Note'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNoteTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (noteTarget) await saveNote(noteTarget, noteText.trim())
                setNoteTarget(null)
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <Textarea value={noteText} onChange={(event) => setNoteText(event.target.value)} maxLength={2000} />
      </Dialog>

      <p className="pt-2 text-[11.5px] text-faint">
        Progress for {library.progress.length} titles is stored. History can be cleared from the{' '}
        <Link to="/history" className="text-accent hover:underline">
          history page
        </Link>
        .
      </p>
    </div>
  )
}
