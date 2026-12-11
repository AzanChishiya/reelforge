/**
 * ReelForge extension: Internet Archive
 * ------------------------------------
 * Public-domain feature films, classic animation and ephemeral films hosted by
 * the Internet Archive (archive.org). No API key is needed and the service
 * allows browser requests from other origins.
 *
 * Rights: every result comes from a collection the Internet Archive documents
 * as public domain or openly licensed. Each item keeps its own rights note,
 * which is returned as `license` and shown on the details page.
 */

const SEARCH_ENDPOINT = 'https://archive.org/advancedsearch.php'
const METADATA_ENDPOINT = 'https://archive.org/metadata/'
const DOWNLOAD_ENDPOINT = 'https://archive.org/download/'
const IMAGE_ENDPOINT = 'https://archive.org/services/img/'

const PUBLIC_DOMAIN_COLLECTIONS = [
  'feature_films',
  'classic_cartoons',
  'animationandcartoons',
  'prelinger',
  'short_films',
]

const CATEGORY_QUERIES = {
  movies: 'collection:(feature_films)',
  animation: 'collection:(animationandcartoons OR classic_cartoons)',
  documentaries: 'collection:(prelinger)',
  shorts: 'collection:(short_films)',
  'public-domain': `collection:(${PUBLIC_DOMAIN_COLLECTIONS.join(' OR ')})`,
}

const FIELDS = [
  'identifier',
  'title',
  'year',
  'date',
  'description',
  'subject',
  'creator',
  'runtime',
  'licenseurl',
  'rights',
  'downloads',
]

const MAX_LIMIT = 40

function text(value) {
  if (Array.isArray(value)) return value.join(' ')
  if (value === undefined || value === null) return ''
  return String(value)
}

function plain(value, max = 1200) {
  const withoutTags = text(value).replace(/<[^>]*>/g, ' ')
  return withoutTags.replace(/\s+/g, ' ').trim().slice(0, max)
}

function yearOf(doc) {
  const raw = Number(doc && doc.year)
  if (Number.isInteger(raw) && raw > 1870 && raw < 2200) return raw
  const date = text(doc && doc.date)
  const match = date.match(/(18|19|20)\d{2}/)
  return match ? Number(match[0]) : undefined
}

function normaliseDoc(doc) {
  const identifier = text(doc.identifier)
  if (!identifier) return null
  const subjects = Array.isArray(doc.subject) ? doc.subject : doc.subject ? [doc.subject] : []
  return {
    externalId: identifier,
    title: plain(doc.title, 240) || identifier,
    type: 'movie',
    year: yearOf(doc),
    posterUrl: IMAGE_ENDPOINT + encodeURIComponent(identifier),
    backdropUrl: IMAGE_ENDPOINT + encodeURIComponent(identifier),
    description: plain(doc.description, 900) || undefined,
    genres: subjects.slice(0, 6).map((s) => plain(s, 40)).filter(Boolean),
    identifiers: { archiveorg: identifier },
    providerUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    // The app validates licence text at 80 characters; longer values would make
    // the whole result fail validation.
    license: plain(doc.licenseurl || doc.rights, 78) || undefined,
  }
}

async function advancedSearch(query, { page = 1, limit = 24, sort = 'downloads desc' } = {}) {
  const params = new URLSearchParams()
  params.set('q', query)
  params.set('rows', String(Math.min(Math.max(1, limit), MAX_LIMIT)))
  params.set('page', String(Math.max(1, page)))
  params.set('output', 'json')
  FIELDS.forEach((field) => params.append('fl[]', field))
  if (sort) params.append('sort[]', sort)

  const response = await fetch(`${SEARCH_ENDPOINT}?${params.toString()}`, {
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`Internet Archive search failed (${response.status}).`)
  const payload = await response.json()
  const docs = (payload && payload.response && payload.response.docs) || []
  return {
    items: docs.map(normaliseDoc).filter(Boolean),
    total: (payload && payload.response && payload.response.numFound) || 0,
  }
}

function fileQuality(file) {
  const format = text(file.format)
  const name = text(file.name)
  if (/512kb/i.test(format)) return '512 kbps'
  if (/h\.264 ia/i.test(format)) return 'H.264'
  if (/h\.264/i.test(format)) return 'H.264'
  if (/mpeg4/i.test(format)) return 'MPEG-4'
  if (/webm/i.test(format)) return 'WebM'
  if (/ogg/i.test(format)) return 'Ogg'
  return format || (name.endsWith('.mp4') ? 'MP4' : 'File')
}

function toSource(file, identifier) {
  const name = text(file.name)
  const lower = name.toLowerCase()
  const format = lower.endsWith('.mp4') ? 'mp4' : lower.endsWith('.webm') ? 'webm' : lower.endsWith('.ogv') ? 'webm' : null
  if (!format) return null
  if (/\.(gif|png|jpg|jpeg|txt|xml|torrent)$/i.test(name)) return null
  return {
    id: `ia-${name}`,
    url: `${DOWNLOAD_ENDPOINT}${encodeURIComponent(identifier)}/${name.split('/').map(encodeURIComponent).join('/')}`,
    format,
    label: fileQuality(file),
    quality: fileQuality(file),
    provider: 'Internet Archive',
  }
}

export default {
  async search(query, options = {}) {
    const cleaned = plain(query, 120).replace(/[:()"\\]/g, ' ').trim()
    if (!cleaned) return { items: [] }
    const collection = `collection:(${PUBLIC_DOMAIN_COLLECTIONS.join(' OR ')})`
    const q = `(${cleaned}) AND mediatype:(movies) AND ${collection}`
    return advancedSearch(q, {
      page: options.page || 1,
      limit: options.limit || 24,
    })
  },

  async browse(options = {}) {
    const category = Object.prototype.hasOwnProperty.call(CATEGORY_QUERIES, options.category)
      ? options.category
      : 'movies'
    const q = `mediatype:(movies) AND ${CATEGORY_QUERIES[category]}`
    return advancedSearch(q, {
      page: options.page || 1,
      limit: options.limit || 24,
      sort: options.sort === 'newest' ? 'date desc' : 'downloads desc',
    })
  },

  async details(externalId) {
    const identifier = text(externalId).trim()
    if (!identifier) throw new Error('A media identifier is required.')
    const response = await fetch(`${METADATA_ENDPOINT}${encodeURIComponent(identifier)}`, {
      headers: { accept: 'application/json' },
    })
    if (response.status === 404) throw new Error('This item is no longer available at the Internet Archive.')
    if (!response.ok) throw new Error(`Internet Archive metadata failed (${response.status}).`)
    const payload = await response.json()
    const metadata = payload.metadata || {}
    const item = normaliseDoc({ ...metadata, identifier: metadata.identifier || identifier }) || {
      externalId: identifier,
      title: identifier,
      type: 'movie',
      genres: [],
    }
    const files = Array.isArray(payload.files) ? payload.files : []
    const sources = files
      .map((file) => toSource(file, item.externalId))
      .filter(Boolean)
      .sort((a, b) => (a.format === 'mp4' ? 0 : 1) - (b.format === 'mp4' ? 0 : 1))
      .slice(0, 8)
    const runtimeRaw = Number(text(metadata.runtime).split(':')[0])
    return {
      item: {
        ...item,
        description: plain(metadata.description, 2400) || item.description,
        runtimeSeconds: Number.isFinite(runtimeRaw) && runtimeRaw > 0 ? Math.round(runtimeRaw * 60) : undefined,
        cast: text(metadata.creator)
          ? [{ name: plain(metadata.creator, 120), role: 'Creator' }]
          : undefined,
        sources,
      },
    }
  },

  async sources(externalId) {
    const identifier = text(externalId).trim()
    if (!identifier) throw new Error('A media identifier is required.')
    const response = await fetch(`${METADATA_ENDPOINT}${encodeURIComponent(identifier)}`, {
      headers: { accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`Internet Archive metadata failed (${response.status}).`)
    const payload = await response.json()
    const files = Array.isArray(payload.files) ? payload.files : []
    const sources = files
      .map((file) => toSource(file, identifier))
      .filter(Boolean)
      // MP4 plays in every browser; WebM and Ogg are the fallbacks.
      .sort((a, b) => (a.format === 'mp4' ? 0 : 1) - (b.format === 'mp4' ? 0 : 1))
    return { sources: sources.slice(0, 8) }
  },
}
