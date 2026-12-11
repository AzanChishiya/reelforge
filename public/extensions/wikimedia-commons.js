/**
 * ReelForge extension: Wikimedia Commons
 * --------------------------------------
 * Video files that the Commons community has published under a public-domain
 * dedication or a free licence. Search uses the MediaWiki API, which allows
 * browser requests from other origins (`origin=*`).
 *
 * Playback uses the freely licensed WebM transcodes that Wikimedia generates,
 * not the large originals, so a source is ready quickly on a phone or laptop.
 */

const API = 'https://commons.wikimedia.org/w/api.php'
const SITE = 'https://commons.wikimedia.org/wiki/'

const CATEGORY_QUERIES = {
  movies: 'film',
  animation: 'animation',
  documentaries: 'documentary',
  shorts: 'short film',
  'public-domain': 'public domain film',
}

const MAX_LIMIT = 40

function text(value) {
  if (Array.isArray(value)) return value.join(' ')
  if (value === undefined || value === null) return ''
  return String(value)
}

function decode(value) {
  return text(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function plain(value, max = 900) {
  return decode(value).replace(/\s+/g, ' ').trim().slice(0, max)
}

function metaValue(meta, key) {
  const entry = meta && meta[key]
  return entry && typeof entry === 'object' ? text(entry.value) : ''
}

function fileTitle(value) {
  const raw = text(value).trim()
  if (!raw) return ''
  return raw.startsWith('File:') ? raw : `File:${raw}`
}

function yearOf(meta) {
  const raw = `${metaValue(meta, 'DateTimeOriginal')} ${metaValue(meta, 'DateTime')}`
  const match = raw.match(/(1[89]\d{2}|20\d{2})/)
  return match ? Number(match[1]) : undefined
}

function posterOf(info) {
  const url = text(info.thumburl) || text(info.url)
  if (!url.startsWith('https://')) return undefined
  return url
}

function sourcesOf(info) {
  const derivatives = Array.isArray(info.derivatives) ? info.derivatives : []
  const out = []
  const seen = new Set()
  for (const entry of derivatives) {
    const src = text(entry && entry.src)
    if (!src.startsWith('https://') || seen.has(src)) continue
    const match = src.match(/\.(\d{3,4})p\.(?:vp9|vp8)\.webm$/)
    if (!match) continue
    seen.add(src)
    out.push({
      id: `wm-${match[1]}p`,
      url: src,
      format: 'webm',
      label: `${match[1]}p WebM`,
      quality: `${match[1]}p`,
      provider: 'Wikimedia Commons',
    })
  }
  out.sort((a, b) => Number.parseInt(b.quality, 10) - Number.parseInt(a.quality, 10))
  if (out.length === 0) {
    const original = text(info.url)
    if (/\.webm($|\?)/i.test(original) && original.startsWith('https://')) {
      out.push({
        id: 'wm-original',
        url: original,
        format: 'webm',
        label: 'Original WebM',
        quality: 'source',
        provider: 'Wikimedia Commons',
      })
    }
  }
  return out.slice(0, 6)
}

function normalise(page) {
  const info = (page && page.videoinfo && page.videoinfo[0]) || null
  const title = text(page && page.title)
  if (!info || !title) return null
  const meta = info.extmetadata || {}
  const categories = metaValue(meta, 'Categories')
    .split('|')
    .map((value) => plain(value, 40))
    .filter(Boolean)
  return {
    externalId: title.slice(0, 200),
    title: plain(metaValue(meta, 'ObjectName'), 240) || plain(title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''), 240),
    type: categories.some((c) => /animation|cartoon/i.test(c)) ? 'anime' : 'movie',
    year: yearOf(meta),
    posterUrl: posterOf(info),
    backdropUrl: posterOf(info),
    description: plain(metaValue(meta, 'ImageDescription'), 900) || undefined,
    genres: categories.slice(0, 6),
    runtimeSeconds:
      Number.isFinite(Number(info.duration)) && Number(info.duration) > 0
        ? Math.round(Number(info.duration))
        : undefined,
    identifiers: { wikimedia: title },
    providerUrl: text(info.descriptionurl).startsWith('https://')
      ? text(info.descriptionurl)
      : `${SITE}${encodeURIComponent(title.replace(/^File:/, ''))}`,
    license: plain(metaValue(meta, 'LicenseShortName') || metaValue(meta, 'UsageTerms'), 78) || undefined,
  }
}

async function api(params) {
  const url = new URL(API)
  url.searchParams.set('action', 'query')
  url.searchParams.set('format', 'json')
  url.searchParams.set('origin', '*')
  url.searchParams.set('prop', 'videoinfo')
  url.searchParams.set('viprop', 'url|derivatives|extmetadata|size|dimensions')
  url.searchParams.set('viurlwidth', '480')
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  const response = await fetch(url.toString(), { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`Wikimedia Commons answered ${response.status}.`)
  return response.json()
}

function pagesOf(payload) {
  const pages = payload && payload.query && payload.query.pages
  if (!pages || typeof pages !== 'object') return []
  return Object.keys(pages)
    .map((key) => pages[key])
    .filter((page) => page && page.videoinfo)
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
}

async function searchVideos(search, { page = 1, limit = 24, sort } = {}) {
  const rows = Math.min(Math.max(1, Number(limit) || 24), MAX_LIMIT)
  const offset = (Math.max(1, Number(page) || 1) - 1) * rows
  const payload = await api({
    generator: 'search',
    gsrsearch: `${search} filetype:video`,
    gsrnamespace: '6',
    gsrlimit: String(rows),
    gsroffset: offset > 0 ? String(offset) : '',
    gsrsort: sort === 'newest' ? 'create_timestamp_desc' : '',
  })
  const items = pagesOf(payload).map(normalise).filter(Boolean)
  return { items, total: (payload && payload.query && payload.query.searchinfo && payload.query.searchinfo.totalhits) || items.length }
}

async function videoByTitle(value) {
  const title = fileTitle(value)
  if (!title) throw new Error('A file title is required.')
  const payload = await api({ titles: title })
  const page = pagesOf(payload)[0]
  if (!page) throw new Error('This file is no longer available on Wikimedia Commons.')
  return page
}

export default {
  async search(query, options = {}) {
    const cleaned = plain(query, 120).replace(/["\\]/g, ' ').trim()
    if (!cleaned) return { items: [] }
    return searchVideos(cleaned, { page: options.page || 1, limit: options.limit || 24 })
  },

  async browse(options = {}) {
    const category = Object.prototype.hasOwnProperty.call(CATEGORY_QUERIES, options.category)
      ? options.category
      : 'movies'
    return searchVideos(CATEGORY_QUERIES[category], {
      page: options.page || 1,
      limit: options.limit || 24,
      sort: options.sort,
    })
  },

  async details(externalId) {
    const page = await videoByTitle(externalId)
    const item = normalise(page)
    if (!item) throw new Error('This file has no playable video.')
    const info = page.videoinfo[0]
    return {
      item: {
        ...item,
        description: plain(metaValue(info.extmetadata || {}, 'ImageDescription'), 2400) || item.description,
        cast: plain(metaValue(info.extmetadata || {}, 'Artist'), 120)
          ? [{ name: plain(metaValue(info.extmetadata || {}, 'Artist'), 120), role: 'Creator' }]
          : undefined,
        sources: sourcesOf(info),
      },
    }
  },

  async sources(externalId) {
    const page = await videoByTitle(externalId)
    return { sources: sourcesOf(page.videoinfo[0]) }
  },
}
