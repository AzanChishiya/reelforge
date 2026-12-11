import { useCallback, useEffect, useRef, useState } from 'react'
import { cacheGet, cacheSet } from '@/lib/cache'
import type { MediaSummary } from '@/lib/types'
import { useExtensions } from '@/contexts/ExtensionsContext'

export function useBrowse(category: string, options: { sort?: 'popular' | 'newest' } = {}) {
  const { browse, installed } = useExtensions()
  const [items, setItems] = useState<MediaSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [errors, setErrors] = useState<string[]>([])
  const [nonce, setNonce] = useState(0)
  const installedKey = installed.map((ext) => `${ext.id}@${ext.version}`).join(',')

  useEffect(() => {
    let alive = true
    setLoading(true)
    void browse(category, { sort: options.sort, limit: 24 })
      .then((result) => {
        if (!alive) return
        setItems(result.items)
        setErrors(result.errors)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [category, options.sort, browse, installedKey, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { items, loading, errors, reload }
}

export function useCachedMedia(limit = 12) {
  const [items, setItems] = useState<MediaSummary[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    const load = async () => {
      const cached = await cacheGet<MediaSummary[]>(`recent:${limit}`)
      if (cached && alive) {
        setItems(cached)
        setLoading(false)
      }
      try {
        const res = await fetch('/api/media', { credentials: 'same-origin' })
        if (!res.ok) throw new Error('skip')
        const payload = (await res.json()) as { data?: { items?: MediaSummary[] } }
        if (!alive) return
        const list = payload.data?.items ?? []
        setItems(list.slice(0, limit))
        await cacheSet(`recent:${limit}`, list.slice(0, limit), 10 * 60_000)
      } catch {
        // Guest or offline: keep whatever the cache held.
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [limit])

  return { items, loading }
}

/** Debounced value helper used by search inputs. */
export function useDebounced<T>(value: T, delay = 320): T {
  const [debounced, setDebounced] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => {
    timer.current = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer.current)
  }, [value, delay])
  return debounced
}
