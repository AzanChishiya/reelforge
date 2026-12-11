import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { formatDate, formatRelative } from '@/lib/format'
import { PageHeader } from '@/components/AppShell'
import { Badge, Button, Card, Dialog, Field, Input, Skeleton, Textarea, useToast } from '@/components/ui'
import { Icon } from '@/components/Icon'

interface SessionRow {
  id: string
  userAgent: string
  createdAt: string
  lastSeenAt: string
  current: boolean
}

export default function AccountPage() {
  const { user, setUser, signOut } = useApp()
  const { push: toast } = useToast()
  const navigate = useNavigate()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [username, setUsername] = useState(user?.username ?? '')
  const [bio, setBio] = useState(user?.bio ?? '')
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '')
  const [savingProfile, setSavingProfile] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [changing, setChanging] = useState(false)
  const [sessions, setSessions] = useState<SessionRow[] | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)

  usePageMeta({ title: 'Account', description: 'Manage your ReelForge account.', path: '/account', noindex: true })

  useEffect(() => {
    void api
      .sessions()
      .then((data) => setSessions(data.sessions))
      .catch(() => setSessions([]))
  }, [])

  if (!user) return null

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Account" title="Your profile" description={`Member since ${formatDate(user.createdAt)}.`} />

      <Card className="p-5">
        <div className="flex items-center gap-4">
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <span className="grid h-14 w-14 place-items-center rounded-full bg-accent/10 text-[18px] font-semibold text-accent">
              {(user.displayName ?? user.username).slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <p className="text-[15px] font-semibold text-fg">{user.displayName ?? user.username}</p>
            <p className="text-[12.5px] text-muted">@{user.username}</p>
            <div className="mt-1 flex gap-1.5">
              <Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>
              <Badge tone={user.emailVerified ? 'ok' : 'neutral'}>
                {user.emailVerified ? 'Email verified' : 'Email not verified'}
              </Badge>
            </div>
          </div>
        </div>
        {!user.emailVerified && (
          <p className="mt-3 rounded-lg border border-line bg-raised px-3 py-2 text-[11.5px] leading-relaxed text-muted">
            Email verification and password reset need an outgoing mail provider, which is not configured for this
            deployment. Credentials are still protected with scrypt password hashing.
          </p>
        )}
      </Card>

      <Card className="p-5" as="section">
        <h2 className="text-[15px] font-semibold text-fg">Profile</h2>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault()
            setSavingProfile(true)
            try {
              const { user: updated } = await api.updateProfile({
                displayName: displayName.trim() || null,
                username: username.trim(),
                bio: bio.trim() || null,
                avatarUrl: avatarUrl.trim() || null,
              })
              setUser(updated)
              toast({ title: 'Profile saved', tone: 'success' })
            } catch (error) {
              toast({ title: 'Could not save the profile', description: (error as Error).message, tone: 'error' })
            } finally {
              setSavingProfile(false)
            }
          }}
        >
          <Field label="Display name">
            <Input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={60} />
          </Field>
          <Field label="Username" hint="Letters, numbers and underscores.">
            <Input value={username} onChange={(event) => setUsername(event.target.value)} maxLength={24} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Avatar URL" optional hint="Must be an https image URL.">
              <Input value={avatarUrl} onChange={(event) => setAvatarUrl(event.target.value)} placeholder="https://…" />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Bio" optional>
              <Textarea value={bio} onChange={(event) => setBio(event.target.value)} maxLength={400} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" loading={savingProfile}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5" as="section">
        <h2 className="text-[15px] font-semibold text-fg">Password</h2>
        <p className="mt-1 text-[12.5px] text-muted">Changing the password signs out every other session.</p>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault()
            setChanging(true)
            try {
              await api.changePassword({ currentPassword, newPassword })
              setCurrentPassword('')
              setNewPassword('')
              toast({ title: 'Password changed', tone: 'success' })
              const data = await api.sessions()
              setSessions(data.sessions)
            } catch (error) {
              toast({ title: 'Could not change the password', description: (error as Error).message, tone: 'error' })
            } finally {
              setChanging(false)
            }
          }}
        >
          <Field label="Current password">
            <Input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label="New password" hint="At least 10 characters with a letter and a number.">
            <Input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" variant="secondary" loading={changing}>
              Change password
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5" as="section">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">Active sessions</h2>
            <p className="mt-1 text-[12.5px] text-muted">Sessions expire after 30 days.</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              await api.revokeOtherSessions()
              const data = await api.sessions()
              setSessions(data.sessions)
              toast({ title: 'Other sessions signed out' })
            }}
          >
            Sign out others
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {sessions === null && <Skeleton className="h-14 w-full rounded-lg" />}
          {sessions?.map((session) => (
            <div key={session.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-medium text-fg">
                  {session.current ? 'This device' : session.userAgent || 'Unknown device'}
                </p>
                <p className="text-[11px] text-faint">
                  Last seen {formatRelative(session.lastSeenAt)} · started {formatDate(session.createdAt)}
                </p>
              </div>
              {session.current && <Badge tone="ok">Current</Badge>}
            </div>
          ))}
          {sessions?.length === 0 && <p className="text-[12.5px] text-muted">No sessions recorded.</p>}
        </div>
      </Card>

      <Card className="border-danger/30 p-5" as="section">
        <h2 className="text-[15px] font-semibold text-danger">Delete account</h2>
        <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted">
          Deleting removes your profile, library, history and progress permanently. Export your data first if you want a
          copy.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/api/auth/export" download>
            <Button variant="secondary" icon="download">
              Export first
            </Button>
          </a>
          <Button variant="danger" icon="trash" onClick={() => setDeleteOpen(true)}>
            Delete account
          </Button>
        </div>
      </Card>

      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete your account"
        description="This cannot be undone. Sessions, library and history are removed immediately."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              disabled={deleteConfirm !== 'DELETE' || deletePassword.length === 0}
              onClick={async () => {
                setDeleting(true)
                try {
                  await api.deleteAccount(deletePassword)
                  setUser(null)
                  toast({ title: 'Account deleted' })
                  navigate('/')
                } catch (error) {
                  toast({ title: 'Deletion failed', description: (error as Error).message, tone: 'error' })
                } finally {
                  setDeleting(false)
                }
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Password">
            <Input type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
          </Field>
          <Field label="Type DELETE to confirm">
            <Input value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder="DELETE" />
          </Field>
        </div>
      </Dialog>

      <button
        onClick={async () => {
          await signOut()
          navigate('/')
        }}
        className="mx-auto flex items-center gap-1.5 text-[12px] text-muted hover:text-fg"
      >
        <Icon name="cornerUp" size={13} />
        Sign out
      </button>
    </div>
  )
}
