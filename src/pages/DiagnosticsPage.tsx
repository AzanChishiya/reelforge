import { useEffect, useState } from 'react'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { useApp } from '@/contexts/AppContext'
import { cacheSize, storageEstimate } from '@/lib/cache'
import { isStandalone } from '@/lib/pwa'
import { usePageMeta } from '@/lib/seo'
import { formatRelative } from '@/lib/format'
import { PageHeader } from '@/components/AppShell'
import { Badge, Button, Card, Skeleton, useToast } from '@/components/ui'
import { Icon } from '@/components/Icon'

function canPlay(mime: string): boolean {
  const video = document.createElement('video')
  return video.canPlayType(mime) !== ''
}

export default function DiagnosticsPage() {
  const { extensions, health } = useExtensions()
  const { user, settings } = useApp()
  const { push: toast } = useToast()
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null)
  const [cache, setCache] = useState<{ entries: number; supported: boolean } | null>(null)
  const [swStatus, setSwStatus] = useState('checking')
  const [online, setOnline] = useState(navigator.onLine)
  const [generated, setGenerated] = useState<string | null>(null)

  usePageMeta({ title: 'Diagnostics', description: 'Browser compatibility and local storage diagnostics.', path: '/diagnostics', noindex: true })

  useEffect(() => {
    void storageEstimate().then(setStorage)
    void cacheSize().then(setCache)
    if (!('serviceWorker' in navigator)) {
      setSwStatus('unsupported')
    } else {
      navigator.serviceWorker
        .getRegistration()
        .then((registration) => setSwStatus(registration ? 'registered' : 'not registered'))
        .catch(() => setSwStatus('unavailable'))
    }
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  const formats = [
    ['MP4 (H.264)', 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'],
    ['WebM (VP9)', 'video/webm; codecs="vp9"'],
    ['HLS (native)', 'application/vnd.apple.mpegurl'],
    ['HLS (MSE)', 'video/mp4; codecs="avc1.42E01E"'],
    ['DASH', 'application/dash+xml'],
    ['Ogg video', 'video/ogg'],
  ] as const

  const report = {
    generatedAt: new Date().toISOString(),
    application: { version: '1.0.0', standalone: isStandalone(), language: navigator.language },
    browser: {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency,
      screen: `${screen.width}×${screen.height}`,
      devicePixelRatio: window.devicePixelRatio,
    },
    formats: Object.fromEntries(formats.map(([label, mime]) => [label, canPlay(mime)])),
    storage: { estimate: storage, cacheEntries: cache?.entries ?? 0, indexedDb: typeof indexedDB !== 'undefined' },
    pwa: { serviceWorker: swStatus, standalone: isStandalone() },
    network: { online, connection: (navigator as unknown as { connection?: { effectiveType?: string } }).connection?.effectiveType ?? 'unknown' },
    extensions: extensions.map((ext) => ({
      id: ext.id,
      version: ext.version,
      installed: ext.installed,
      enabled: ext.enabled,
      tier: ext.tier,
      compatible: ext.compatible,
      health: health[ext.id]?.state ?? 'idle',
      lastError: health[ext.id]?.lastError ?? null,
    })),
    settings: { theme: settings.theme, accent: settings.accent, density: settings.density },
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Diagnostics"
        title="Diagnostics"
        description="Inspect compatibility, storage and extension health. Reports never include tokens, cookies or private library data."
        actions={
          <>
            <Button
              variant="secondary"
              icon="download"
              onClick={() => {
                const json = JSON.stringify(report, null, 2)
                setGenerated(json)
                const blob = new Blob([json], { type: 'application/json' })
                const url = URL.createObjectURL(blob)
                const anchor = document.createElement('a')
                anchor.href = url
                anchor.download = `reelforge-diagnostics-${new Date().toISOString().slice(0, 10)}.json`
                anchor.click()
                URL.revokeObjectURL(url)
                toast({ title: 'Diagnostic report exported' })
              }}
            >
              Export report
            </Button>
            <Button variant="ghost" icon="refresh" onClick={() => window.location.reload()}>
              Re-run
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <h2 className="text-[13.5px] font-semibold text-fg">Status</h2>
          <dl className="mt-3 space-y-2 text-[12.5px]">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Network</dt>
              <dd>
                <Badge tone={online ? 'ok' : 'danger'}>{online ? 'Online' : 'Offline'}</Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Service worker</dt>
              <dd>
                <Badge tone={swStatus === 'registered' ? 'ok' : 'neutral'}>{swStatus}</Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Display mode</dt>
              <dd className="font-medium text-fg">{isStandalone() ? 'Standalone' : 'Browser'}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Signed in</dt>
              <dd className="font-medium text-fg">{user ? user.username : 'Guest'}</dd>
            </div>
          </dl>
        </Card>

        <Card className="p-5">
          <h2 className="text-[13.5px] font-semibold text-fg">Storage</h2>
          <dl className="mt-3 space-y-2 text-[12.5px]">
            <div className="flex items-center justify-between">
              <dt className="text-muted">IndexedDB</dt>
              <dd className="font-medium text-fg">{cache ? (cache.supported ? 'Available' : 'Unavailable') : '…'}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Cached entries</dt>
              <dd className="font-medium text-fg">{cache ? cache.entries : '…'}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Used</dt>
              <dd className="font-medium text-fg">{storage ? `${(storage.usage / 1_048_576).toFixed(2)} MB` : '—'}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Quota</dt>
              <dd className="font-medium text-fg">{storage ? `${(storage.quota / 1_048_576).toFixed(0)} MB` : '—'}</dd>
            </div>
          </dl>
        </Card>

        <Card className="p-5">
          <h2 className="text-[13.5px] font-semibold text-fg">Browser</h2>
          <dl className="mt-3 space-y-2 text-[12.5px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-muted">Language</dt>
              <dd className="truncate text-right font-medium text-fg">{navigator.language}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">CPU threads</dt>
              <dd className="font-medium text-fg">{navigator.hardwareConcurrency ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Screen</dt>
              <dd className="font-medium text-fg">
                {screen.width}×{screen.height}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Pixel ratio</dt>
              <dd className="font-medium text-fg">{window.devicePixelRatio.toFixed(2)}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="text-[13.5px] font-semibold text-fg">Playback format support</h2>
        <p className="mt-1 text-[12px] text-muted">Reported directly by this browser. Unsupported formats are not offered.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {formats.map(([label, mime]) => {
            const supported = canPlay(mime)
            return (
              <div key={label} className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
                <span className="text-[12px] text-fg">{label}</span>
                <Badge tone={supported ? 'ok' : 'neutral'}>
                  <Icon name={supported ? 'check' : 'x'} size={11} />
                  {supported ? 'Yes' : 'No'}
                </Badge>
              </div>
            )
          })}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-[13.5px] font-semibold text-fg">Extensions</h2>
        {extensions.length === 0 ? (
          <Skeleton className="mt-3 h-16 w-full rounded-lg" />
        ) : (
          <div className="mt-3 space-y-2">
            {extensions.map((ext) => {
              const state = health[ext.id]
              return (
                <div key={ext.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
                  <span className="text-[12.5px] font-medium text-fg">{ext.name}</span>
                  <Badge tone="neutral">v{ext.version}</Badge>
                  <Badge tone={ext.enabled && ext.installed ? 'ok' : 'neutral'}>
                    {ext.installed ? (ext.enabled ? 'enabled' : 'disabled') : 'not installed'}
                  </Badge>
                  <Badge tone={state?.state === 'error' ? 'danger' : state?.state === 'ok' ? 'ok' : 'neutral'}>
                    {state?.state ?? 'idle'}
                  </Badge>
                  <span className="text-[11px] text-faint">
                    {state?.lastSuccessAt ? `last success ${formatRelative(new Date(state.lastSuccessAt).toISOString())}` : 'no calls yet'}
                  </span>
                  {state?.lastError && <span className="w-full text-[11px] text-danger">{state.lastError}</span>}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {generated && (
        <Card className="p-5">
          <h2 className="text-[13.5px] font-semibold text-fg">Exported report</h2>
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-line bg-raised/50 p-3 text-[11px] text-muted">
            {generated}
          </pre>
        </Card>
      )}
    </div>
  )
}
