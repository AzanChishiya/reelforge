# Contributing to ReelForge

Thanks for helping. This project accepts bug fixes, documentation, accessibility work,
and new extensions that use authorised content.

## Ground rules

1. **Rights first.** Do not add integrations that bypass DRM, paywalls, authentication or
   a provider's terms, and do not scrape content you may not distribute.
2. **No secrets.** Never commit keys, tokens or `.env` files. Use `.env.local` locally and
   project secrets in CI.
3. **Small, focused pull requests.** One concern per PR, with a clear description.
4. **Security matters.** Extensions are untrusted. Do not add code paths that run
   third-party code in the main application context.

## Development

```bash
npm install
cp .env.example .env.local
node --env-file=.env.local scripts/seed.mjs
npm run dev
```

Before opening a PR, run:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

All four must pass. CI runs the same commands.

## Code style

- TypeScript strict mode; no `any` in new public APIs.
- Prefer the existing design tokens in `src/styles/index.css` over raw colours.
- Components live in `src/components` (shared) or `src/pages` (routes).
- Server code lives in `api/`; database access goes through `api/_lib`.
- Keep user-facing copy short, specific and free of jargon.

## Database changes

Add a new file in `supabase/migrations/` named `NNNN_description.sql`. Never edit a
migration that has already been applied. Every new table needs:

- a primary key,
- foreign keys with explicit cascade behaviour,
- indexes for the queries you add,
- `alter table ... enable row level security;`.

## New extensions

Extensions live in their own repositories. To request an official listing, open an issue
with:

- the repository URL,
- the manifest,
- the rights basis for every content source,
- a short note on how playback URLs are produced.

Reference implementation: `extensions/examples/internet-archive`.

## Commit messages

Use the imperative mood and explain why:

```
Add manifest validation for traversal entries

Entry paths are now rejected when they contain "..". This closes a path
escape in the repository reader.
```
