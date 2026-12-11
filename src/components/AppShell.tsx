import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { useExtensions } from '@/contexts/ExtensionsContext'
import { cx, initials } from '@/lib/format'
import { Icon, Logo, type IconName } from './Icon'
import { Badge, Button, Dialog, IconButton, Spinner } from './ui'
import { CommandPalette } from './CommandPalette'

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/discover', label: 'Discover', icon: 'compass' },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/history', label: 'History', icon: 'clock' },
  { to: '/extensions', label: 'Extensions', icon: 'puzzle' },
]

const MOBILE_NAV = NAV.filter((item) => !['/search'].includes(item.to)).slice(0, 5)

function NavItem({ to, label, icon, onClick }: { to: string; label: string; icon: IconName; onClick?: () => void }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onClick}
      className={({ isActive }) =>
        cx(
          'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors',
          isActive ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/70 hover:text-fg',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon name={icon} size={17} className={isActive ? 'text-accent' : 'text-faint group-hover:text-muted'} />
          {label}
        </>
      )}
    </NavLink>
  )
}

function UserMenu() {
  const { user, signOut, counts } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>
          Sign in
        </Button>
        <Button size="sm" onClick={() => navigate('/login?mode=register')}>
          Create account
        </Button>
      </div>
    )
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2.5 text-left transition-colors hover:bg-raised"
      >
        {user.avatarUrl ? (
          <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
        ) : (
          <span className="grid h-7 w-7 place-items-center rounded-full bg-accent/12 text-[11px] font-semibold text-accent">
            {initials(user.displayName ?? user.username)}
          </span>
        )}
        <span className="hidden max-w-[9rem] truncate text-[12.5px] font-medium text-fg sm:block">
          {user.displayName ?? user.username}
        </span>
        <Icon name="chevronDown" size={14} className="text-faint" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-56 animate-scale-in overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lift"
        >
          <div className="px-3 py-2">
            <p className="truncate text-[13px] font-medium text-fg">{user.displayName ?? user.username}</p>
            <p className="truncate text-[11.5px] text-muted">{user.email}</p>
          </div>
          <div className="my-1 border-t border-line" />
          {[
            { label: 'Account', to: '/account', icon: 'user' as IconName },
            { label: 'Settings', to: '/settings', icon: 'settings' as IconName },
            { label: 'Diagnostics', to: '/diagnostics', icon: 'wave' as IconName },
            ...(user.role === 'admin' ? [{ label: 'Administration', to: '/admin', icon: 'shield' as IconName }] : []),
          ].map((item) => (
            <button
              key={item.to}
              role="menuitem"
              onClick={() => {
                setOpen(false)
                navigate(item.to)
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-muted transition-colors hover:bg-raised hover:text-fg"
            >
              <Icon name={item.icon} size={15} />
              {item.label}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <button
            role="menuitem"
            onClick={async () => {
              setOpen(false)
              await signOut()
              navigate('/')
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-muted transition-colors hover:bg-raised hover:text-fg"
          >
            <Icon name="cornerUp" size={15} />
            Sign out
          </button>
          <p className="px-3 py-1.5 text-[10.5px] text-faint">{counts.extensions} extensions installed</p>
        </div>
      )}
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useApp()
  const { extensions, installed } = useExtensions()
  const [commandOpen, setCommandOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const [query, setQuery] = useState('')
  const updates = useMemo(() => extensions.filter((ext) => ext.updateAvailable).length, [extensions])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommandOpen((open) => !open)
      }
      if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault()
        setCommandOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    setCommandOpen(false)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname])

  return (
    <div className="min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:shadow-lift"
      >
        Skip to content
      </a>

      <div className="mx-auto flex min-h-dvh max-w-[1600px]">
        <aside className="sticky top-0 hidden h-dvh w-[236px] shrink-0 flex-col border-r border-line px-3 py-4 lg:flex">
          <Link to="/" className="mb-6 flex items-center px-2 py-1">
            <Logo size={30} withWordmark />
          </Link>
          <nav className="space-y-0.5" aria-label="Main">
            {NAV.map((item) => (
              <NavItem key={item.to} {...item} />
            ))}
          </nav>

          <div className="mt-6 space-y-0.5">
            <p className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">Workspace</p>
            <NavItem to="/settings" label="Settings" icon="settings" />
            <NavItem to="/developer" label="Developer" icon="code" />
            {user?.role === 'admin' && <NavItem to="/admin" label="Administration" icon="shield" />}
          </div>

          <div className="mt-auto space-y-3">
            <div className="rounded-xl border border-line bg-surface p-3">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-medium text-fg">Extensions</p>
                <Badge tone={installed.length ? 'accent' : 'neutral'}>{installed.length} active</Badge>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                {updates > 0 ? `${updates} update${updates === 1 ? '' : 's'} available.` : 'Sources are isolated and permission-checked.'}
              </p>
              <Link
                to="/extensions"
                className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
              >
                Manage
                <Icon name="arrowRight" size={12} />
              </Link>
            </div>
            <p className="px-1 text-[10.5px] leading-relaxed text-faint">
              ReelForge is a media client. It does not host or stream content it has no rights to.
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
            <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
              <Link to="/" className="lg:hidden">
                <Logo size={26} />
              </Link>
              <form
                className="relative ml-auto hidden max-w-md flex-1 sm:block lg:ml-0"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`)
                }}
                role="search"
              >
                <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search media across your sources"
                  aria-label="Search media"
                  className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-14 text-[13px] text-fg outline-none transition-colors focus:border-accent/50 focus:ring-2 focus:ring-accent/15"
                />
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-raised px-1.5 py-0.5 text-[10px] text-faint md:block">
                  ⌘K
                </kbd>
              </form>

              <div className="ml-auto flex items-center gap-1.5">
                <IconButton label="Open command palette" icon="command" onClick={() => setCommandOpen(true)} className="sm:hidden" />
                <Link
                  to="/extensions"
                  className="relative hidden h-9 w-9 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg sm:grid"
                  aria-label={`Extensions${updates ? `, ${updates} updates available` : ''}`}
                >
                  <Icon name="puzzle" size={17} />
                  {updates > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-bg" />
                  )}
                </Link>
                <UserMenu />
              </div>
            </div>
          </header>

          <main id="main" className="flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pb-12 lg:pt-8">
            {children}
          </main>

          <footer className="hidden border-t border-line px-6 py-5 text-[11.5px] text-faint sm:block">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>
                ReelForge — an open media client. Demo content comes from the Internet Archive public-domain collections.
              </p>
              <div className="flex items-center gap-4">
                <Link to="/developer" className="hover:text-fg">
                  Developer docs
                </Link>
                <Link to="/diagnostics" className="hover:text-fg">
                  Diagnostics
                </Link>
                <a href="/sitemap.xml" className="hover:text-fg">
                  Sitemap
                </a>
              </div>
            </div>
          </footer>
        </div>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        aria-label="Mobile"
      >
        <div className="grid grid-cols-5">
          {MOBILE_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cx('flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium', isActive ? 'text-accent' : 'text-muted')
              }
            >
              <Icon name={item.icon} size={19} />
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />

      <Dialog
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        title="No sources installed"
        description="Add an extension repository from GitHub to browse and play authorised media."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInstallOpen(false)}>
              Later
            </Button>
            <Button onClick={() => navigate('/extensions')}>Open extensions</Button>
          </>
        }
      />
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="label mb-1.5">{eyebrow}</p>}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function LoadingBlock({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-16 text-[13px] text-muted">
      <Spinner size={16} />
      {label}…
    </div>
  )
}
