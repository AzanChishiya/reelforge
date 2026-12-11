import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell, LoadingBlock } from './components/AppShell'
import { Button, EmptyState } from './components/ui'
import { useApp } from './contexts/AppContext'

const HomePage = lazy(() => import('./pages/HomePage'))
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'))
const SearchPage = lazy(() => import('./pages/SearchPage'))
const MediaPage = lazy(() => import('./pages/MediaPage'))
const PlayerPage = lazy(() => import('./pages/PlayerPage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const ExtensionsPage = lazy(() => import('./pages/ExtensionsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const AccountPage = lazy(() => import('./pages/AccountPage'))
const AuthPage = lazy(() => import('./pages/AuthPage'))
const DeveloperPage = lazy(() => import('./pages/DeveloperPage'))
const DiagnosticsPage = lazy(() => import('./pages/DiagnosticsPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[reelforge] render error', error.message, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-lg px-6 py-24">
          <EmptyState
            icon="alert"
            title="This view could not be displayed"
            description="A component failed to render. Reload the page to continue. Your library and progress are stored safely."
            action={
              <Button onClick={() => window.location.reload()} icon="refresh">
                Reload
              </Button>
            }
          />
        </div>
      )
    }
    return this.props.children
  }
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, booting } = useApp()
  const location = useLocation()
  if (booting) return <LoadingBlock label="Restoring your session" />
  if (!user) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }
  return <>{children}</>
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell>
        <Suspense fallback={<LoadingBlock />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/media/:id" element={<MediaPage />} />
            <Route path="/watch/:id" element={<PlayerPage />} />
            <Route
              path="/library"
              element={
                <RequireAuth>
                  <LibraryPage />
                </RequireAuth>
              }
            />
            <Route
              path="/history"
              element={
                <RequireAuth>
                  <HistoryPage />
                </RequireAuth>
              }
            />
            <Route path="/extensions" element={<ExtensionsPage />} />
            <Route path="/extensions/:id" element={<ExtensionsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route
              path="/account"
              element={
                <RequireAuth>
                  <AccountPage />
                </RequireAuth>
              }
            />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/developer" element={<DeveloperPage />} />
            <Route path="/diagnostics" element={<DiagnosticsPage />} />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <AdminPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AppShell>
    </ErrorBoundary>
  )
}
