/**
 * ReelForge Extension SDK — v1.0
 *
 * An extension is an ES module that default-exports an object with the methods
 * it declared in `capabilities`. The object runs inside a sandboxed iframe.
 * Return structured data only; never touch the DOM of the host application.
 */

export type MediaType = 'movie' | 'series' | 'anime' | 'documentary' | 'short' | 'other'

export interface RawMedia {
  /** Stable identifier inside your provider. */
  externalId: string
  title: string
  type?: MediaType
  year?: number
  posterUrl?: string
  backdropUrl?: string
  description?: string
  genres?: string[]
  runtimeSeconds?: number
  /** External identifiers used to detect duplicates, e.g. { imdb: 'tt0017136' }. */
  identifiers?: Record<string, string>
  providerUrl?: string
  license?: string
}

export interface RawSource {
  id: string
  url: string
  format: 'mp4' | 'webm' | 'hls' | 'dash'
  label?: string
  provider?: string
  quality?: string
  verified?: boolean
}

export interface RawSubtitle {
  id: string
  label: string
  language: string
  url: string
  format?: 'vtt' | 'srt'
  default?: boolean
}

export interface BrowseOptions {
  category?: string
  page?: number
  limit?: number
  sort?: string
}

export interface SearchOptions {
  page?: number
  limit?: number
}

export interface ReelForgeExtension {
  browse?(options: BrowseOptions): Promise<{ items: RawMedia[] }> | { items: RawMedia[] }
  search?(query: string, options: SearchOptions): Promise<{ items: RawMedia[] }> | { items: RawMedia[] }
  details?(externalId: string): Promise<{ item: RawMedia & {
    cast?: { name: string; role?: string; character?: string }[]
    crew?: { name: string; role?: string }[]
    sources?: RawSource[]
    subtitles?: RawSubtitle[]
  } }>
  sources?(externalId: string): Promise<{ sources: RawSource[]; subtitles?: RawSubtitle[] }>
  subtitles?(externalId: string): Promise<{ subtitles: RawSubtitle[] }>
}

declare const extension: ReelForgeExtension
export default extension
