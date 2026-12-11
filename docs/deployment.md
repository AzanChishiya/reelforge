# Deployment

## Vercel

The repository is a Vite app with Vercel Node functions under `api/`. `vercel.json`
contains the build settings, rewrites and security headers.

| Setting | Value |
| --- | --- |
| Framework | Vite |
| Install command | `npm install` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 20.x |

### SPA routing

```json
"rewrites": [
  { "source": "/api/(.*)", "destination": "/api/$1" },
  { "source": "/((?!api/).*)", "destination": "/index.html" }
]
```

API routes are matched first, everything else returns `index.html`, so direct navigation
and refresh work on nested routes such as `/media/<id>`.

### Environment variables

Set these in **Project → Settings → Environment Variables** for Production and Preview:

| Name | Scope | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | server | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | server (sensitive) | Never expose to the client |
| `APP_URL` | server | `https://<project>.vercel.app` |
| `GITHUB_TOKEN` | server (optional) | Raises GitHub rate limits |
| `OFFICIAL_REPO_URL` | server (optional) | Official extension repository |

Do not add a leading `VITE_` prefix to server secrets: those values are inlined into the
client bundle.

### Database

1. Create a Supabase project (or any PostgreSQL 15+ database).
2. Run `supabase/migrations/0001_init.sql` in the SQL editor.
3. Run `node --env-file=.env.local scripts/seed.mjs` once to publish the official
   extension listing, or add the repository from the Extensions page after signing up.
4. Promote an administrator with the SQL in [database.md](database.md).

### Headers

`vercel.json` sets a strict CSP for the app shell, HSTS, `X-Content-Type-Options`,
`Referrer-Policy` and a restrictive `Permissions-Policy`. `/api/extensions/sandbox`
overrides the CSP per extension.

## Local preview of a production build

```bash
npm run build
npx vite preview --port 4173
```

API routes are not available under `vite preview`; use `npm run dev` for full-stack local
work.

## CI

`.github/workflows/ci.yml` runs install, lint, type-check, unit tests and a production
build on every push and pull request.

## Post-deploy checklist

1. `GET /api/auth/me` returns `{ "data": { "user": null } }`.
2. Register an account and confirm the session cookie is `HttpOnly` and `Secure`.
3. The Extensions page lists the three official sources: Internet Archive,
   Wikimedia Commons and NASA Films.
4. Search returns results and a details page from each source shows playable sources.
5. Direct navigation to `/media/<id>` and a hard refresh work.
6. `BASE_URL=https://<deployment> node scripts/smoke.mjs` passes.
7. View source: no service role key or database URL appears in the client bundle.
