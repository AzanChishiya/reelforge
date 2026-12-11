import { z } from 'zod'
import type { MediaSummary, PlaybackSource, SubtitleTrack } from '@/lib/types'

const MEDIA_TYPES = ['movie', 'series', 'anime', 'documentary', 'short', 'other'] as const

const url = z
  .string()
  .max(900)
  .url()
  .refine((v) => v.startsWith('https://'), 'Only https URLs are accepted.')

const rawMedia = z.object({
  externalId: z.string().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  type: z.enum(MEDIA_TYPES).optional(),
  year: z.number().int().min(1870).max(2200).optional(),
  posterUrl: url.optional(),
  backdropUrl: url.optional(),
  description: z.string().max(4000).optional(),
  genres: z.array(z.string().max(40)).max(20).optional(),
  runtimeSeconds: z.number().int().min(0).max(200_000).optional(),
  identifiers: z.record(z.string().max(120)).optional(),
  providerUrl: url.optional(),
  license: z.string().max(80).optional(),
})

const rawSource = z.object({
  id: z.string().min(1).max(80),
  url,
  format: z.enum(['mp4', 'webm', 'hls', 'dash']),
  label: z.string().max(120).optional(),
  provider: z.string().max(80).optional(),
  quality: z.string().max(24).optional(),
  verified: z.boolean().optional(),
})

const rawSubtitle = z.object({
  id: z.string().min(1).max(80),
  label: z.string().max(120),
  language: z.string().min(2).max(12),
  url,
  format: z.enum(['vtt', 'srt']).default('vtt'),
  default: z.boolean().optional(),
})

const rawDetails = rawMedia.extend({
  cast: z.array(z.object({ name: z.string().max(120), role: z.string().max(120).optional(), character: z.string().max(120).optional() })).max(30).optional(),
  crew: z.array(z.object({ name: z.string().max(120), role: z.string().max(120).optional() })).max(20).optional(),
  sources: z.array(rawSource).max(12).optional(),
  subtitles: z.array(rawSubtitle).max(20).optional(),
})

export const searchPayload = z.object({ items: z.array(rawMedia).max(60) })
export const detailsPayload = z.object({ item: rawDetails })
export const sourcesPayload = z.object({
  sources: z.array(rawSource).max(12),
  subtitles: z.array(rawSubtitle).max(20).optional(),
})

export interface ExtensionSearchResult {
  items: MediaSummary[]
  errors: string[]
}

export function normaliseMedia(raw: z.infer<typeof rawMedia>, extensionId: string): MediaSummary {
  return {
    id: `${extensionId}:${raw.externalId}`,
    extensionId,
    externalId: raw.externalId,
    type: raw.type ?? 'other',
    title: raw.title,
    year: raw.year,
    posterUrl: raw.posterUrl,
    backdropUrl: raw.backdropUrl,
    description: raw.description,
    genres: raw.genres ?? [],
    runtimeSeconds: raw.runtimeSeconds,
    identifiers: raw.identifiers,
  }
}

export function normaliseDetails(
  raw: z.infer<typeof rawDetails>,
  extensionId: string,
): MediaSummary & {
  cast?: { name: string; role?: string; character?: string }[]
  crew?: { name: string; role?: string }[]
  subtitles?: SubtitleTrack[]
  sources?: PlaybackSource[]
} {
  return {
    ...normaliseMedia(raw, extensionId),
    cast: raw.cast,
    crew: raw.crew,
    subtitles: raw.subtitles?.map(mapSubtitle),
    sources: raw.sources?.map(mapSource),
  }
}

export function mapSource(raw: z.infer<typeof rawSource>): PlaybackSource {
  return {
    id: raw.id,
    url: raw.url,
    format: raw.format,
    label: raw.label ?? raw.quality ?? raw.provider ?? 'Source',
    provider: raw.provider ?? 'Extension',
    quality: raw.quality,
    verified: raw.verified,
  }
}

export function mapSubtitle(raw: z.infer<typeof rawSubtitle>): SubtitleTrack {
  return {
    id: raw.id,
    label: raw.label,
    language: raw.language,
    url: raw.url,
    format: raw.format,
    default: raw.default,
  }
}

export function parseSearchResult(data: unknown, extensionId: string) {
  const parsed = searchPayload.safeParse(data)
  if (!parsed.success) throw new Error('Extension returned an unexpected search result.')
  return parsed.data.items.map((item) => normaliseMedia(item, extensionId))
}

export function parseDetailsResult(data: unknown, extensionId: string) {
  const parsed = detailsPayload.safeParse(data)
  if (!parsed.success) throw new Error('Extension returned unexpected details.')
  return normaliseDetails(parsed.data.item, extensionId)
}

export function parseSourcesResult(data: unknown) {
  const parsed = sourcesPayload.safeParse(data)
  if (!parsed.success) throw new Error('Extension returned unexpected playback sources.')
  return {
    sources: parsed.data.sources.map(mapSource),
    subtitles: parsed.data.subtitles?.map(mapSubtitle) ?? [],
  }
}

/** Deduplicate merged results from several extensions. */
export function dedupeResults(items: MediaSummary[]): MediaSummary[] {
  const seen = new Set<string>()
  const byIdentifier = new Map<string, MediaSummary>()
  const out: MediaSummary[] = []
  for (const item of items) {
    if (seen.has(item.id)) continue
    const keys =
      item.identifiers && Object.keys(item.identifiers).length
        ? Object.entries(item.identifiers).map(([k, v]) => `${k}:${v}`)
        : []
    const match = keys.find((k) => byIdentifier.has(k))
    if (match) {
      const existing = byIdentifier.get(match)!
      if (!existing.backdropUrl && item.backdropUrl) existing.backdropUrl = item.backdropUrl
      if (!existing.description && item.description) existing.description = item.description
      continue
    }
    keys.forEach((k) => byIdentifier.set(k, item))
    seen.add(item.id)
    out.push(item)
  }
  return out
}
