/**
 * Bounded TTL + LRU cache.
 *
 * The serverless functions are short lived, but a single instance still serves
 * bursts of requests. This cache has a hard entry cap and a per-entry TTL so
 * memory use stays flat, and in-flight deduplication so ten simultaneous
 * requests for the same key cause one upstream call.
 */

export interface CacheOptions {
  maxEntries: number
  ttlMs: number
}

interface Entry {
  value: unknown
  expires: number
}

export class BoundedCache {
  private readonly store = new Map<string, Entry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private readonly options: CacheOptions

  constructor(options: CacheOptions) {
    this.options = options
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (entry.expires <= Date.now()) {
      this.store.delete(key)
      return undefined
    }
    // Touch the entry so the least recently used one is evicted first.
    this.store.delete(key)
    this.store.set(key, entry)
    return entry.value as T
  }

  set(key: string, value: unknown, ttlMs = this.options.ttlMs): void {
    if (this.store.size >= this.options.maxEntries) {
      const oldest = this.store.keys().next()
      if (!oldest.done) this.store.delete(oldest.value)
    }
    this.store.set(key, { value, expires: Date.now() + Math.min(ttlMs, this.options.ttlMs) })
  }

  /** Return a cached value, or run `factory` once for concurrent callers. */
  async remember<T>(key: string, factory: () => Promise<T>, ttlMs?: number): Promise<T> {
    const cached = this.get<T>(key)
    if (cached !== undefined) return cached
    const pending = this.inflight.get(key)
    if (pending) return pending as Promise<T>
    const promise = factory()
      .then((value) => {
        this.set(key, value, ttlMs)
        return value
      })
      .finally(() => {
        this.inflight.delete(key)
      })
    this.inflight.set(key, promise)
    return promise
  }

  delete(key: string): void {
    this.store.delete(key)
  }

  clear(): void {
    this.store.clear()
    this.inflight.clear()
  }

  get size(): number {
    return this.store.size
  }
}

/** Shared process-wide caches. Counts are small on purpose. */
export const catalogCache = new BoundedCache({ maxEntries: 200, ttlMs: 5 * 60_000 })
export const metadataCache = new BoundedCache({ maxEntries: 300, ttlMs: 10 * 60_000 })
export const proxyCache = new BoundedCache({ maxEntries: 100, ttlMs: 60_000 })
