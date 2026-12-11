import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api, ApiError, type MeResponse } from '@/lib/api'
import { ToastContext, useToast, ToastViewport, type Toast } from '@/components/ui'
import { DEFAULT_SETTINGS, type Collection, type HistoryEntry, type LibraryMedia, type MediaSummary, type ProgressEntry, type PublicUser, type UserSettings } from '@/lib/types'

interface LibraryState {
  watchlist: LibraryMedia[]
  favourites: LibraryMedia[]
  collections: Collection[]
  progress: ProgressEntry[]
  history: HistoryEntry[]
  notes: { mediaId: string; note: string }[]
}

const EMPTY_LIBRARY: LibraryState = {
  watchlist: [],
  favourites: [],
  collections: [],
  progress: [],
  history: [],
  notes: [],
}

interface AppContextValue {
  user: PublicUser | null
  settings: UserSettings
  counts: { watchlist: number; inProgress: number; extensions: number }
  booting: boolean
  library: LibraryState
  libraryLoading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: { email: string; password: string; username: string; displayName?: string }) => Promise<void>
  signOut: () => Promise<void>
  reload: () => Promise<void>
  setUser: (user: PublicUser | null) => void
  saveSettings: (patch: Partial<UserSettings>) => Promise<void>
  refreshLibrary: () => Promise<void>
  isWatchlisted: (mediaId: string) => boolean
  isFavourite: (mediaId: string) => boolean
  toggleWatchlist: (media: MediaSummary) => Promise<boolean>
  toggleFavourite: (media: MediaSummary) => Promise<boolean>
  createCollection: (name: string, description?: string) => Promise<Collection | null>
  removeCollection: (id: string) => Promise<void>
  noteFor: (mediaId: string) => string
  saveNote: (media: MediaSummary, note: string) => Promise<void>
  progressFor: (mediaId: string) => ProgressEntry | undefined
  toast: (toast: Omit<Toast, 'id'>) => void
}

const AppContext = createContext<AppContextValue | null>(null)

const GUEST_SETTINGS_KEY = 'reelforge:settings:v1'

function loadGuestSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(GUEST_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<UserSettings>
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function applyAppearance(settings: UserSettings) {
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  root.dataset.theme = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme
  root.dataset.accent = settings.accent
  root.dataset.density = settings.density
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', root.dataset.theme === 'dark' ? '#0C0C0F' : '#FBFAF8')
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null)
  const [settings, setSettings] = useState<UserSettings>(() => loadGuestSettings())
  const [counts, setCounts] = useState({ watchlist: 0, inProgress: 0, extensions: 0 })
  const [booting, setBooting] = useState(true)
  const [library, setLibrary] = useState<LibraryState>(EMPTY_LIBRARY)
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const toast = useCallback((input: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2)
    setToasts((current) => [...current.slice(-3), { ...input, id }])
    const timer = setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id))
      timers.current.delete(id)
    }, 5200)
    timers.current.set(id, timer)
  }, [])

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
    setToasts((current) => current.filter((t) => t.id !== id))
  }, [])

  useEffect(() => {
    const map = timers.current
    return () => {
      map.forEach((timer) => clearTimeout(timer))
      map.clear()
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const data: MeResponse = await api.me()
      if (data.user) {
        setUser(data.user)
        setSettings({ ...DEFAULT_SETTINGS, ...(data.settings ?? {}) })
        setCounts(data.counts ?? { watchlist: 0, inProgress: 0, extensions: 0 })
      } else {
        setUser(null)
        setSettings(loadGuestSettings())
      }
    } catch {
      setUser(null)
    } finally {
      setBooting(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    applyAppearance(settings)
    if (settings.theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = () => applyAppearance(settings)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [settings])

  const refreshLibrary = useCallback(async () => {
    if (!user) {
      setLibrary(EMPTY_LIBRARY)
      return
    }
    setLibraryLoading(true)
    try {
      const data = await api.library()
      setLibrary({
        watchlist: data.watchlist,
        favourites: data.favourites,
        collections: data.collections,
        progress: data.progress,
        history: data.history,
        notes: data.notes,
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setUser(null)
    } finally {
      setLibraryLoading(false)
    }
  }, [user])

  useEffect(() => {
    if (user) void refreshLibrary()
    else setLibrary(EMPTY_LIBRARY)
  }, [user, refreshLibrary])

  const saveSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      const next = { ...settings, ...patch }
      setSettings(next)
      if (!user) {
        localStorage.setItem(GUEST_SETTINGS_KEY, JSON.stringify(next))
        return
      }
      try {
        const { settings: saved } = await api.updateSettings(patch)
        setSettings({ ...DEFAULT_SETTINGS, ...saved })
      } catch {
        toast({ title: 'Settings were not saved', description: 'Check your connection and try again.', tone: 'error' })
      }
    },
    [settings, user, toast],
  )

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await api.login({ email, password })
      setUser(result.user)
      setSettings({ ...DEFAULT_SETTINGS, ...result.settings })
      toast({ title: `Welcome back, ${result.user.displayName ?? result.user.username}`, tone: 'success' })
    },
    [toast],
  )

  const signUp = useCallback(
    async (input: { email: string; password: string; username: string; displayName?: string }) => {
      const result = await api.register(input)
      setUser(result.user)
      setSettings({ ...DEFAULT_SETTINGS, ...result.settings })
      toast({ title: 'Account created', description: 'Your watchlist now syncs across devices.', tone: 'success' })
    },
    [toast],
  )

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined)
    setUser(null)
    setSettings(loadGuestSettings())
    setLibrary(EMPTY_LIBRARY)
    toast({ title: 'Signed out' })
  }, [toast])

  const isWatchlisted = useCallback(
    (mediaId: string) => library.watchlist.some((entry) => entry.media.id === mediaId),
    [library.watchlist],
  )
  const isFavourite = useCallback(
    (mediaId: string) => library.favourites.some((entry) => entry.media.id === mediaId),
    [library.favourites],
  )

  const requireLogin = () => {
    if (!user) {
      toast({ title: 'Sign in to save', description: 'Create a free account to keep your library.', tone: 'error' })
      return false
    }
    return true
  }

  const toggleWatchlist = useCallback(
    async (media: MediaSummary) => {
      if (!requireLogin()) return false
      const active = library.watchlist.some((entry) => entry.media.id === media.id)
      setLibrary((current) => ({
        ...current,
        watchlist: active
          ? current.watchlist.filter((entry) => entry.media.id !== media.id)
          : [{ media, addedAt: new Date().toISOString() }, ...current.watchlist],
      }))
      try {
        await api.toggleList('watchlist', media, active)
        void api.rememberMedia(media)
        toast({ title: active ? 'Removed from watchlist' : 'Added to watchlist' })
        return !active
      } catch (error) {
        void refreshLibrary()
        toast({ title: 'Could not update the watchlist', description: (error as Error).message, tone: 'error' })
        return active
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library.watchlist, user, toast, refreshLibrary],
  )

  const toggleFavourite = useCallback(
    async (media: MediaSummary) => {
      if (!requireLogin()) return false
      const active = library.favourites.some((entry) => entry.media.id === media.id)
      setLibrary((current) => ({
        ...current,
        favourites: active
          ? current.favourites.filter((entry) => entry.media.id !== media.id)
          : [{ media, addedAt: new Date().toISOString() }, ...current.favourites],
      }))
      try {
        await api.toggleList('favourites', media, active)
        return !active
      } catch (error) {
        void refreshLibrary()
        toast({ title: 'Could not update favourites', description: (error as Error).message, tone: 'error' })
        return active
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library.favourites, user, toast, refreshLibrary],
  )

  const createCollection = useCallback(
    async (name: string, description?: string) => {
      if (!requireLogin()) return null
      try {
        const { collection } = await api.createCollection(name, description)
        setLibrary((current) => ({ ...current, collections: [...current.collections, collection] }))
        toast({ title: 'Collection created', tone: 'success' })
        return collection
      } catch (error) {
        toast({ title: 'Could not create the collection', description: (error as Error).message, tone: 'error' })
        return null
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, toast],
  )

  const removeCollection = useCallback(
    async (id: string) => {
      setLibrary((current) => ({ ...current, collections: current.collections.filter((c) => c.id !== id) }))
      try {
        await api.deleteCollection(id)
        toast({ title: 'Collection removed' })
      } catch (error) {
        void refreshLibrary()
        toast({ title: 'Could not remove the collection', description: (error as Error).message, tone: 'error' })
      }
    },
    [toast, refreshLibrary],
  )

  const noteFor = useCallback(
    (mediaId: string) => library.notes.find((n) => n.mediaId === mediaId)?.note ?? '',
    [library.notes],
  )

  const saveNote = useCallback(
    async (media: MediaSummary, note: string) => {
      if (!requireLogin()) return
      setLibrary((current) => ({
        ...current,
        notes: [...current.notes.filter((n) => n.mediaId !== media.id), { mediaId: media.id, note }],
      }))
      try {
        await api.saveNote(media, note)
        toast({ title: 'Note saved', tone: 'success' })
      } catch (error) {
        toast({ title: 'Could not save the note', description: (error as Error).message, tone: 'error' })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, toast],
  )

  const progressFor = useCallback(
    (mediaId: string) => library.progress.find((entry) => entry.mediaId === mediaId),
    [library.progress],
  )

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      settings,
      counts,
      booting,
      library,
      libraryLoading,
      signIn,
      signUp,
      signOut,
      reload: load,
      setUser,
      saveSettings,
      refreshLibrary,
      isWatchlisted,
      isFavourite,
      toggleWatchlist,
      toggleFavourite,
      createCollection,
      removeCollection,
      noteFor,
      saveNote,
      progressFor,
      toast,
    }),
    [
      user,
      settings,
      counts,
      booting,
      library,
      libraryLoading,
      signIn,
      signUp,
      signOut,
      load,
      saveSettings,
      refreshLibrary,
      isWatchlisted,
      isFavourite,
      toggleWatchlist,
      toggleFavourite,
      createCollection,
      removeCollection,
      noteFor,
      saveNote,
      progressFor,
      toast,
    ],
  )

  return (
    <ToastContext.Provider value={{ push: toast }}>
      <AppContext.Provider value={value}>
        {children}
        <ToastViewport toasts={toasts} dismiss={dismiss} />
      </AppContext.Provider>
    </ToastContext.Provider>
  )
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

export { useToast }
