# Database schema

PostgreSQL 15+, managed through Supabase. Every object uses the `rf_` prefix so the schema
can live in a shared `public` schema. Row Level Security is enabled on every table with no
policies: only the service role used by the API can read or write. The anon key is never
shipped to the browser.

Migration: [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql).

## Accounts

**rf_users** — `id` uuid PK, `email` (unique on lower), `password_hash` (scrypt),
`username` (unique on lower), `display_name`, `avatar_url`, `bio`, `role`
(`user|moderator|admin`), `email_verified`, timestamps.

**rf_sessions** — `id` uuid PK, `user_id` FK → users (cascade), `token_hash` unique,
`user_agent`, timestamps, `expires_at`. Indexed on `user_id` and `expires_at`.

**rf_user_settings** — `user_id` PK/FK, theme, accent, density, language, playback
preferences, privacy switches, `preferences` jsonb.

## Extensions

**rf_repositories** — `id` uuid PK, `user_id` FK nullable (null = platform repository),
`url` unique, `owner`, `name`, `description`, `stars`, `default_branch`, `status`
(`pending|verified|invalid|unavailable`), `error`, `last_synced_at`.

**rf_extensions** — `id` text PK (manifest id), `repository_id` FK (cascade), metadata,
`categories text[]`, `capabilities jsonb`, `permissions text[]`, `sdk_version`,
`manifest jsonb`, `entry_path`, `tier` (`official|community|local`), `status`
(`active|disabled|incompatible`).

**rf_installations** — `user_id` + `extension_id` unique, `enabled`,
`installed_version`, timestamps.

**rf_extension_errors** — runtime failures with `kind` and `message` (no personal data).

**rf_extension_reports** — user reports: `reason`, `details`, `status`
(`open|resolved|dismissed`), `resolved_at`.

## Media and library

**rf_media_items** — `id` text PK (`extensionId:externalId`), `extension_id` FK,
`external_id`, `type`, `title`, `year`, poster/backdrop URLs, `description`,
`genres text[]`, `runtime_seconds`, `metadata jsonb` (includes `identifiers` used for
duplicate detection). Unique on `(extension_id, external_id)`; indexed on lower(title).

**rf_watchlist** / **rf_favourites** — composite PK `(user_id, media_id)`, cascade deletes.

**rf_collections** — `id` uuid PK, `user_id` FK, `name` (unique per user), `description`.

**rf_collection_items** — PK `(collection_id, media_id)`, optional `note`, `position`.

**rf_library_notes** — PK `(user_id, media_id)`, private note text.

## Playback

**rf_playback_progress** — PK `(user_id, media_id, episode_id)`, `position_seconds`,
`duration_seconds`, `completed`, `updated_at`.

**rf_watch_history** — one row per playback window (`id` uuid), indexed on
`(user_id, watched_at desc)`.

**rf_search_history** — recent queries (capped at 100 by the API), indexed on
`(user_id, searched_at desc)`.

**rf_user_activity** — lightweight account and extension events.

## Operations

**rf_app_events** — technical diagnostics: `kind`, `name`, `duration_ms`, `meta` (no
titles, emails or URLs).

**rf_admin_audit** — `actor_id`, `action`, `target`, `detail`, `created_at`.

**rf_rate_limits** — `key` PK, `count`, `window_start`, used by the
`rf_rate_limit(p_key, p_limit, p_window)` function.

## Cascade behaviour

| Parent | Child | On delete |
| --- | --- | --- |
| users | sessions, settings, installations, library rows, progress, history, notes, collections, activity | CASCADE |
| repositories | extensions | CASCADE |
| extensions | installations, media items (`extension_id` only) | CASCADE / SET NULL |
| media items | library rows, progress, history, collection items | CASCADE |
| collections | collection items | CASCADE |

## Promoting an administrator

```sql
update rf_users set role = 'admin' where lower(email) = 'you@example.com';
```

Role changes are enforced server-side on every admin request.
