import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { PublicUser, UserRole } from '../../src/lib/types.js'
import { ApiError, clearCookie, parseCookies, setCookie, type Req, type Res } from './http.js'
import { db, throwIfDbError } from './supabase.js'

export const SESSION_COOKIE = 'rf_session'
const SESSION_DAYS = 30
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEYLEN = 64

interface UserRow {
  id: string
  email: string
  username: string
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  role: UserRole
  email_verified: boolean
  created_at: string
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64'),
    hash.toString('base64'),
  ].join('$')
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, n, r, p, saltB64, hashB64] = stored.split('$')
    if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
    const salt = Buffer.from(saltB64, 'base64')
    const expected = Buffer.from(hashB64, 'base64')
    const actual = scryptSync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    })
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    role: row.role,
    emailVerified: row.email_verified,
    createdAt: row.created_at,
  }
}

export async function createSession(req: Req, res: Res, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000)
  const { error } = await db()
    .from('rf_sessions')
    .insert({
      user_id: userId,
      token_hash: hashToken(token),
      user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300),
      expires_at: expires.toISOString(),
    })
  throwIfDbError(error)
  setCookie(res, SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86_400 })
}

export async function destroySession(req: Req, res: Res): Promise<void> {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) {
    await db().from('rf_sessions').delete().eq('token_hash', hashToken(token))
  }
  clearCookie(res, SESSION_COOKIE)
}

export interface AuthContext {
  user: PublicUser
  sessionId: string
}

let lastTouch = new Map<string, number>()

export async function getAuth(req: Req): Promise<AuthContext | null> {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null
  const tokenHash = hashToken(token)
  const { data, error } = await db()
    .from('rf_sessions')
    .select('id, expires_at, last_seen_at, user:rf_users(*)')
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (error) {
    console.error('[auth] session lookup failed')
    return null
  }
  if (!data) return null
  if (new Date(data.expires_at as string).getTime() < Date.now()) {
    await db().from('rf_sessions').delete().eq('id', data.id)
    return null
  }
  const user = (data as unknown as { user: UserRow | null }).user
  if (!user) return null
  const sessionId = data.id as string
  const now = Date.now()
  const last = lastTouch.get(sessionId) ?? 0
  if (now - last > 3_600_000) {
    lastTouch.set(sessionId, now)
    if (lastTouch.size > 500) lastTouch = new Map([[sessionId, now]])
    void db().from('rf_sessions').update({ last_seen_at: new Date(now).toISOString() }).eq('id', sessionId)
  }
  return { user: toPublicUser(user), sessionId }
}

export async function requireAuth(req: Req): Promise<AuthContext> {
  const auth = await getAuth(req)
  if (!auth) throw new ApiError(401, 'unauthenticated', 'Sign in to continue.')
  return auth
}

export async function requireAdmin(req: Req): Promise<AuthContext> {
  const auth = await requireAuth(req)
  if (auth.user.role !== 'admin') {
    throw new ApiError(403, 'forbidden', 'Administrator access is required.')
  }
  return auth
}

export function requirePasswordStrength(password: string): void {
  if (password.length < 10) {
    throw new ApiError(400, 'weak_password', 'Use at least 10 characters.')
  }
  if (password.length > 200) {
    throw new ApiError(400, 'weak_password', 'Use at most 200 characters.')
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new ApiError(400, 'weak_password', 'Use at least one letter and one number.')
  }
}
