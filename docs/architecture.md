# Architecture

## Overview

```
Browser (Vite SPA)
├── React Router pages
├── AppContext         auth, settings, library, toasts
├── ExtensionsContext  installed extensions + sandbox pool
│   └── ExtensionSandbox ──postMessage──▶ sandbox iframe (opaque origin)
│                                          └── per-extension CSP
└── /api/*  ─────────────────────────────▶ Vercel serverless functions
                                             ├── auth (scrypt + sessions)
                                             ├── repositories (GitHub)
                                             ├── library / progress / history
                                             ├── admin
                                             └── Supabase (service role, rf_* tables)
```

## Frontend

- **Routing** — React Router with lazy-loaded page chunks, so the initial bundle stays
  small and the player (hls.js) is only fetched when an HLS source is selected.
- **State** — two React contexts. `AppContext` owns the session, settings, library cache
  and toasts; `ExtensionsContext` owns the extension catalogue and the sandbox pool.
  There is no global state library, which keeps the dependency surface small.
- **Risk to watch** — contexts re-render their consumers on any change. Library mutations
  are optimistic and reconciled with a `refreshLibrary()` call after a failure.
- **Styling** — Tailwind with semantic CSS variables (`--c-bg`, `--c-accent`, …). Themes
  and accent colours are applied by setting `data-theme`, `data-accent` and
  `data-density` on `<html>`.
- **Caching** — `src/lib/cache.ts` wraps IndexedDB for public extension metadata only.
  Private data is never cached there. The service worker caches the app shell and static
  assets and never caches `/api/` responses.

## Backend

Each file under `api/` is a Vercel Node function using the `(req, res)` signature. During
`vite dev`, `scripts/devApiPlugin.ts` loads the same handlers through Vite's SSR module
loader, so local development and production run identical code.

Shared server modules:

| Module | Responsibility |
| --- | --- |
| `api/_lib/http.ts` | JSON responses, error mapping, cookies, body limits, CSRF, query parsing |
| `api/_lib/auth.ts` | scrypt hashing, session creation/validation, role checks |
| `api/_lib/supabase.ts` | Single service-role client; throws a typed error when unconfigured |
| `api/_lib/ratelimit.ts` | Postgres fixed-window limiter |
| `api/_lib/github.ts` | Repository parsing, metadata, manifest discovery, source fetch |
| `api/_lib/extensionService.ts` | Repository add/sync, tier resolution, installed checks |
| `api/_lib/serialize.ts` | Row → API shape mapping |
| `api/_lib/media.ts` | Validated media upsert and duplicate merging |

### Error handling

Handlers throw `ApiError(status, code, message)`. The wrapper converts known errors into
`{ error: { code, message } }` and unknown errors into a generic 500 after logging. Stack
traces and internal messages never reach the client.

### Authentication

1. `register` hashes the password with scrypt (random 16-byte salt) and inserts the user.
2. A 32-byte random session token is generated; only its SHA-256 hash is stored.
3. The raw token goes into an httpOnly, SameSite=Lax cookie (Secure in production).
4. `getAuth` reads the cookie, looks up the hashed token, checks expiry, and returns the
   public user shape. `last_seen_at` is updated at most once per hour per session to limit
   writes.

## Extension runtime

1. The catalogue is stored in `rf_extensions` with the validated manifest as JSONB.
2. `/api/extensions/source` returns the module URL (official: static asset; community:
   proxied raw GitHub file with `Access-Control-Allow-Origin: *`).
3. `/api/extensions/sandbox` returns a minimal HTML document with a CSP derived from
   `manifest.allowedHosts`.
4. The host creates `<iframe sandbox="allow-scripts" src="…sandbox…">`, waits for
   `rf:ready`, then sends `rf:init` with the source URL.
5. The sandbox imports the module (dynamic `import()`) and answers `rf:call` messages.
6. The host validates every response with Zod, converts it to the internal media model,
   and records health (`ok`, `error`, `timeout`).

The extension never receives the session cookie, cannot read `localStorage` (opaque
origin), and cannot reach hosts outside its CSP.

## Playback

- MP4/WebM play natively.
- HLS uses hls.js when the browser has no native support; quality levels come from the
  manifest levels.
- DASH is reported as unsupported rather than silently failing.
- Progress is written every 10 seconds while playing (throttled), on pause, on end, on
  `visibilitychange`, and on unmount. Writes use `keepalive` so a closing tab still saves.
- History rows are de-duplicated per media/episode within a 30-minute window.

## Scaling notes

- Functions are stateless; sessions and rate limits live in Postgres.
- Every query is indexed on the columns used for ordering and filtering.
- The media table doubles as the metadata cache; extension payloads are upserted before
  they are referenced by library rows, so foreign keys stay valid.
