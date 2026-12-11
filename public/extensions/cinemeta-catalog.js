/**
 * ReelForge extension: Cinemeta catalog
 * -------------------------------------
 * Keyless catalog and metadata from Stremio's public Cinemeta service. This is
 * a metadata source: it returns titles, artwork, cast, ratings and episode
 * lists. It does not return playback sources; other sources provide those.
 */

const BASE = 'https://v3-cinemeta.strem.io'

const CATALOGS = {
  movies: { type: 'movie', path: 'movie/top' },
  animation: { type: 'movie', path: 'movie/top' },
  documentaries: { type: 'movie', path: 'movie/top' },
  shorts: { type: 'movie', path: 'movie/top' },
  'public-domain': { type: 'movie', path: 'movie/top' },
  series: { type: 'series', path: 'series/top' },
}

const MAX_LIMIT = 40

function text(value) {
  if (Array.isArray(value)) return value.join(', ')
  if (value === undefined || value === null) return ''
  return String(value)
}

function plain(value, max = 900) {
  return text(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function yearOf(value) {
  const match = text(value).match(/(1[89]\d{2}|20\d{2})/)
  return match ? Number(match[1]) : undefined
}

function typeOf(value) {
  const raw = text(value).toLowerCase()
  if (raw === 'series') return 'series'
  return 'movie'
}

function posterOf(meta) {
  const url = text(meta.poster)
  if (url.startsWith('https://')) return url
  const imdb = text(meta.imdb_id)
  return imdb ? `https://images.metahub.space/poster/medium/${imdb}/img` : undefined
}

function backdropOf(meta) {
  if (text(meta.background).startsWith('https://')) return text(meta.background)
  if (text(meta.background).startsWith('http://')) return text(meta.background).replace(/^http:/, 'https:')
  const imdb = text(meta.imdb_id)
  return imdb ? `https://images.metahub.space/background/medium/${imdb}/img` : undefined
}

function normalise(meta) {
  const id = text(meta && (meta.imdb_id || meta.id))
  if (!id) return null
  const genres = Array.isArray(meta.genre)
    ? meta.genre.map((genre) => plain(genre, 40)).filter(Boolean)
    : text(meta.genre)
      ? text(meta.genre).split(',').map((genre) => plain(genre, 40)).filter(Boolean)
      : []
  const runtime = text(meta.runtime).match(/(\d{1,3})\s*min/i)
  return {
    externalId: id.slice(0, 120),
    title: plain(meta.name, 240) || id,
    type: typeOf(meta.type),
    year: yearOf(meta.releaseInfo || meta.year),
    posterUrl: posterOf(meta),
    backdropUrl: backdropOf(meta),
    description: plain(meta.description, 900) || undefined,
    genres: genres.slice(0, 6),
    runtimeSeconds: runtime ? Number(runtime[1]) * 60 : undefined,
    identifiers: { imdb: id },
    providerUrl: `https://www.imdb.com/title/${encodeURIComponent(id)}/`,
  }
}

async function getJson(path) {
  const response = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`Cinemeta answered ${response.status}.`)
  return response.json()
}

function metasOf(payload) {
  const metas = payload && Array.isArray(payload.metas) ? payload.metas : []
  return metas
}

export default {
  async search(query, options = {}) {
    const cleaned = plain(query, 120).trim()
    if (!cleaned) return { items: [] }
    const limit = Math.min(Math.max(1, Number(options.limit) || 24), MAX_LIMIT)
    const encoded = encodeURIComponent(cleaned)
    const movie = await getJson(`/catalog/movie/top/search=${encoded}.json`).catch(() => ({ metas: [] }))
    const series = await getJson(`/catalog/series/top/search=${encoded}.json`).catch(() => ({ metas: [] }))
    const items = [...metasOf(movie), ...metasOf(series)].map(normalise).filter(Boolean)
    const seen = new Set()
    return {
      items: items
        .filter((item) => {
          if (seen.has(item.externalId)) return false
          seen.add(item.externalId)
          return true
        })
        .slice(0, limit),
    }
  },

  async browse(options = {}) {
    const category = Object.prototype.hasOwnProperty.call(CATALOGS, options.category)
      ? options.category
      : 'movies'
    const catalog = CATALOGS[category]
    const payload = await getJson(`/catalog/${catalog.path}.json`)
    const metas = metasOf(payload).map(normalise).filter(Boolean)
    const page = Math.max(1, Number(options.page) || 1)
    const limit = Math.min(Math.max(1, Number(options.limit) || 24), MAX_LIMIT)
    const start = (page - 1) * limit
    return { items: metas.slice(start, start + limit), total: metas.length }
  },

  async details(externalId) {
    const id = plain(externalId, 120).trim()
    if (!id) throw new Error('An IMDb id is required.')
    const movie = await getJson(`/meta/movie/${encodeURIComponent(id)}.json`).catch(() => null)
    let meta = movie && movie.meta ? movie.meta : null
    let type = 'movie'
    if (!meta) {
      const series = await getJson(`/meta/series/${encodeURIComponent(id)}.json`).catch(() => null)
      meta = series && series.meta ? series.meta : null
      type = 'series'
    }
    if (!meta) throw new Error('Cinemeta has no metadata for this title.')
    const item = normalise({ ...meta, type })
    if (!item) throw new Error('Cinemeta returned incomplete metadata.')
    const videos = Array.isArray(meta.videos) ? meta.videos : []
    return {
      item: {
        ...item,
        description: plain(meta.description, 2400) || item.description,
        runtimeSeconds:
          text(meta.runtime).match(/(\d{1,3})\s*min/i) !== null
            ? Number(text(meta.runtime).match(/(\d{1,3})\s*min/i)[1]) * 60
            : item.runtimeSeconds,
        cast: Array.isArray(meta.cast)
          ? meta.cast.slice(0, 12).map((name) => ({ name: plain(name, 120) }))
          : undefined,
        genres: Array.isArray(meta.genres)
          ? meta.genres.map((genre) => plain(genre, 40)).filter(Boolean).slice(0, 6)
          : item.genres,
        // Episode list is exposed for series pages. No playback sources exist in
        // a catalogue, so the player will ask another installed source.
        episodes: videos.slice(0, 200).map((video) => ({
          id: text(video.id),
          season: Number(video.season) || 0,
          episode: Number(video.number) || 0,
          title: plain(video.name || video.title, 160),
          description: plain(video.overview, 600) || undefined,
          stillUrl: text(video.thumbnail).startsWith('https://') ? text(video.thumbnail) : undefined,
        })),
      },
    }
  },

  async sources() {
    return {
      sources: [],
      subtitles: [],
    }
  },
}
