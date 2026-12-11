import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '@/contexts/AppContext'
import { ApiError } from '@/lib/api'
import { usePageMeta } from '@/lib/seo'
import { loginSchema, registerSchema, formatZodError } from '@/lib/validation'
import { Button, Card, Field, Input } from '@/components/ui'
import { Icon, Logo } from '@/components/Icon'

export default function AuthPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { signIn, signUp, user } = useApp()
  const [mode, setMode] = useState<'login' | 'register'>(params.get('mode') === 'register' ? 'register' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [pending, setPending] = useState(false)

  usePageMeta({
    title: mode === 'login' ? 'Sign in' : 'Create account',
    description: 'Sign in to sync your ReelForge watchlist, collections and playback position.',
    path: '/login',
    noindex: true,
  })

  const next = params.get('next') ?? '/'

  if (user) {
    navigate(next, { replace: true })
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErrors({})
    setFormError('')
    if (mode === 'login') {
      const parsed = loginSchema.safeParse({ email, password })
      if (!parsed.success) {
        setErrors(Object.fromEntries(formatZodError(parsed.error).map((message) => [message.split(':')[0], message.split(': ')[1] ?? message])))
        return
      }
      setPending(true)
      try {
        await signIn(parsed.data.email, parsed.data.password)
        navigate(next, { replace: true })
      } catch (error) {
        setFormError((error as ApiError).message)
      } finally {
        setPending(false)
      }
      return
    }
    const parsed = registerSchema.safeParse({ email, password, username, displayName: displayName || undefined })
    if (!parsed.success) {
      const map: Record<string, string> = {}
      parsed.error.issues.forEach((issue) => {
        const key = String(issue.path[0] ?? 'form')
        if (!map[key]) map[key] = issue.message
      })
      setErrors(map)
      return
    }
    setPending(true)
    try {
      await signUp(parsed.data)
      navigate(next, { replace: true })
    } catch (error) {
      const apiError = error as ApiError
      if (Array.isArray(apiError.details)) {
        setFormError(String((apiError.details as string[])[0]))
      } else {
        setFormError(apiError.message)
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-10 py-6 lg:grid-cols-2 lg:items-center lg:py-16">
      <div className="hidden lg:block">
        <Logo size={38} withWordmark />
        <h1 className="mt-8 text-balance text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg">
          Your media. Your sources. One experience.
        </h1>
        <p className="mt-3 max-w-md text-[14px] leading-relaxed text-muted">
          ReelForge is an open media client. Install the repositories you trust, browse public-domain and authorised
          catalogues, and keep your watchlist, collections and progress in sync.
        </p>
        <ul className="mt-8 space-y-3 text-[13px] text-muted">
          {[
            'Extensions run isolated with declared network hosts only.',
            'Your viewing history is private and never shown to administrators.',
            'Export or delete your data at any time.',
          ].map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                <Icon name="check" size={12} />
              </span>
              {line}
            </li>
          ))}
        </ul>
      </div>

      <Card className="p-6 sm:p-8">
        <div className="mb-6 flex gap-1 rounded-xl border border-line bg-raised p-1">
          <button
            onClick={() => setMode('login')}
            className={`flex-1 rounded-lg py-2 text-[13px] font-medium transition-colors ${mode === 'login' ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'}`}
          >
            Sign in
          </button>
          <button
            onClick={() => setMode('register')}
            className={`flex-1 rounded-lg py-2 text-[13px] font-medium transition-colors ${mode === 'register' ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'}`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4" noValidate>
          {mode === 'register' && (
            <>
              <Field label="Username" htmlFor="username" error={errors.username} hint="Letters, numbers and underscores.">
                <Input
                  id="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  placeholder="reelwatcher"
                  required
                />
              </Field>
              <Field label="Display name" htmlFor="displayName" optional error={errors.displayName}>
                <Input
                  id="displayName"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  autoComplete="name"
                  placeholder="How your name appears"
                />
              </Field>
            </>
          )}
          <Field label="Email" htmlFor="email" error={errors.email}>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            error={errors.password}
            hint={mode === 'register' ? 'At least 10 characters, with a letter and a number.' : undefined}
          >
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="••••••••••"
                required
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-faint hover:text-fg"
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
              </button>
            </div>
          </Field>

          {formError && (
            <p role="alert" className="rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[12.5px] text-danger">
              {formError}
            </p>
          )}

          <Button type="submit" className="w-full" size="lg" loading={pending}>
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <p className="mt-5 text-center text-[11.5px] leading-relaxed text-faint">
          {mode === 'login' ? (
            <>
              No account yet?{' '}
              <button onClick={() => setMode('register')} className="text-accent hover:underline">
                Create one
              </button>
            </>
          ) : (
            <>
              By creating an account you accept that ReelForge stores your library and playback position. Read the{' '}
              <Link to="/developer" className="text-accent hover:underline">
                documentation
              </Link>
              .
            </>
          )}
        </p>
      </Card>
    </div>
  )
}
