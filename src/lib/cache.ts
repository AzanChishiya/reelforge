/**
 * Small IndexedDB cache for public extension metadata (browse lists, details).
 * Private user data is never stored here. Entries expire and the cache version
 * is part of the database name, so a schema bump starts clean.
 */
const DB_NAME = 'reelforge-cache-v1'
const STORE = 'entries'

interface Entry<T> {
  key: string
  value: T
  expires: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => {
      const entry = req.result as Entry<T> | undefined
      if (!entry || entry.expires < Date.now()) {
        resolve(null)
        return
      }
      resolve(entry.value)
    }
    req.onerror = () => resolve(null)
  })
}

export async function cacheSet<T>(key: string, value: T, ttlMs = 15 * 60_000): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ key, value, expires: Date.now() + ttlMs } satisfies Entry<T>)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

export async function cacheClear(): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

export async function cacheSize(): Promise<{ entries: number; supported: boolean }> {
  const db = await openDb()
  if (!db) return { entries: 0, supported: false }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).count()
    req.onsuccess = () => resolve({ entries: req.result, supported: true })
    req.onerror = () => resolve({ entries: 0, supported: false })
  })
}

/** Storage estimate for the diagnostics page. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null
  try {
    const estimate = await navigator.storage.estimate()
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 }
  } catch {
    return null
  }
}
