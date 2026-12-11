import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { usePageMeta } from '@/lib/seo'
import { validateManifest } from '@/lib/manifest'
import { formatRelative } from '@/lib/format'
import { api, type RepositoryPreview } from '@/lib/api'
import type { ExtensionRecord } from '@/lib/types'
import { PageHeader } from '@/components/AppShell'
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Skeleton,
  Tabs,
  Textarea,
  useToast,
} from '@/components/ui'
import { Icon } from '@/components/Icon'

function tierLabel(ext: ExtensionRecord) {
  if (ext.tier === 'official') return { label: 'Official', tone: 'accent' as const }
  if (ext.tier === 'local') return { label: 'Local repository', tone: 'neutral' as const }
  return { label: 'Community', tone: 'neutral' as const }
}

export default function ExtensionsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useApp()
  const { push: toast } = useToast()
  const {
    extensions,
    repositories,
    loading,
    health,
    install,
    uninstall,
    toggle,
    addRepository,
    removeRepository,
    syncRepository,
    report,
    refresh,
  } = useExtensions()

  const [tab, setTab] = useState('installed')
  const [addOpen, setAddOpen] = useState(false)
  const [repoUrl, setRepoUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [addErrors, setAddErrors] = useState<string[]>([])
  const [permissionTarget, setPermissionTarget] = useState<ExtensionRecord | null>(null)
  const [accept, setAccept] = useState(false)
  const [detailTarget, setDetailTarget] = useState<ExtensionRecord | null>(null)
  const [reportTarget, setReportTarget] = useState<ExtensionRecord | null>(null)
  const [reportReason, setReportReason] = useState('broken')
  const [reportDetails, setReportDetails] = useState('')
  const [installing, setInstalling] = useState(false)
  const [preview, setPreview] = useState<RepositoryPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()

  usePageMeta({
    title: 'Extensions',
    description: 'Install and manage ReelForge extension repositories from GitHub.',
    path: '/extensions',
  })

  useEffect(() => {
    if (id) {
      const match = extensions.find((ext) => ext.id === id)
      if (match) setDetailTarget(match)
    }
  }, [id, extensions])

  const installed = useMemo(() => extensions.filter((ext) => ext.installed), [extensions])
  const catalog = useMemo(
    () => extensions.filter((ext) => !ext.installed || ext.updateAvailable),
    [extensions],
  )

  const resetAdd = () => {
    setAddOpen(false)
    setAddErrors([])
    setPreview(null)
    setRepoUrl('')
  }

  const runPreview = async (url: string) => {
    if (url.trim().length < 3) return
    if (!user) {
      toast({ title: 'Sign in to review a repository', tone: 'error' })
      navigate('/login?next=/extensions')
      return
    }
    setPreviewing(true)
    setAddErrors([])
    setPreview(null)
    try {
      const result = await api.previewRepository(url.trim())
      setPreview(result.preview)
    } catch (err) {
      setAddErrors([(err as Error).message])
    } finally {
      setPreviewing(false)
    }
  }

  // A repository URL pasted into search or a link opens the review dialog. It is
  // never installed automatically.
  useEffect(() => {
    const repo = searchParams.get('repo')
    if (!repo || !user) return
    setAddOpen(true)
    setRepoUrl(repo)
    void runPreview(repo)
    const next = new URLSearchParams(searchParams)
    next.delete('repo')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, searchParams])

  const startInstall = (ext: ExtensionRecord) => {
    if (!user) {
      toast({ title: 'Sign in to install extensions', tone: 'error' })
      navigate('/login?next=/extensions')
      return
    }
    setPermissionTarget(ext)
    setAccept(false)
  }

  const confirmInstall = async () => {
    if (!permissionTarget) return
    setInstalling(true)
    const ok = await install(permissionTarget.id)
    setInstalling(false)
    if (ok) setPermissionTarget(null)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Extensions"
        title="Sources and repositories"
        description="Extensions are untrusted third-party code. ReelForge runs each one in an isolated sandbox with a strict content policy and explicit permissions."
        actions={
          <>
            <Button variant="secondary" icon="refresh" onClick={() => void refresh()}>
              Refresh
            </Button>
            <Button
              icon="plus"
              onClick={() => {
                if (!user) {
                  toast({ title: 'Sign in to add a repository', tone: 'error' })
                  navigate('/login?next=/extensions')
                  return
                }
                setAddOpen(true)
              }}
            >
              Add repository
            </Button>
          </>
        }
      />

      <div className="rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
            <Icon name="shield" size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-fg">Sandbox policy</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
              Extensions run in an iframe with an opaque origin. They cannot read cookies, your library, or the
              application DOM. Network access is limited to the hosts declared in the manifest, and every call has a
              timeout and permission check.
            </p>
          </div>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'installed', label: 'Installed', count: installed.length },
          { id: 'catalog', label: 'Available', count: catalog.length },
          { id: 'repositories', label: 'Repositories', count: repositories.length },
        ]}
      />

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : tab === 'installed' ? (
        installed.length === 0 ? (
          <EmptyState
            icon="puzzle"
            title="No extensions installed"
            description="Install an official source (Internet Archive, Wikimedia Commons or NASA Films) to browse public-domain films. You can also add your own GitHub repository."
            action={
              <div className="flex gap-2">
                <Button onClick={() => setTab('catalog')} icon="puzzle">
                  Browse available
                </Button>
                <Button variant="secondary" onClick={() => setAddOpen(true)} icon="plus">
                  Add repository
                </Button>
              </div>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {installed.map((ext) => {
              const tier = tierLabel(ext)
              const state = health[ext.id]
              return (
                <Card key={ext.id} className="p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised text-muted">
                      {ext.iconUrl ? (
                        <img src={ext.iconUrl} alt="" className="h-10 w-10 rounded-xl object-cover" />
                      ) : (
                        <Icon name="puzzle" size={18} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[14px] font-semibold text-fg">{ext.name}</h3>
                        <Badge tone={tier.tone}>{tier.label}</Badge>
                        <Badge tone={ext.enabled ? 'ok' : 'neutral'}>{ext.enabled ? 'Enabled' : 'Disabled'}</Badge>
                        {ext.updateAvailable && <Badge tone="gold">Update to v{ext.version}</Badge>}
                        {!ext.compatible && <Badge tone="danger">Incompatible SDK</Badge>}
                        {ext.compatibility === 'metadata-only' && (
                          <Badge tone="gold">Metadata Only — No Browser .cs3 Runtime</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{ext.description}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-faint">
                        <span>v{ext.version}</span>
                        <span>{ext.author}</span>
                        <span>SDK {ext.sdkVersion}</span>
                        <span>
                          {state?.lastSuccessAt
                            ? `Last success ${formatRelative(new Date(state.lastSuccessAt).toISOString())}`
                            : 'Not called yet'}
                        </span>
                        {state?.lastError && <span className="text-danger">Last error: {state.lastError}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <IconButton
                        label={ext.enabled ? 'Disable extension' : 'Enable extension'}
                        icon={ext.enabled ? 'pause' : 'play'}
                        onClick={() => void toggle(ext.id, !ext.enabled)}
                      />
                      <IconButton label="Extension details" icon="info" onClick={() => setDetailTarget(ext)} />
                      <IconButton label="Report extension" icon="alert" onClick={() => setReportTarget(ext)} />
                      {ext.tier !== 'official' && (
                        <IconButton
                          label="Uninstall extension"
                          icon="trash"
                          className="hover:text-danger"
                          onClick={async () => {
                            if (confirm(`Uninstall ${ext.name}?`)) await uninstall(ext.id)
                          }}
                        />
                      )}
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        )
      ) : tab === 'catalog' ? (
        catalog.length === 0 ? (
          <EmptyState
            icon="compass"
            title="Nothing else available"
            description="All discovered extensions are installed. Add a GitHub repository to find more."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {catalog.map((ext) => {
              const tier = tierLabel(ext)
              const manifestCheck = validateManifest(ext.manifest)
              return (
                <Card key={ext.id} className="flex flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-[14px] font-semibold text-fg">{ext.name}</h3>
                      <Badge tone={tier.tone}>{tier.label}</Badge>
                      {ext.updateAvailable && <Badge tone="gold">Update</Badge>}
                      {ext.compatibility === 'metadata-only' && (
                        <Badge tone="gold">Metadata Only — No Browser .cs3 Runtime</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{ext.description}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {ext.capabilities.map((cap) => (
                        <Badge key={cap} tone="neutral">
                          {cap}
                        </Badge>
                      ))}
                    </div>
                    {!manifestCheck.ok && (
                      <p className="mt-2 text-[11.5px] text-danger">Manifest issue: {manifestCheck.errors[0]}</p>
                    )}
                    {ext.repositoryUrl && (
                      <a
                        href={ext.repositoryUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-2 inline-flex items-center gap-1 text-[11.5px] text-faint hover:text-fg"
                      >
                        <Icon name="external" size={12} />
                        {ext.repositoryUrl.replace('https://github.com/', '')}
                      </a>
                    )}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => startInstall(ext)}
                      disabled={!ext.compatible || ext.compatibility === 'metadata-only'}
                      title={
                        ext.compatibility === 'metadata-only'
                          ? 'Metadata only: this plugin is compiled Android code and cannot run in a browser.'
                          : undefined
                      }
                    >
                      {ext.compatibility === 'metadata-only' ? 'Metadata only' : ext.updateAvailable ? 'Update' : 'Install'}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setDetailTarget(ext)}>
                      Permissions
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>
        )
      ) : (
        <div className="space-y-2.5">
          {repositories.length === 0 && (
            <EmptyState
              icon="code"
              title="No repositories"
              description="Add a GitHub repository that contains a reelforge.json manifest at its root or under extensions/examples/."
              action={<Button onClick={() => setAddOpen(true)}>Add repository</Button>}
            />
          )}
          {repositories.map((repo) => (
            <Card key={repo.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-raised text-muted">
                <Icon name="code" size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-[13.5px] font-medium text-fg">
                    {repo.owner}/{repo.name}
                  </p>
                  <Badge tone={repo.status === 'verified' ? 'ok' : repo.status === 'invalid' ? 'danger' : 'neutral'}>
                    {repo.status}
                  </Badge>
                  {repo.ownedByUser && <Badge tone="neutral">Added by you</Badge>}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-muted">
                  {repo.error ?? repo.description ?? repo.url}
                  {repo.lastSyncedAt ? ` · synced ${formatRelative(repo.lastSyncedAt)}` : ''}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="secondary" icon="refresh" onClick={() => void syncRepository(repo.id)}>
                  Sync
                </Button>
                {repo.ownedByUser && (
                  <IconButton
                    label="Remove repository"
                    icon="trash"
                    onClick={() => {
                      if (confirm(`Remove ${repo.owner}/${repo.name} and its extensions?`)) void removeRepository(repo.id)
                    }}
                  />
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={addOpen}
        onClose={resetAdd}
        title="Review and add a repository"
        description="ReelForge reads the manifest from GitHub. Nothing is executed until you install an extension."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setAddOpen(false)
                setAddErrors([])
              }}
            >
              Cancel
            </Button>
            <Button
              variant="secondary"
              loading={previewing}
              disabled={repoUrl.trim().length < 3}
              onClick={() => void runPreview(repoUrl)}
            >
              {preview ? 'Check again' : 'Review repository'}
            </Button>
            <Button
              loading={adding}
              disabled={!preview || !preview.installable}
              onClick={async () => {
                setAdding(true)
                setAddErrors([])
                const result = await addRepository(repoUrl.trim(), true)
                setAdding(false)
                if (result) {
                  resetAdd()
                  setTab('catalog')
                } else {
                  setAddErrors(['The repository could not be added.'])
                }
              }}
            >
              Approve and add
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field
            label="GitHub repository URL"
            hint="Examples: https://github.com/owner/repo or owner/repo. The repository must be public."
          >
            <Input
              value={repoUrl}
              onChange={(event) => setRepoUrl(event.target.value)}
              placeholder="https://github.com/AzanChishiya/reelforge"
              autoFocus
            />
          </Field>
          {addErrors.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[12px] text-danger">
              {addErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}
          {preview && (
            <div className="space-y-3 rounded-lg border border-line bg-raised/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={preview.installable ? 'ok' : 'danger'}>{preview.schema}</Badge>
                <span className="text-[12px] text-muted">{preview.origin}</span>
              </div>
              <p className="text-[12px] text-fg">{preview.name}</p>
              {preview.permissions.network.length > 0 && (
                <div>
                  <p className="label mb-1">Network permissions</p>
                  <div className="flex flex-wrap gap-1">
                    {preview.permissions.network.map((host) => (
                      <Badge key={host} tone="neutral">
                        {host}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <p className="label mb-1">Extensions ({preview.extensions.length})</p>
                <ul className="max-h-56 space-y-1 overflow-auto">
                  {preview.extensions.map((ext) => (
                    <li key={ext.id} className="rounded-lg border border-line px-2.5 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-medium text-fg">{ext.name}</span>
                        <span className="text-[11px] text-faint">v{ext.version}</span>
                        <Badge tone={ext.compatibility === 'native' ? 'ok' : 'gold'}>
                          {ext.compatibility === 'native' ? 'Native' : 'Metadata Only — No Browser .cs3 Runtime'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{ext.description}</p>
                    </li>
                  ))}
                </ul>
              </div>
              {[...preview.warnings, ...preview.errors].map((message) => (
                <p key={message} className="text-[11.5px] text-danger">
                  {message}
                </p>
              ))}
              <p className="text-[11px] leading-relaxed text-faint">
                Nothing runs until you approve. Native extensions run in the sandbox with the hosts listed above.
                Imported CloudStream plugins are stored as metadata only; their compiled .cs3 files never execute
                in this browser.
              </p>
            </div>
          )}
          <p className="text-[11.5px] leading-relaxed text-faint">
            We check for reelforge.json, manifest.json or extension.json, and we also read CloudStream
            repo.json or plugins.json for metadata import. Nothing is saved until you approve.
          </p>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(permissionTarget)}
        onClose={() => setPermissionTarget(null)}
        title={permissionTarget ? `Install ${permissionTarget.name}` : 'Install'}
        description="Review what this extension can do before installing."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPermissionTarget(null)}>
              Cancel
            </Button>
            <Button disabled={!accept} loading={installing} onClick={confirmInstall}>
              Install extension
            </Button>
          </>
        }
      >
        {permissionTarget && (
          <div className="space-y-3">
            <p className="text-[12.5px] leading-relaxed text-muted">{permissionTarget.description}</p>
            <div>
              <p className="label mb-1.5">Permissions</p>
              <ul className="space-y-1 text-[12.5px] text-fg">
                {permissionTarget.permissions.map((permission) => (
                  <li key={permission} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                    <Icon name="check" size={13} className="text-accent" />
                    {permission}
                  </li>
                ))}
                {permissionTarget.permissions.length === 0 && <li className="text-muted">No permissions requested.</li>}
              </ul>
            </div>
            <div>
              <p className="label mb-1.5">Network hosts</p>
              <div className="flex flex-wrap gap-1">
                {(permissionTarget.manifest.allowedHosts ?? []).map((host) => (
                  <Badge key={host} tone="neutral">
                    {host}
                  </Badge>
                ))}
                {(permissionTarget.manifest.allowedHosts ?? []).length === 0 && (
                  <span className="text-[12px] text-muted">No network access requested.</span>
                )}
              </div>
            </div>
            <Checkbox
              id="accept-perms"
              checked={accept}
              onChange={setAccept}
              label="I understand this code is written by a third party, runs in a sandbox, and can only reach the hosts listed above."
            />
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(detailTarget)}
        onClose={() => {
          setDetailTarget(null)
          if (id) navigate('/extensions')
        }}
        title={detailTarget?.name ?? 'Extension'}
        wide
      >
        {detailTarget && (
          <div className="space-y-3 text-[12.5px]">
            <p className="leading-relaxed text-muted">{detailTarget.description}</p>
            <dl className="grid grid-cols-2 gap-2">
              {[
                ['Identifier', detailTarget.id],
                ['Version', detailTarget.version],
                ['Author', detailTarget.author],
                ['SDK', detailTarget.sdkVersion],
                ['Tier', detailTarget.tier],
                ['Status', detailTarget.status],
              ].map(([key, value]) => (
                <div key={key} className="rounded-lg border border-line px-2.5 py-1.5">
                  <dt className="text-[10.5px] uppercase tracking-wide text-faint">{key}</dt>
                  <dd className="truncate font-medium text-fg">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <p className="label mb-1.5">Capabilities</p>
              <div className="flex flex-wrap gap-1">
                {detailTarget.capabilities.map((cap) => (
                  <Badge key={cap} tone="accent">
                    {cap}
                  </Badge>
                ))}
              </div>
            </div>
            <div>
              <p className="label mb-1.5">Allowed hosts</p>
              <div className="flex flex-wrap gap-1">
                {(detailTarget.manifest.allowedHosts ?? []).map((host) => (
                  <Badge key={host} tone="neutral">
                    {host}
                  </Badge>
                ))}
              </div>
            </div>
            <details className="rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 text-[12px] font-medium text-fg">Manifest JSON</summary>
              <pre className="max-h-64 overflow-auto border-t border-line p-3 text-[11px] leading-relaxed text-muted">
                {JSON.stringify(detailTarget.manifest, null, 2)}
              </pre>
            </details>
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title={reportTarget ? `Report ${reportTarget.name}` : 'Report'}
        description="Reports are reviewed by a moderator. False reports are ignored."
        footer={
          <>
            <Button variant="secondary" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (reportTarget) await report(reportTarget.id, reportReason, reportDetails)
                setReportTarget(null)
                setReportDetails('')
              }}
            >
              Send report
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Reason">
            <select
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
            >
              <option value="broken">Broken or unreliable</option>
              <option value="misleading">Misleading metadata</option>
              <option value="copyright">Rights concern</option>
              <option value="malicious">Malicious behaviour</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Details" optional>
            <Textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={2000} />
          </Field>
        </div>
      </Dialog>
    </div>
  )
}
