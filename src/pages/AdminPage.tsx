import { useEffect, useState } from 'react'
import { useApp } from '@/contexts/AppContext'
import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { formatRelative } from '@/lib/format'
import { PageHeader } from '@/components/AppShell'
import { Badge, Button, Card, EmptyState, Skeleton, Tabs, useToast } from '@/components/ui'
import { Icon } from '@/components/Icon'

interface Report {
  id: string
  extension_id: string
  reason: string
  details: string | null
  status: string
  created_at: string
  extension?: { name?: string; version?: string }
}

export default function AdminPage() {
  const { user } = useApp()
  const { push: toast } = useToast()
  const [tab, setTab] = useState('overview')
  const [stats, setStats] = useState<Record<string, number> | null>(null)
  const [recentEvents, setRecentEvents] = useState<{ kind: string; name: string; duration_ms: number | null; created_at: string }[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [extensions, setExtensions] = useState<{ id: string; name: string; version: string; tier: string; status: string }[]>([])
  const [events, setEvents] = useState<{ kind: string; name: string; duration_ms: number | null; created_at: string }[]>([])
  const [audit, setAudit] = useState<Record<string, unknown>[]>([])
  const [loading, setLoading] = useState(true)
  const [denied, setDenied] = useState(false)

  usePageMeta({ title: 'Administration', path: '/admin', noindex: true })

  const load = async () => {
    setLoading(true)
    try {
      const [statsData, reportsData, extensionsData, eventsData, auditData] = await Promise.all([
        api.adminStats(),
        api.adminReports(),
        api.adminExtensions(),
        api.adminEvents(),
        api.adminAudit(),
      ])
      setStats(statsData.stats)
      setRecentEvents(statsData.recentEvents)
      setReports(reportsData.reports as unknown as Report[])
      setExtensions(extensionsData.extensions as unknown as typeof extensions)
      setEvents(eventsData.events)
      setAudit(auditData.audit)
      setDenied(false)
    } catch {
      setDenied(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (user?.role === 'admin') void load()
    else setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role])

  if (!user || user.role !== 'admin' || denied) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <EmptyState
          icon="shield"
          title="Administrator access required"
          description="Administration is granted on the backend only. Ask an existing administrator to grant the role in the database."
        />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Operations"
        description="Reports, extension status and diagnostics. Viewing history is never exposed here."
        actions={
          <Button variant="secondary" icon="refresh" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'reports', label: 'Reports', count: reports.filter((r) => r.status === 'open').length },
          { id: 'extensions', label: 'Extensions', count: extensions.length },
          { id: 'events', label: 'Diagnostics' },
          { id: 'audit', label: 'Audit log' },
        ]}
      />

      {loading ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : tab === 'overview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(stats ?? {}).map(([key, value]) => (
              <Card key={key} className="p-4">
                <p className="text-[10.5px] uppercase tracking-wide text-faint">{key.replace(/([A-Z])/g, ' $1')}</p>
                <p className="mt-1 text-[22px] font-semibold tabular-nums text-fg">{value}</p>
              </Card>
            ))}
          </div>
          <Card className="p-5">
            <h2 className="text-[13.5px] font-semibold text-fg">Recent technical events</h2>
            <div className="mt-3 space-y-1.5">
              {recentEvents.map((event, index) => (
                <div key={`${event.name}-${index}`} className="flex items-center gap-2 text-[12px]">
                  <Badge tone="neutral">{event.kind}</Badge>
                  <span className="text-fg">{event.name}</span>
                  <span className="ml-auto text-faint">{formatRelative(event.created_at)}</span>
                </div>
              ))}
              {recentEvents.length === 0 && <p className="text-[12px] text-muted">No events recorded.</p>}
            </div>
          </Card>
        </div>
      ) : tab === 'reports' ? (
        <div className="space-y-2.5">
          {reports.length === 0 && <EmptyState icon="shield" title="No reports" description="User reports about extensions appear here." />}
          {reports.map((report) => (
            <Card key={report.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium text-fg">{report.extension?.name ?? report.extension_id}</p>
                    <Badge tone={report.status === 'open' ? 'gold' : 'neutral'}>{report.status}</Badge>
                    <Badge tone="danger">{report.reason}</Badge>
                  </div>
                  {report.details && <p className="mt-1 text-[12px] leading-relaxed text-muted">{report.details}</p>}
                  <p className="mt-1 text-[11px] text-faint">{formatRelative(report.created_at)}</p>
                </div>
                {report.status === 'open' && (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await api.resolveReport(report.id, 'dismissed')
                        toast({ title: 'Report dismissed' })
                        void load()
                      }}
                    >
                      Dismiss
                    </Button>
                    <Button
                      size="sm"
                      onClick={async () => {
                        await api.resolveReport(report.id, 'resolved')
                        toast({ title: 'Report resolved' })
                        void load()
                      }}
                    >
                      Resolve
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : tab === 'extensions' ? (
        <div className="space-y-2">
          {extensions.map((ext) => (
            <Card key={ext.id} className="flex flex-wrap items-center gap-3 p-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-medium text-fg">{ext.name}</p>
                  <Badge tone="neutral">v{ext.version}</Badge>
                  <Badge tone={ext.tier === 'official' ? 'accent' : 'neutral'}>{ext.tier}</Badge>
                  <Badge tone={ext.status === 'active' ? 'ok' : 'danger'}>{ext.status}</Badge>
                </div>
                <p className="font-mono text-[11px] text-faint">{ext.id}</p>
              </div>
              <Button
                size="sm"
                variant={ext.status === 'active' ? 'danger' : 'secondary'}
                onClick={async () => {
                  await api.setExtensionStatus(ext.id, ext.status === 'active' ? 'disabled' : 'active')
                  toast({ title: ext.status === 'active' ? 'Extension disabled' : 'Extension enabled' })
                  void load()
                }}
              >
                {ext.status === 'active' ? 'Disable' : 'Enable'}
              </Button>
            </Card>
          ))}
        </div>
      ) : tab === 'events' ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-[12px]">
            <thead className="border-b border-line text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">Kind</th>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Duration</th>
                <th className="px-3 py-2 font-medium">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {events.map((event, index) => (
                <tr key={`${event.name}-${index}`}>
                  <td className="px-3 py-2 text-muted">{event.kind}</td>
                  <td className="px-3 py-2 text-fg">{event.name}</td>
                  <td className="px-3 py-2 text-muted">{event.duration_ms ? `${event.duration_ms} ms` : '—'}</td>
                  <td className="px-3 py-2 text-faint">{formatRelative(event.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 && <p className="p-4 text-[12px] text-muted">No diagnostics recorded.</p>}
        </Card>
      ) : (
        <div className="space-y-2">
          {audit.length === 0 && <EmptyState icon="shield" title="No audit entries" description="Sensitive admin actions are logged here." />}
          {audit.map((entry, index) => (
            <Card key={index} className="flex items-center gap-3 p-3 text-[12px]">
              <Icon name="shield" size={14} className="text-muted" />
              <span className="font-medium text-fg">{String(entry.action)}</span>
              <span className="text-muted">{String(entry.target ?? '')}</span>
              <span className="ml-auto text-faint">{formatRelative(String(entry.created_at))}</span>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
