<div align="center">

# ReelForge

**Your media. Your sources. One experience.**

An open, extensible media discovery and playback platform with a sandboxed extension
ecosystem, a unified player, and a privacy-first personal library.

</div>

---

ReelForge is a browser-based media client. Users add extension repositories hosted on
GitHub, discover media through those extensions, and play authorised or public-domain
content in one consistent player. Extensions are treated as untrusted code and run in an
isolated sandbox with declared permissions and network hosts.

ReelForge does **not** host media, does not circumvent DRM, paywalls or authentication,
and does not include scrapers for providers that forbid integration.

## Features

| Area | What ships |
| --- | --- |
| Discovery | Home dashboard, category browsing, filters (type, genre, year), sorting, pagination |
| Search | Parallel extension search with timeouts and cancellation, debounced input, cached metadata, library and watchlist matches, duplicate merging |
| Details | Poster, backdrop, description, year, genres, runtime, credits, source list with formats, notes, collections, reporting |
| Player | Play/pause, seek, volume, mute, fullscreen, picture-in-picture, speed, HLS quality levels, subtitles, resume, keyboard shortcuts, error recovery, source ranking with stall fallback, progress persistence |
| Library | Watchlist, favourites, collections, in-progress list, private notes |
| History | Recent playback, progress, resume, individual removal, clear-all, privacy toggle |
| Extensions | GitHub repository validation, manifest discovery, install/update/disable/uninstall, permission review, health monitoring, reporting |
| Accounts | Registration, login, sessions, profile, password change, data export, account deletion |
| Administration | Reports, extension status, diagnostics, audit log (backend-enforced role) |
| Platform | PWA install, offline shell, IndexedDB metadata cache, command palette, responsive layouts, light/dark themes, accessibility |

## Stack

- **Frontend** — React 18, TypeScript, Vite, Tailwind CSS, React Router, hls.js
- **Backend** — Vercel serverless functions in TypeScript (`/api`)
- **Database** — PostgreSQL (Supabase) with a namespaced `rf_*` schema and RLS closed to anon
- **Auth** — first-party sessions: scrypt password hashing, httpOnly cookies, Postgres-backed sessions
- **Caching** — service worker app shell, IndexedDB for public metadata, HTTP caching for assets

## Project structure

```
api/                  serverless endpoints and shared server libraries
  _lib/               auth, http, supabase, github, extension service, serializers
  auth/ library/      action-routed endpoints
  extensions/         repository, install, sandbox and source endpoints
  media/              signed token issuing and the pinned media proxy
  admin/              administrator-only endpoints
extensions/
  sdk/                TypeScript SDK definitions
  schemas/            JSON Schema for the manifest
  examples/           official sources (Internet Archive, Wikimedia Commons, NASA, Cinemeta)
public/               static assets, official extension modules, service worker
scripts/              dev API plugin, icon generator, seed and smoke test
src/
  components/         design system and layout
  contexts/           app (auth, settings, library) and extensions (sandbox runtime)
  extensions/         sandbox runtime, protocol and payload normalisation
  features->pages/    route components
  hooks/ lib/         data helpers, API client, cache, SEO, formatting
supabase/migrations/  SQL schema, indexes, RLS and helper functions
tests/unit/           manifest, security, token, HLS, SSRF and normalisation tests
docs/                 architecture, API, extension and deployment guides
```

## Local development

Requirements: Node 20+ and a PostgreSQL database (Supabase works well).

```bash
npm install
cp .env.example .env.local     # then fill in the values
node --env-file=.env.local scripts/seed.mjs   # official extension listing
npm run dev                    # http://localhost:3000
```

`npm run dev` starts Vite and serves the real `/api` handlers in-process through
`scripts/devApiPlugin.ts`, so local behaviour matches production routing.

### Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | server only | Database REST endpoint |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Service role key. Never expose to the browser |
| `APP_URL` | server | Public site URL, used for cookie security |
| `MEDIA_PROXY_SECRET` | server only | Signs `/api/media/*` tokens. At least 32 random bytes. Without it the proxy refuses every request |
| `GITHUB_TOKEN` | server (optional) | Raises the GitHub API rate limit |
| `OFFICIAL_REPO_URL` | server (optional) | Repository treated as the official source |

The browser bundle contains **no** secrets. There is no `VITE_` server credential.

### Database

Apply `supabase/migrations/0001_init.sql` to a fresh database (Supabase SQL editor,
`psql`, or any migration runner). It creates the `rf_*` tables, indexes, the
`rf_rate_limit` function and enables RLS with no policies, so only the server-side
service role can read or write.

`supabase/migrations/0002_defaults_and_compat.sql` adds the first-party default
flags, the compatibility label and the approved permission set. Roll it back with
`0002_defaults_and_compat.down.sql`. Until it is applied, the API treats official
extensions as the defaults.

The full schema is documented in [docs/database.md](docs/database.md).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Vite dev server with API functions |
| `npm run build` | Type-check and build the production bundle |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | ESLint with zero warnings allowed |
| `npm test` | Unit tests (Vitest) |
| `npm run seed` | Seed the official extension listing (`scripts/seed.mjs`) |
| `npm run smoke` | End-to-end API smoke test against `BASE_URL` |

## Security model

- Extensions run inside `<iframe sandbox="allow-scripts">` — an opaque origin with no
  cookies, no DOM access and no storage access.
- `/api/extensions/sandbox` serves the sandbox document with a per-extension CSP whose
  `connect-src` lists only the manifest's `allowedHosts`.
- Every message across the boundary is schema-validated; unknown methods are rejected
  before they reach the sandbox; calls have timeouts.
- Passwords use scrypt with a per-user salt. Sessions are random 256-bit tokens stored
  as SHA-256 hashes; cookies are httpOnly, SameSite=Lax, Secure in production.
- Mutations require `x-reelforge-csrf: 1` plus a same-origin check.
- Rate limits are enforced in PostgreSQL, so they hold across serverless instances.
- Administrative endpoints verify the role from the database on every request.
- `/api/media/sign` issues short-lived HMAC tokens bound to the caller; `/api/media/proxy`
  resolves every host first, rejects private and metadata addresses, pins the checked IP
  into the socket, and fails closed. It never falls back to an unpinned fetch.

See [SECURITY.md](SECURITY.md) for reporting and the threat model.

## Documentation

- [Architecture](docs/architecture.md)
- [Extension manifest](docs/extensions/manifest.md)
- [Extension SDK](docs/extensions/sdk.md)
- [HTTP API](docs/api.md)
- [Database schema](docs/database.md)
- [Deployment](docs/deployment.md)
- [Android roadmap](docs/android-roadmap.md)

## Licence

MIT — see [LICENSE](LICENSE). Demo content comes from the Internet Archive,
Wikimedia Commons and NASA. Each official source keeps the rights statement of
the item it returns.
