import type { MediaSummary } from './types'

export function parseMediaId(id: string): { extensionId: string; externalId: string } {
  const index = id.indexOf(':')
  if (index <= 0) return { extensionId: '', externalId: id }
  return { extensionId: id.slice(0, index), externalId: id.slice(index + 1) }
}

export function buildMediaId(extensionId: string, externalId: string): string {
  return `${extensionId}:${externalId}`
}

export function isPlayableSource(format: string): boolean {
  return ['mp4', 'webm', 'hls', 'dash'].includes(format)
}

export function aspectRatioForType(): string {
  return '2 / 3'
}

export type SortOption = 'relevance' | 'newest' | 'oldest' | 'title'

export function sortMedia(items: MediaSummary[], sort: SortOption): MediaSummary[] {
  const copy = [...items]
  switch (sort) {
    case 'newest':
      return copy.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
    case 'oldest':
      return copy.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title))
    default:
      return copy
  }
}

export function filterMedia(
  items: MediaSummary[],
  filters: { type?: string; genre?: string; yearFrom?: number; yearTo?: number; source?: string },
): MediaSummary[] {
  return items.filter((item) => {
    if (filters.type && filters.type !== 'all' && item.type !== filters.type) return false
    if (filters.source && filters.source !== 'all' && item.extensionId !== filters.source) return false
    if (filters.genre && !item.genres.some((g) => g.toLowerCase() === filters.genre!.toLowerCase())) return false
    if (filters.yearFrom && (item.year ?? 0) < filters.yearFrom) return false
    if (filters.yearTo && (item.year ?? 9999) > filters.yearTo) return false
    return true
  })
}
