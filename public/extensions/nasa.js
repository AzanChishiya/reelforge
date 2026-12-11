/**
 * ReelForge extension: NASA Image and Video Library
 * -------------------------------------------------
 * Films and clips published by NASA. Works prepared by NASA are in the public
 * domain in the United States, so they can be played and shared freely.
 *
 * Search uses the public images-api.nasa.gov endpoint, which allows browser
 * requests from any origin (`access-control-allow-origin: *`). Playback uses the
 * smaller `~mobile.mp4` rendition so a clip starts quickly.
 */

const SEARCH = 'https://images-api.nasa.gov/search'
const ASSETS = 'https://images-assets.nasa.gov'
const MAX_LIMIT = 40

function text(value) {
  if (Array.isArray(value)) return value.join(' ')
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

function assetUrl(id, suffix) {
  const encoded = encodeURIComponent(id)
  return `${ASSETS}/video/${encoded}/${encoded}~${suffix}.mp4`
}

function posterOf(item) {
  const links = Array.isArray(item && item.links) ? item.links : []
  const hrefs = links.map((link) => text(link && link.href)).filter((href) => href.startsWith('http'))
  const pick =
    hrefs.find((href) => /~medium\.jpe?g$/i.test(href)) ||
    hrefs.find((href) => /~thumb\.jpe?g$/i.test(href)) ||
    hrefs.find((href) => /\.(jpe?g|png)$/i.test(href))
  return pick ? pick.replace(/^http:/, 'https:') : undefined
}

function yearOf(value) {
  const match = text(value).match(/(1[89]\d{2}|20\d{2})/)
  return match ? Number(match[1]) : undefined
}

function normalise(item) {
  const data = (item && Array.isArray(item.data) && item.data[0]) || null
  const id = plain(data && data.nasa_id, 120)
  if (!id) return null
  const poster = posterOf(item)
  const keywords = Array.isArray(data.keywords) ? data.keywords : []
  return {
    externalId: id,
    title: plain(data.title, 240) || id,
    type: 'documentary',
    year: yearOf(data.date_created),
    posterUrl: poster,
    backdropUrl: poster,
    description: plain(data.description, 900) || undefined,
    genres: keywords.slice(0, 6).map((word) => plain(word, 40)).filter(Boolean),
    identifiers: { nasa: id },
    providerUrl: `https://images.nasa.gov/details/${encodeURIComponent(id)}`,
    license: 'Public domain (NASA)',
  }
}

async function api(params) {
  const url = new URL(SEARCH)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  url.searchParams.set('media_type', 'video')
  const response = await fetch(url.toString(), { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`NASA answered ${response.status}.`)
  return response.json()
}

function itemsOf(payload) {
  const collection = payload && payload.collection
  return collection && Array.isArray(collection.items) ? collection.items : []
}

async function runQuery(search, { page = 1, limit = 24 } = {}) {
  const rows = Math.min(Math.max(1, Number(limit) || 24), MAX_LIMIT)
  const payload = await api({
    q: search,
    page: String(Math.max(1, Number(page) || 1)),
    page_size: String(rows),
  })
  const items = itemsOf(payload).map(normalise).filter(Boolean)
  const total = Number(payload && payload.collection && payload.collection.metadata && payload.collection.metadata.total_hits)
  return { items, total: Number.isFinite(total) ? total : items.length }
}

export default {
  async search(query, options = {}) {
    const cleaned = plain(query, 120).trim()
    if (!cleaned) return { items: [] }
    return runQuery(cleaned, { page: options.page || 1, limit: options.limit || 24 })
  },

  async browse(options = {}) {
    const category = plain(options.category, 40) || 'documentaries'
    const term = category === 'animation' ? 'animation' : category === 'shorts' ? 'clip' : 'mission film'
    return runQuery(term, { page: options.page || 1, limit: options.limit || 24 })
  },

  async details(externalId) {
    const id = plain(externalId, 120).trim()
    if (!id) throw new Error('A NASA identifier is required.')
    const payload = await api({ nasa_id: id })
    const item = itemsOf(payload).map(normalise).filter(Boolean)[0]
    if (!item) throw new Error('This NASA item is no longer available.')
    return {
      item: {
        ...item,
        description: plain(itemsOf(payload)[0].data[0].description, 2400) || item.description,
        sources: [
          {
            id: 'nasa-mobile',
            url: assetUrl(id, 'mobile'),
            format: 'mp4',
            label: 'Mobile MP4',
            quality: '480p',
            provider: 'NASA',
          },
        ],
      },
    }
  },

  async sources(externalId) {
    const id = plain(externalId, 120).trim()
    if (!id) throw new Error('A NASA identifier is required.')
    return {
      sources: [
        {
          id: 'nasa-mobile',
          url: assetUrl(id, 'mobile'),
          format: 'mp4',
          label: 'Mobile MP4',
          quality: '480p',
          provider: 'NASA',
        },
      ],
    }
  },
}
