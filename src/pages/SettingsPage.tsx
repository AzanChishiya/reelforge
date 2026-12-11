import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { api } from '@/lib/api'
import { cacheClear, cacheSize, storageEstimate } from '@/lib/cache'
import { isStandalone, onInstallAvailability, promptInstall } from '@/lib/pwa'
import { usePageMeta } from '@/lib/seo'
import { formatRuntime } from '@/lib/format'
import { DEFAULT_SETTINGS, type UserSettings } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import { Badge, Button, Card, Dialog, Field, Select, Switch } from '@/components/ui'
import { Icon } from '@/components/Icon'

const ACCENTS: { id: UserSettings['accent']; label: string; color: string }[] = [
  { id: 'ember', label: 'Ember', color: '#E3562F' },
  { id: 'glacier', label: 'Glacier', color: '#2F8B84' },
  { id: 'gold', label: 'Gold', color: '#B28220' },
  { id: 'violet', label: 'Violet', color: '#6D58CF' },
]

function Section({
  title,
  description,
  children,
  id,
}: {
  title: string
  description?: string
  children: React.ReactNode
  id: string
}) {
  return (
    <Card className="p-5" as="section">
      <div id={id} className="scroll-mt-24">
        <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
        {description && <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">{description}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </Card>
  )
}

export default function SettingsPage() {
  const { user, settings, saveSettings, toast } = useApp()
  const { installed, refresh } = useExtensions()
  const navigate = useNavigate()
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null)
  const [cacheInfo, setCacheInfo] = useState<{ entries: number; supported: boolean } | null>(null)
  const [canInstall, setCanInstall] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  usePageMeta({ title: 'Settings', description: 'Appearance, playback, extensions and privacy settings.', path: '/settings', noindex: true })

  useEffect(() => {
    void storageEstimate().then(setStorage)
    void cacheSize().then(setCacheInfo)
    return onInstallAvailability(setCanInstall)
  }, [])

  const update = (patch: Partial<UserSettings>) => void saveSettings(patch)

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Settings"
        title="Preferences"
        description="Changes save automatically. Signed-in settings sync to your account."
        actions={
          <nav className="hidden gap-3 text-[12px] text-muted lg:flex">
            {[
              ['appearance', 'Appearance'],
              ['playback', 'Playback'],
              ['extensions', 'Extensions'],
              ['privacy', 'Privacy'],
              ['application', 'Application'],
            ].map(([anchor, label]) => (
              <a key={anchor} href={`#${anchor}`} className="hover:text-fg">
                {label}
              </a>
            ))}
          </nav>
        }
      />

      <Section id="appearance" title="Appearance" description="Themes use system preferences by default and respect reduced motion.">
        <div className="grid gap-3 sm:grid-cols-3">
          {(['light', 'dark', 'system'] as const).map((theme) => (
            <button
              key={theme}
              onClick={() => update({ theme })}
              aria-pressed={settings.theme === theme}
              className={`rounded-xl border p-3 text-left transition-colors ${
                settings.theme === theme ? 'border-accent bg-accent/5' : 'border-line hover:border-accent/30'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium capitalize text-fg">{theme}</span>
                {settings.theme === theme && <Icon name="check" size={15} className="text-accent" />}
              </div>
              <div className={`mt-2 h-10 rounded-md border border-line ${theme === 'dark' ? 'bg-ink-950' : theme === 'light' ? 'bg-paper' : 'bg-gradient-to-r from-paper to-ink-950'}`} />
            </button>
          ))}
        </div>

        <div className="mt-5">
          <p className="label mb-2">Accent colour</p>
          <div className="flex gap-2">
            {ACCENTS.map((accent) => (
              <button
                key={accent.id}
                onClick={() => update({ accent: accent.id })}
                aria-label={accent.label}
                aria-pressed={settings.accent === accent.id}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] ${
                  settings.accent === accent.id ? 'border-accent text-fg' : 'border-line text-muted hover:text-fg'
                }`}
              >
                <span className="h-3.5 w-3.5 rounded-full" style={{ background: accent.color }} />
                {accent.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <p className="label mb-2">Interface density</p>
          <div className="flex gap-2">
            {(['comfortable', 'compact'] as const).map((density) => (
              <button
                key={density}
                onClick={() => update({ density })}
                className={`rounded-lg border px-3 py-1.5 text-[12px] capitalize ${
                  settings.density === density ? 'border-accent bg-accent/5 text-fg' : 'border-line text-muted hover:text-fg'
                }`}
              >
                {density}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section id="playback" title="Playback" description="Defaults applied when a new player session starts.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default playback speed">
            <Select value={String(settings.defaultSpeed)} onChange={(event) => update({ defaultSpeed: Number(event.target.value) })}>
              {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
                <option key={speed} value={speed}>
                  {speed}×
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Preferred subtitle language" hint="Language code, for example en or de." optional>
            <input
              value={settings.preferredSubtitle ?? ''}
              onChange={(event) => update({ preferredSubtitle: event.target.value.slice(0, 12) || null })}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
              placeholder="en"
            />
          </Field>
          <Field label="Preferred audio language" hint="Used when a source offers several audio tracks." optional>
            <input
              value={settings.preferredAudio ?? ''}
              onChange={(event) => update({ preferredAudio: event.target.value.slice(0, 12) || null })}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
              placeholder="original"
            />
          </Field>
        </div>
        <div className="mt-3 divide-y divide-line">
          <Switch
            checked={settings.rememberPosition}
            onChange={(value) => update({ rememberPosition: value })}
            label="Remember playback position"
            description="Save your position every 10 seconds and when playback pauses."
          />
          <Switch
            checked={settings.autoplayNext}
            onChange={(value) => update({ autoplayNext: value })}
            label="Autoplay the next episode"
            description="Only applies when an extension provides episode metadata."
          />
        </div>
      </Section>

      <Section id="extensions" title="Extensions" description="Installed extensions and their update behaviour.">
        <Switch
          checked={settings.autoUpdateExtensions}
          onChange={(value) => update({ autoUpdateExtensions: value })}
          label="Check for extension updates automatically"
          description="Repository metadata is refreshed when you open the extensions page."
        />
        <div className="mt-2 space-y-2">
          {installed.length === 0 && <p className="text-[12.5px] text-muted">No extensions installed.</p>}
          {installed.map((ext) => (
            <div key={ext.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
              <div>
                <p className="text-[12.5px] font-medium text-fg">{ext.name}</p>
                <p className="text-[11px] text-faint">
                  v{ext.version} · {ext.capabilities.join(', ') || 'no capabilities'}
                </p>
              </div>
              <Badge tone={ext.updateAvailable ? 'gold' : 'neutral'}>{ext.updateAvailable ? 'Update ready' : 'Current'}</Badge>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon="refresh" onClick={() => void refresh()}>
            Refresh metadata
          </Button>
          <Link to="/extensions">
            <Button variant="ghost" size="sm" icon="puzzle">
              Manage extensions
            </Button>
          </Link>
        </div>
      </Section>

      <Section id="privacy" title="Privacy" description="You control what is stored. Administrators never see your viewing history.">
        <div className="divide-y divide-line">
          <Switch
            checked={settings.keepHistory}
            onChange={(value) => update({ keepHistory: value })}
            label="Save viewing history"
            description="Turning this off stops new entries and deletes existing history."
          />
          <Switch
            checked={settings.storeSearchHistory}
            onChange={(value) => update({ storeSearchHistory: value })}
            label="Save search history"
            description="Stores the last 100 searches to power suggestions."
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/api/auth/export" download>
            <Button variant="secondary" icon="download">
              Export my data
            </Button>
          </a>
          <Button
            variant="secondary"
            icon="upload"
            onClick={() => fileRef.current?.click()}
            disabled={!user}
          >
            Import watchlist
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              if (file.size > 2_000_000) {
                toast({ title: 'That file is too large', tone: 'error' })
                return
              }
              try {
                const text = await file.text()
                const parsed = JSON.parse(text) as { format?: string; watchlist?: { media?: { id?: string; title?: string } }[] }
                if (parsed.format !== 'reelforge.export' || !Array.isArray(parsed.watchlist)) {
                  throw new Error('Not a ReelForge export file.')
                }
                let imported = 0
                for (const entry of parsed.watchlist.slice(0, 300)) {
                  const media = entry.media as never
                  if (media && typeof media === 'object') {
                    await api.toggleList('watchlist', media, false)
                    imported += 1
                  }
                }
                toast({ title: `Imported ${imported} watchlist items`, tone: 'success' })
              } catch (error) {
                toast({ title: 'Import failed', description: (error as Error).message, tone: 'error' })
              }
            }}
          />
          <Link to="/account">
            <Button variant="ghost" icon="user">
              Account and deletion
            </Button>
          </Link>
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-faint">
          Imports only accept ReelForge JSON exports. Extension code is never imported through this feature.
        </p>
      </Section>

      <Section id="application" title="Application" description="Local data, keyboard shortcuts and installation.">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line p-3">
            <p className="text-[10.5px] uppercase tracking-wide text-faint">Local cache</p>
            <p className="mt-1 text-[13px] font-medium text-fg">
              {cacheInfo ? `${cacheInfo.entries} entries` : 'Checking…'}
            </p>
            <p className="text-[11px] text-muted">Public metadata only</p>
          </div>
          <div className="rounded-xl border border-line p-3">
            <p className="text-[10.5px] uppercase tracking-wide text-faint">Storage used</p>
            <p className="mt-1 text-[13px] font-medium text-fg">
              {storage ? `${(storage.usage / 1_048_576).toFixed(1)} MB` : 'Unavailable'}
            </p>
            <p className="text-[11px] text-muted">
              {storage ? `of ${(storage.quota / 1_048_576 / 1024).toFixed(1)} GB quota` : 'Browser does not report it'}
            </p>
          </div>
          <div className="rounded-xl border border-line p-3">
            <p className="text-[10.5px] uppercase tracking-wide text-faint">Installed app</p>
            <p className="mt-1 text-[13px] font-medium text-fg">{isStandalone() ? 'Standalone' : 'Browser tab'}</p>
            <p className="text-[11px] text-muted">{canInstall ? 'Install available' : 'Use browser menu to install'}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {canInstall && (
            <Button
              icon="download"
              onClick={async () => {
                const result = await promptInstall()
                if (result === 'accepted') toast({ title: 'ReelForge installed', tone: 'success' })
              }}
            >
              Install app
            </Button>
          )}
          <Button
            variant="secondary"
            icon="trash"
            onClick={async () => {
              await cacheClear()
              const info = await cacheSize()
              setCacheInfo(info)
              toast({ title: 'Cache cleared' })
            }}
          >
            Clear local cache
          </Button>
          <Button variant="secondary" icon="refresh" onClick={() => setResetOpen(true)}>
            Reset preferences
          </Button>
          <Link to="/diagnostics">
            <Button variant="ghost" icon="wave">
              Diagnostics
            </Button>
          </Link>
        </div>

        <div className="mt-5">
          <p className="label mb-2">Keyboard shortcuts</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {[
              ['⌘K / Ctrl+K', 'Command palette'],
              ['/', 'Command palette'],
              ['Space / K', 'Play or pause in the player'],
              ['J / L', 'Seek 30 seconds'],
              ['← / →', 'Seek 10 seconds'],
              ['M', 'Mute'],
              ['F', 'Fullscreen'],
              ['Esc', 'Close dialogs'],
            ].map(([keys, action]) => (
              <div key={keys} className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5 text-[12px]">
                <span className="text-muted">{action}</span>
                <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 text-[10.5px] text-fg">{keys}</kbd>
              </div>
            ))}
          </div>
        </div>

        <Field label="Interface language" hint="More translations can be added; the interface currently ships in English.">
          <Select value={settings.language} onChange={(event) => update({ language: event.target.value })}>
            <option value="en">English</option>
          </Select>
        </Field>
      </Section>

      <Dialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset preferences?"
        description="Theme, playback and privacy settings return to their defaults. Your library is not affected."
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                await saveSettings(DEFAULT_SETTINGS)
                setResetOpen(false)
                toast({ title: 'Preferences reset' })
              }}
            >
              Reset
            </Button>
          </>
        }
      />

      <p className="pb-4 text-center text-[11px] text-faint">
        ReelForge v1.0.0 · {user ? `Signed in as ${user.email}` : 'Browsing as a guest'} ·{' '}
        <button onClick={() => navigate('/developer')} className="underline-offset-2 hover:underline">
          Developer docs
        </button>{' '}
        · {formatRuntime(0) || 'MIT licensed'}
      </p>
    </div>
  )
}
