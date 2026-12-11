import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { api } from '@/lib/api'
import { formatClock } from '@/lib/format'
import { parseMediaId } from '@/lib/media'
import { usePageMeta } from '@/lib/seo'
import type { MediaSummary, PlaybackSource, SubtitleTrack } from '@/lib/types'
import { Button, Dialog, Spinner } from '@/components/ui'
import { Icon } from '@/components/Icon'

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

const QUALITY_RANK: Array<[RegExp, number]> = [
  [/2160|\b4k\b|uhd/i, 5],
  [/1440|\b2k\b/i, 4],
  [/1080|\bfhd\b/i, 3],
  [/720|\bhd\b/i, 2],
  [/480|\bsd\b/i, 1],
]

/** Rank 4K first, then 1080p, 720p and auto. Order is stable for equal ranks. */
function rankSources(list: PlaybackSource[]): PlaybackSource[] {
  const score = (source: PlaybackSource) => {
    const text = `${source.quality ?? ''} ${source.label ?? ''}`
    const match = QUALITY_RANK.find(([pattern]) => pattern.test(text))
    const base = match ? match[1] : 0
    return base + (source.format === 'mp4' ? 0.1 : 0)
  }
  return list
    .map((source, index) => ({ source, index, score: score(source) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.source)
}

function errorMessage(code: number | undefined): string {
  switch (code) {
    case 1:
      return 'Playback was interrupted.'
    case 2:
      return 'The network dropped while loading the video.'
    case 3:
      return 'The video could not be decoded. The file may use a format this browser does not support.'
    case 4:
      return 'This source is unavailable. It may have moved or expired. Try another source.'
    default:
      return 'The video could not be played.'
  }
}

export default function PlayerPage() {
  const params = useParams()
  const [searchParams] = useSearchParams()
  const rawId = decodeURIComponent(params.id ?? '')
  const { extensionId, externalId } = parseMediaId(rawId)
  const navigate = useNavigate()
  const { settings, user, library, refreshLibrary, toast } = useApp()
  const { details, installed } = useExtensions()

  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const hlsRef = useRef<import('hls.js').default | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>()
  const lastSave = useRef(0)
  const lastPosition = useRef(0)
  const mediaRef = useRef<MediaSummary | null>(null)
  const sourcesRef = useRef<PlaybackSource[]>([])
  const triedRef = useRef<Set<string>>(new Set())

  const [media, setMedia] = useState<MediaSummary | null>(null)
  const [sources, setSources] = useState<PlaybackSource[]>([])
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([])
  const [sourceId, setSourceId] = useState(searchParams.get('source') ?? '')
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'missing'>('loading')
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [speed, setSpeed] = useState(settings.defaultSpeed || 1)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [menu, setMenu] = useState<'none' | 'settings' | 'sources' | 'subtitles'>('none')
  const [quality, setQuality] = useState(-1)
  const [levels, setLevels] = useState<{ index: number; label: string }[]>([])
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [activeSubtitle, setActiveSubtitle] = useState('')

  const currentSource = useMemo(
    () => sources.find((source) => source.id === sourceId) ?? sources[0],
    [sources, sourceId],
  )

  usePageMeta({
    title: media ? `Watch ${media.title}` : 'Player',
    description: media?.description?.slice(0, 180),
    path: `/watch/${encodeURIComponent(rawId)}`,
    noindex: true,
  })

  /* ------------------------------------------------------------- load media */
  useEffect(() => {
    let alive = true
    if (!installed.some((ext) => ext.id === extensionId)) {
      setState('missing')
      return
    }
    setState('loading')
    void details({ id: rawId, extensionId, externalId })
      .then((result) => {
        if (!alive) return
        if (!result) {
          setState('error')
          setError('The source could not load this item.')
          return
        }
        const ranked = rankSources(result.sources ?? [])
        setMedia(result)
        mediaRef.current = result
        setSources(ranked)
        sourcesRef.current = ranked
        setSubtitles(result.subtitles ?? [])
        const requested = searchParams.get('source')
        const chosen = ranked.find((s) => s.id === requested) ?? ranked[0]
        if (chosen) triedRef.current = new Set([chosen.id])
        setSourceId(chosen?.id ?? '')
        setState(result.sources && result.sources.length > 0 ? 'ready' : 'error')
        if (!result.sources || result.sources.length === 0) {
          setError('No playable source was returned for this item.')
        }
      })
      .catch((err: Error) => {
        if (!alive) return
        setState('error')
        setError(err.message)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawId, extensionId, externalId])

  /* ------------------------------------------------------------ resume point */
  const startAt = useMemo(() => {
    const existing = library.progress.find((entry) => entry.mediaId === rawId)
    if (!existing || existing.completed) return 0
    if (existing.positionSeconds < 20) return 0
    if (existing.durationSeconds && existing.positionSeconds > existing.durationSeconds - 30) return 0
    return existing.positionSeconds
  }, [library.progress, rawId])

  /* ------------------------------------------------------------ save progress */
  const save = useCallback(
    async (completed = false) => {
      const video = videoRef.current
      const item = mediaRef.current
      if (!video || !item || !user || !settings.rememberPosition) return
      const position = Math.floor(video.currentTime)
      if (!completed && position < 5) return
      try {
        await api.saveProgress({
          media: item,
          episodeId: '',
          positionSeconds: position,
          durationSeconds: Number.isFinite(video.duration) ? Math.floor(video.duration) : null,
          completed,
        })
        lastSave.current = Date.now()
        lastPosition.current = position
      } catch {
        // Silent: progress saving must never interrupt playback.
      }
    },
    [user, settings.rememberPosition],
  )

  /* ------------------------------------------------------------ source reset */
  /** Move to the next ranked source that has not been tried yet. */
  const fallback = useCallback(() => {
    const next = sourcesRef.current.find((source) => !triedRef.current.has(source.id))
    if (!next) return false
    triedRef.current.add(next.id)
    setError('')
    setSourceId(next.id)
    return true
  }, [])

  /* ------------------------------------------------------------------ source */
  useEffect(() => {
    const video = videoRef.current
    if (!video || !currentSource) return
    setError('')
    setBuffering(true)
    let cancelled = false
    // Silent fallback: if the best source stalls for seven seconds, try the next.
    const watchdog = setTimeout(() => {
      if (cancelled) return
      if (video.readyState < 2 && fallback()) setBuffering(true)
    }, 7000)

    const attach = async () => {
      hlsRef.current?.destroy()
      hlsRef.current = null
      setLevels([])
      if (currentSource.format === 'dash') {
        setError('DASH streams are not supported in this browser build. Choose another source.')
        setBuffering(false)
        return
      }
      if (currentSource.format === 'hls') {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = currentSource.url
          return
        }
        try {
          const { default: Hls } = await import('hls.js')
          if (cancelled || !Hls.isSupported()) {
            setError('HLS playback is not supported in this browser.')
            return
          }
          const hls = new Hls({ enableWorker: true, capLevelToPlayerSize: true })
          hlsRef.current = hls
          hls.loadSource(currentSource.url)
          hls.attachMedia(video)
          hls.on(Hls.Events.LEVEL_LOADED, () => {
            setLevels(hls.levels.map((level, index) => ({ index, label: level.height ? `${level.height}p` : `Level ${index + 1}` })))
          })
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              setError('The HLS stream could not be loaded. Try another source.')
              setBuffering(false)
            }
          })
        } catch {
          setError('The HLS player failed to load.')
        }
        return
      }
      video.src = currentSource.url
    }

    void attach()
    return () => {
      cancelled = true
      clearTimeout(watchdog)
      hlsRef.current?.destroy()
      hlsRef.current = null
      // Release the decoder and the socket when the player is left.
      video.removeAttribute('src')
      video.load()
    }
  }, [currentSource, fallback])

  /* ------------------------------------------------------------------ events */
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const onPlay = () => setPlaying(true)
    const onPause = () => {
      setPlaying(false)
      void save(false)
    }
    const onTime = () => {
      setCurrentTime(video.currentTime)
      if (Date.now() - lastSave.current > 10_000 && Math.abs(video.currentTime - lastPosition.current) > 5) {
        void save(false)
      }
    }
    const onDuration = () => {
      setDuration(video.duration || 0)
      if (startAt > 0 && Math.abs(video.currentTime - startAt) > 2) {
        video.currentTime = startAt
        toast({ title: `Resumed at ${formatClock(startAt)}` })
      }
      video.playbackRate = speed
    }
    const onWaiting = () => setBuffering(true)
    const onPlaying = () => setBuffering(false)
    const onEnded = () => {
      setPlaying(false)
      void save(true)
      void refreshLibrary()
    }
    const onError = () => {
      setBuffering(false)
      if (fallback()) return
      setError(errorMessage(video.error?.code))
    }

    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('loadedmetadata', onDuration)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('canplay', onPlaying)
    video.addEventListener('ended', onEnded)
    video.addEventListener('error', onError)
    return () => {
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('loadedmetadata', onDuration)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('canplay', onPlaying)
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('error', onError)
    }
  }, [save, startAt, speed, toast, refreshLibrary, fallback])

  useEffect(() => {
    const video = videoRef.current
    if (video) video.volume = volume
  }, [volume])

  useEffect(() => {
    const video = videoRef.current
    if (video) {
      video.muted = muted
      video.playbackRate = speed
    }
  }, [muted, speed])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void save(false)
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      void save(false)
    }
  }, [save])

  /* ------------------------------------------------------------------ actions */
  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      void video.play().catch(() => setError('Your browser blocked autoplay. Press play to start.'))
    } else {
      video.pause()
    }
  }, [])

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta))
  }, [])

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current
    if (!container) return
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await container.requestFullscreen()
    } catch {
      // Fullscreen can be blocked by the browser; nothing else to do.
    }
  }, [])

  const nudgeControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false)
        setMenu('none')
      }
    }, 3200)
  }, [])

  useEffect(() => {
    nudgeControls()
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [nudgeControls, playing])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      const video = videoRef.current
      if (!video) return
      switch (event.key.toLowerCase()) {
        case ' ':
        case 'k':
          event.preventDefault()
          togglePlay()
          break
        case 'arrowright':
          event.preventDefault()
          seekBy(10)
          break
        case 'arrowleft':
          event.preventDefault()
          seekBy(-10)
          break
        case 'l':
          seekBy(30)
          break
        case 'j':
          seekBy(-30)
          break
        case 'arrowup':
          event.preventDefault()
          setVolume((v) => Math.min(1, v + 0.1))
          break
        case 'arrowdown':
          event.preventDefault()
          setVolume((v) => Math.max(0, v - 0.1))
          break
        case 'm':
          setMuted((m) => !m)
          break
        case 'f':
          void toggleFullscreen()
          break
        default:
          break
      }
      nudgeControls()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, seekBy, toggleFullscreen, nudgeControls])

  if (state === 'missing') {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-[20px] font-semibold text-fg">This source is not installed</h1>
        <p className="mt-2 text-[13.5px] text-muted">Install or enable the extension to play this item.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => navigate('/extensions')}>Open extensions</Button>
          <Button variant="secondary" onClick={() => navigate('/discover')}>
            Discover
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="-mx-4 -mt-6 sm:-mx-6 lg:-mt-8">
      <div className="relative bg-black" ref={containerRef}>
        <div
          className="relative mx-auto aspect-video w-full max-w-[1500px]"
          onMouseMove={nudgeControls}
          onTouchStart={nudgeControls}
        >
          <video
            ref={videoRef}
            className="h-full w-full bg-black"
            playsInline
            preload="metadata"
            onClick={togglePlay}
            onDoubleClick={() => void toggleFullscreen()}
            aria-label={media ? `Player: ${media.title}` : 'Media player'}
          >
            {activeSubtitle &&
              subtitles
                .filter((track) => track.id === activeSubtitle && track.format === 'vtt')
                .map((track) => (
                  <track key={track.id} kind="subtitles" src={track.url} srcLang={track.language} label={track.label} default />
                ))}
          </video>

          {(buffering || state === 'loading') && !error && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/20">
              <Spinner size={34} />
            </div>
          )}

          {error && (
            <div className="absolute inset-0 grid place-items-center bg-black/80 px-6 text-center">
              <div className="max-w-md">
                <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white">
                  <Icon name="alert" size={20} />
                </span>
                <p className="text-[15px] font-medium text-white">Playback problem</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-white/70">{error}</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => navigate(-1)}>
                    Go back
                  </Button>
                  {sources.length > 1 && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const next = sources.find((source) => source.id !== sourceId)
                        if (next) {
                          setSourceId(next.id)
                          setError('')
                        }
                      }}
                    >
                      Try another source
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}

          {!playing && !error && state === 'ready' && (
            <button
              onClick={togglePlay}
              className="absolute inset-0 grid place-items-center"
              aria-label="Play"
            >
              <span className="grid h-16 w-16 place-items-center rounded-full bg-white/95 text-ink-950 shadow-2xl transition-transform hover:scale-105">
                <Icon name="play" size={26} filled />
              </span>
            </button>
          )}

          <div
            className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-3 pt-10 transition-opacity duration-300 sm:px-5 ${
              controlsVisible || !playing ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={currentTime}
              onChange={(event) => {
                const video = videoRef.current
                if (video) video.currentTime = Number(event.target.value)
                setCurrentTime(Number(event.target.value))
              }}
              aria-label="Seek"
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/25 accent-[rgb(var(--c-accent))] [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
              style={{
                backgroundImage: `linear-gradient(to right, rgb(var(--c-accent)) ${duration ? (currentTime / duration) * 100 : 0}%, rgba(255,255,255,0.25) ${duration ? (currentTime / duration) * 100 : 0}%)`,
              }}
            />
            <div className="mt-2 flex items-center gap-1.5 text-white sm:gap-2">
              <button onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15">
                <Icon name={playing ? 'pause' : 'play'} size={18} filled={!playing} />
              </button>
              <button onClick={() => seekBy(-10)} aria-label="Back 10 seconds" className="grid h-9 w-9 place-items-center rounded-lg text-xs hover:bg-white/15">
                <span className="text-[10px] font-semibold">10</span>
              </button>
              <button onClick={() => seekBy(10)} aria-label="Forward 10 seconds" className="grid h-9 w-9 place-items-center rounded-lg text-xs hover:bg-white/15">
                <span className="text-[10px] font-semibold">10</span>
              </button>
              <div className="group flex items-center gap-1.5">
                <button onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15">
                  <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={18} />
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(event) => {
                    setVolume(Number(event.target.value))
                    setMuted(Number(event.target.value) === 0)
                  }}
                  aria-label="Volume"
                  className="hidden w-20 cursor-pointer accent-[rgb(var(--c-accent))] sm:block"
                />
              </div>
              <span className="ml-1 text-[11.5px] tabular-nums text-white/80">
                {formatClock(currentTime)} / {duration ? formatClock(duration) : '--:--'}
              </span>

              <div className="ml-auto flex items-center gap-1">
                <div className="relative">
                  <button
                    onClick={() => setMenu(menu === 'settings' ? 'none' : 'settings')}
                    aria-label="Playback settings"
                    aria-expanded={menu === 'settings'}
                    className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15"
                  >
                    <Icon name="settings" size={17} />
                  </button>
                  {menu === 'settings' && (
                    <div className="absolute bottom-full right-0 mb-2 w-56 rounded-xl border border-white/10 bg-ink-950/95 p-2 text-white shadow-2xl backdrop-blur">
                      <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-white/50">Speed</p>
                      <div className="flex flex-wrap gap-1 px-1">
                        {SPEEDS.map((value) => (
                          <button
                            key={value}
                            onClick={() => setSpeed(value)}
                            className={`rounded-md px-2 py-1 text-[11.5px] ${speed === value ? 'bg-white text-ink-950' : 'bg-white/10 hover:bg-white/20'}`}
                          >
                            {value}×
                          </button>
                        ))}
                      </div>
                      {levels.length > 0 && (
                        <>
                          <p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-white/50">Quality</p>
                          <button
                            onClick={() => {
                              setQuality(-1)
                              if (hlsRef.current) hlsRef.current.currentLevel = -1
                            }}
                            className={`block w-full rounded-md px-2 py-1 text-left text-[12px] ${quality === -1 ? 'bg-white/15' : 'hover:bg-white/10'}`}
                          >
                            Auto
                          </button>
                          {levels.map((level) => (
                            <button
                              key={level.index}
                              onClick={() => {
                                setQuality(level.index)
                                if (hlsRef.current) hlsRef.current.currentLevel = level.index
                              }}
                              className={`block w-full rounded-md px-2 py-1 text-left text-[12px] ${quality === level.index ? 'bg-white/15' : 'hover:bg-white/10'}`}
                            >
                              {level.label}
                            </button>
                          ))}
                        </>
                      )}
                      {subtitles.length > 0 && (
                        <>
                          <p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-white/50">Subtitles</p>
                          <button
                            onClick={() => setActiveSubtitle('')}
                            className={`block w-full rounded-md px-2 py-1 text-left text-[12px] ${!activeSubtitle ? 'bg-white/15' : 'hover:bg-white/10'}`}
                          >
                            Off
                          </button>
                          {subtitles.map((track) => (
                            <button
                              key={track.id}
                              onClick={() => setActiveSubtitle(track.id)}
                              className={`block w-full rounded-md px-2 py-1 text-left text-[12px] ${activeSubtitle === track.id ? 'bg-white/15' : 'hover:bg-white/10'}`}
                            >
                              {track.label}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setShortcutsOpen(true)}
                  aria-label="Keyboard shortcuts"
                  className="hidden h-9 w-9 place-items-center rounded-lg hover:bg-white/15 sm:grid"
                >
                  <Icon name="command" size={17} />
                </button>
                <button
                  onClick={() => {
                    const video = videoRef.current
                    if (video && document.pictureInPictureEnabled) {
                      void (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(() => undefined)
                    }
                  }}
                  aria-label="Picture in picture"
                  className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15"
                >
                  <Icon name="pip" size={17} />
                </button>
                <button onClick={() => void toggleFullscreen()} aria-label="Fullscreen" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15">
                  <Icon name="fullscreen" size={17} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1500px] px-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Link to={`/media/${encodeURIComponent(rawId)}`} className="text-[12px] text-faint hover:text-fg">
              ← Back to details
            </Link>
            <h1 className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-fg">{media?.title ?? 'Loading'}</h1>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {media?.year ? `${media.year} · ` : ''}
              {currentSource ? `${currentSource.provider} · ${currentSource.format.toUpperCase()}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sources.length > 1 && (
              <select
                value={sourceId}
                onChange={(event) => setSourceId(event.target.value)}
                aria-label="Choose source"
                className="h-9 rounded-lg border border-line bg-surface px-2 text-[12.5px] text-fg"
              >
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.label} · {source.format}
                  </option>
                ))}
              </select>
            )}
            <Button variant="secondary" size="sm" onClick={() => void save(false)} icon="check">
              Save position
            </Button>
          </div>
        </div>

        {!user && (
          <p className="mt-4 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] text-muted">
            You are signed out. Playback position is only saved for signed-in accounts.{' '}
            <Link to="/login" className="text-accent hover:underline">
              Sign in
            </Link>
          </p>
        )}

        {media?.description && (
          <p className="mt-4 max-w-3xl whitespace-pre-line text-[13.5px] leading-relaxed text-muted">{media.description}</p>
        )}
      </div>

      <Dialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard shortcuts"
        description="These work while the player is open."
      >
        <dl className="grid grid-cols-1 gap-2 text-[13px] sm:grid-cols-2">
          {[
            ['Space / K', 'Play or pause'],
            ['← / J', 'Back 10s / 30s'],
            ['→ / L', 'Forward 10s / 30s'],
            ['↑ / ↓', 'Volume'],
            ['M', 'Mute'],
            ['F', 'Fullscreen'],
            ['⌘K / Ctrl+K', 'Command palette'],
          ].map(([key, action]) => (
            <div key={key} className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5">
              <dt className="text-muted">{action}</dt>
              <dd>
                <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] text-fg">{key}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </div>
  )
}
