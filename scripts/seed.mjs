/**
 * Seed the official ReelForge sources.
 *
 *   node --env-file=.env.local scripts/seed.mjs
 *
 * Every directory under extensions/examples/ that holds a reelforge.json is
 * published as an official source. The player loads the matching built-in
 * module from public/extensions/<directory>.js, so the two names must agree.
 *
 * Idempotent: repositories are keyed by URL, extensions by id. Existing users
 * get any newly added official source installed (but keep their enabled flag).
 * It never creates accounts and never stores secrets.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const repoUrl = (process.env.OFFICIAL_REPO_URL ?? 'https://github.com/AzanChishiya/reelforge').toLowerCase()

if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.')
  process.exit(1)
}

const headers = {
  apikey: key,
  authorization: `Bearer ${key}`,
  'content-type': 'application/json',
  prefer: 'resolution=merge-duplicates,return=representation',
}

async function upsert(table, row, conflict) {
  const response = await fetch(`${url}/rest/v1/${table}?on_conflict=${conflict}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(row),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`${table}: ${response.status} ${text.slice(0, 300)}`)
  }
  return text ? JSON.parse(text) : []
}

async function rest(path, init = {}) {
  const response = await fetch(`${url}/rest/v1/${path}`, { headers, ...init })
  const text = await response.text()
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : []
}

const [owner, name] = repoUrl.replace('https://github.com/', '').split('/')

// First-party defaults. Guests can use these without an installation row.
const DEFAULT_IDS = new Set(['org.reelforge.internet-archive', 'org.reelforge.cinemeta'])

async function markDefault(id) {
  try {
    await rest(`rf_extensions?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_default: true, is_active: true }),
    })
  } catch {
    console.warn(`note: is_default not set on ${id}. Run supabase/migrations/0002_defaults_and_compat.sql first.`)
  }
}

const repository = await upsert(
  'rf_repositories',
  {
    user_id: null,
    url: repoUrl,
    owner,
    name,
    description: 'Official ReelForge sources and reference extensions.',
    stars: null,
    default_branch: 'main',
    status: 'verified',
    error: null,
    last_synced_at: new Date().toISOString(),
  },
  'url',
)
const repositoryId = repository[0]?.id ?? null
console.log('repository:', repositoryId ?? 'existing')

const root = join(process.cwd(), 'extensions', 'examples')
const entries = await readdir(root, { withFileTypes: true })
const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)

const published = []
for (const dir of dirs) {
  const manifestPath = join(root, dir, 'reelforge.json')
  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch {
    console.warn(`skip ${dir}: no readable reelforge.json`)
    continue
  }
  const entryPath = `/extensions/${dir}.js`
  try {
    await readFile(join(process.cwd(), 'public', entryPath.replace(/^\//, '')), 'utf8')
  } catch {
    console.warn(`skip ${dir}: public${entryPath} is missing`)
    continue
  }
  await upsert(
    'rf_extensions',
    {
      id: manifest.id,
      repository_id: repositoryId,
      name: manifest.name,
      description: manifest.description,
      version: manifest.version,
      author: manifest.author,
      icon_url: manifest.icon ?? null,
      categories: manifest.categories,
      capabilities: manifest.capabilities,
      permissions: manifest.permissions,
      sdk_version: manifest.sdkVersion,
      manifest,
      entry_path: entryPath,
      tier: 'official',
      status: 'active',
      updated_at: new Date().toISOString(),
    },
    'id',
  )
  if (DEFAULT_IDS.has(manifest.id)) await markDefault(manifest.id)
  published.push({ id: manifest.id, version: manifest.version, name: manifest.name })
  console.log(`extension: ${manifest.id} (${entryPath})`)
}

// Give every existing account the official sources it does not have yet.
const users = await rest('rf_users?select=id')
for (const user of users) {
  for (const ext of published) {
    await fetch(`${url}/rest/v1/rf_installations?on_conflict=user_id,extension_id`, {
      method: 'POST',
      headers: { ...headers, prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: user.id,
        extension_id: ext.id,
        installed_version: ext.version,
        enabled: true,
      }),
    })
  }
}
console.log('users updated:', users.length)

const health = await rest('rf_extensions?select=id,tier,status,version&tier=eq.official')
console.log('official extensions in database:', health.length)
