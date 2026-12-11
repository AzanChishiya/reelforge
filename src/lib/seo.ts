import { useEffect } from 'react'

interface PageMeta {
  title?: string
  description?: string
  path?: string
  noindex?: boolean
  image?: string
  type?: 'website' | 'video.movie'
  jsonLd?: Record<string, unknown>
}

const SITE = 'ReelForge'
const BASE = typeof window !== 'undefined' ? window.location.origin : 'https://reelforge-one-roan.vercel.app'

function upsertMeta(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

/** Keep document head in sync with the active route. */
export function usePageMeta(meta: PageMeta) {
  const { title, description, path, noindex, image, type, jsonLd } = meta
  useEffect(() => {
    const fullTitle = title ? `${title} · ${SITE}` : `${SITE} — Your media. Your sources. One experience.`
    document.title = fullTitle
    const desc =
      description ??
      'ReelForge is an open, extensible media discovery and playback platform for authorised and public-domain media.'
    upsertMeta('meta[name="description"]', 'name', 'description', desc)
    upsertMeta('meta[property="og:title"]', 'property', 'og:title', fullTitle)
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', desc)
    upsertMeta('meta[property="og:type"]', 'property', 'og:type', type ?? 'website')
    upsertMeta('meta[property="og:image"]', 'property', 'og:image', image ?? `${BASE}/meta/og.png`)
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle)
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', desc)
    upsertMeta('meta[name="robots"]', 'name', 'robots', noindex ? 'noindex,nofollow' : 'index,follow')
    const canonical = `${BASE}${path ?? window.location.pathname}`
    upsertLink('canonical', canonical)
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonical)

    let script: HTMLScriptElement | null = null
    if (jsonLd) {
      script = document.createElement('script')
      script.type = 'application/ld+json'
      script.id = 'rf-jsonld'
      script.textContent = JSON.stringify(jsonLd)
      document.head.querySelector('#rf-jsonld')?.remove()
      document.head.appendChild(script)
    }
    return () => {
      script?.remove()
    }
  }, [title, description, path, noindex, image, type, jsonLd])
}

export function movieJsonLd(input: {
  title: string
  year?: number
  description?: string
  poster?: string
  url: string
  provider?: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Movie',
    name: input.title,
    ...(input.year ? { datePublished: String(input.year) } : {}),
    ...(input.description ? { description: input.description.slice(0, 500) } : {}),
    ...(input.poster ? { image: input.poster } : {}),
    url: input.url,
    ...(input.provider ? { sourceOrganization: { '@type': 'Organization', name: input.provider } } : {}),
  }
}
