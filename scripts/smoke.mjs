/**
 * End-to-end smoke test against a running ReelForge instance.
 *
 *   BASE_URL=http://localhost:3000 node scripts/smoke.mjs
 *
 * It creates a throwaway account, exercises the main API journeys, and prints a
 * pass/fail line for each check. It never writes to production data beyond the
 * test account it creates.
 */
const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '')
const stamp = Date.now().toString(36)
const email = `smoke.${stamp}@reelforge.test`
const password = 'SmokeTest12345'
const username = `smoke_${stamp}`.slice(0, 24)

let cookie = ''
const results = []

function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function call(path, { method = 'GET', body, headers = {}, csrf = true } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(csrf && method !== 'GET' ? { 'x-reelforge-csrf': '1' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = { raw: text.slice(0, 200) }
  }
  return { status: res.status, json, headers: res.headers }
}

const run = async () => {
  const guest = await call('/api/auth/me')
  record('guest /api/auth/me returns null user', guest.status === 200 && guest.json?.data?.user === null)

  const register = await call('/api/auth/register', {
    method: 'POST',
    body: { email, password, username, displayName: 'Smoke Test' },
  })
  record('register creates an account and session', register.status === 200 && Boolean(register.json?.data?.user?.id), `status ${register.status}`)
  if (register.status !== 200) {
    console.error(JSON.stringify(register.json).slice(0, 500))
    process.exit(1)
  }

  const me = await call('/api/auth/me')
  record(
    'session restores the signed-in user',
    me.json?.data?.user?.email === email && me.json?.data?.settings?.theme !== undefined,
  )

  const duplicate = await call('/api/auth/register', { method: 'POST', body: { email, password, username, displayName: 'x' } })
  record('duplicate registration is rejected', duplicate.status === 409)

  const noCsrf = await call('/api/auth/logout', { method: 'POST', body: {}, csrf: false })
  record('mutations without the CSRF header are rejected', noCsrf.status === 403)

  const list = await call('/api/extensions/list')
  const extensions = list.json?.data?.extensions ?? []
  const official = extensions.find((ext) => ext.tier === 'official')
  record('official extension is auto-installed', Boolean(official?.installed), official?.id ?? 'missing')

  const source = await call(`/api/extensions/source?extensionId=${encodeURIComponent(official?.id ?? '')}`)
  record('extension source URL is resolved', source.status === 200 && Boolean(source.json?.data?.url))

  const sandbox = await fetch(`${BASE}/api/extensions/sandbox?extensionId=${encodeURIComponent(official?.id ?? '')}`, {
    headers: { cookie },
  })
  const csp = sandbox.headers.get('content-security-policy') ?? ''
  record(
    'sandbox document ships a restricted CSP',
    sandbox.status === 200 && csp.includes("default-src 'none'") && csp.includes('archive.org'),
  )

  const media = {
    extensionId: official.id,
    externalId: 'shadow_strikes',
    type: 'movie',
    title: 'The Shadow Strikes',
    year: 1937,
    posterUrl: 'https://archive.org/services/img/shadow_strikes',
    description: 'Public-domain crime film from the Internet Archive feature films collection.',
    genres: ['Mystery'],
  }

  const watchlist = await call('/api/library/watchlist', { method: 'POST', body: { mediaId: `${media.extensionId}:${media.externalId}`, media } })
  record('watchlist add stores media metadata', watchlist.status === 200 && watchlist.json?.data?.active === true)

  const summary = await call('/api/library/summary')
  record(
    'library summary returns the saved item',
    (summary.json?.data?.watchlist ?? []).length === 1 && summary.json.data.watchlist[0].media.title === 'The Shadow Strikes',
  )

  const progress = await call('/api/progress', {
    method: 'POST',
    body: { media, episodeId: '', positionSeconds: 125, durationSeconds: 3600, completed: false },
  })
  record('playback progress is saved', progress.status === 200)

  const progressRead = await call('/api/progress')
  record(
    'progress is readable with media metadata',
    (progressRead.json?.data?.progress ?? [])[0]?.positionSeconds === 125 &&
      Boolean(progressRead.json.data.progress[0].media?.title),
  )

  const history = await call('/api/history')
  record('history records the playback session', (history.json?.data?.history ?? []).length >= 1)

  const search = await call('/api/search?q=shadow')
  record('search finds cached metadata', (search.json?.data?.cached ?? []).length >= 1)

  const collection = await call('/api/library/collections', { method: 'POST', body: { name: `Smoke ${stamp}` } })
  const collectionId = collection.json?.data?.collection?.id
  record('collection can be created', collection.status === 200 && Boolean(collectionId))

  if (collectionId) {
    const add = await call('/api/library/collection-items', {
      method: 'POST',
      body: { collectionId, mediaId: `${media.extensionId}:${media.externalId}`, media },
    })
    record('item can be added to a collection', add.status === 200)
    const items = await call(`/api/library/collection-items?collectionId=${collectionId}`)
    record('collection items are returned', (items.json?.data?.items ?? []).length === 1)
  }

  const settings = await call('/api/auth/settings', { method: 'POST', body: { theme: 'dark', accent: 'glacier' } })
  record('settings update persists', settings.json?.data?.settings?.theme === 'dark')

  // Any https host may now be inspected, but a non-ReelForge file must never be
  // installed and must produce a clear error.
  const badRepo = await call('/api/extensions/repositories', { method: 'POST', body: { url: 'https://gitlab.com/foo/bar' } })
  record(
    'non-ReelForge repository is rejected',
    badRepo.status >= 400 && !badRepo.json?.data?.repositoryId,
    `status ${badRepo.status}`,
  )

  const previewNoSession = await fetch(`${BASE}/api/extensions/preview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-reelforge-csrf': '1' },
    body: JSON.stringify({ url: 'https://github.com/AzanChishiya/reelforge' }),
  })
  record('repository preview requires a session', previewNoSession.status === 401)

  const health = await call('/api/health')
  record(
    'public health returns only a status',
    health.status === 200 && Object.keys(health.json ?? {}).join(',') === 'status',
    JSON.stringify(health.json).slice(0, 80),
  )

  const diagnostics = await call('/api/admin/diagnostics')
  record('diagnostics reject a normal user', diagnostics.status === 403 || diagnostics.status === 401)

  const proxyBad = await call('/api/media/proxy?token=abc')
  record('media proxy rejects a bad token', proxyBad.status === 400 || proxyBad.status === 503, `status ${proxyBad.status}`)

  const missingRepo = await call('/api/extensions/repositories', {
    method: 'POST',
    body: { url: 'https://github.com/AzanChishiya/does-not-exist-reelforge' },
  })
  record('missing GitHub repository returns 404', missingRepo.status === 404)

  const repo = await call('/api/extensions/repositories', {
    method: 'POST',
    body: { url: process.env.OFFICIAL_REPO_URL ?? 'https://github.com/AzanChishiya/reelforge' },
  })
  record(
    'official repository validates and discovers the example extension',
    repo.status === 200 && (repo.json?.data?.discovered ?? 0) >= 1,
    JSON.stringify(repo.json?.data?.errors ?? []).slice(0, 200),
  )

  const exportRes = await call('/api/auth/export')
  record('data export returns a ReelForge document', exportRes.json?.format === 'reelforge.export')

  const admin = await call('/api/admin/stats')
  record('admin endpoints reject normal users', admin.status === 403)

  const logout = await call('/api/auth/logout', { method: 'POST', body: {} })
  const after = await call('/api/auth/me')
  record('logout clears the session', logout.status === 200 && after.json?.data?.user === null)

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) {
    console.log('Failures:')
    failed.forEach((r) => console.log(` - ${r.name} ${r.detail}`))
    process.exit(1)
  }
}

run().catch((error) => {
  console.error('smoke run failed:', error)
  process.exit(1)
})
