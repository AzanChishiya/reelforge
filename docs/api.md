# HTTP API

Base path: `/api`. All responses are JSON.

- Success: `{ "data": … }`
- Failure: `{ "error": { "code": "…", "message": "…" } }`
- Session: httpOnly cookie `rf_session`
- Mutations (`POST`, `DELETE`) require the header `x-reelforge-csrf: 1`.

## Authentication

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `email`, `password`, `username`, `displayName?` | Creates the account, installs official extensions, starts a session. Rate limited per IP. |
| POST | `/api/auth/login` | `email`, `password` | Rate limited per IP and per email. |
| POST | `/api/auth/logout` | `{}` | Deletes the session and clears the cookie. |
| GET | `/api/auth/me` | — | `{ user, settings, counts }`; `user` is `null` for guests. |
| POST | `/api/auth/profile` | `username?`, `displayName?`, `bio?`, `avatarUrl?` | Validated; uniqueness checked. |
| POST | `/api/auth/password` | `currentPassword`, `newPassword` | Revokes other sessions. |
| POST | `/api/auth/settings` | any settings field | Upsert; `keepHistory:false` also deletes history. |
| GET | `/api/auth/sessions` | — | Lists active sessions. |
| POST | `/api/auth/sessions` | `{}` | Revokes all other sessions. |
| GET | `/api/auth/export` | — | JSON download of all personal data. |
| POST | `/api/auth/delete` | `password` | Deletes the account and all related rows. |

## Library

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/library/summary` | Watchlist, favourites, collections, progress, history, notes |
| GET/POST/DELETE | `/api/library/watchlist` | `POST` body `{ mediaId, media }`; `DELETE ?mediaId=` |
| GET/POST/DELETE | `/api/library/favourites` | Same shape |
| GET/POST/DELETE | `/api/library/collections` | `POST { name, description? }`; `DELETE ?id=` |
| GET/POST/DELETE | `/api/library/collection-items` | `collectionId` in query and/or body |
| GET/POST/DELETE | `/api/library/notes` | `POST { mediaId, media, note }` |

## Playback

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/progress?mediaId=` | Recent progress with media metadata |
| POST | `/api/progress` | `{ media, episodeId, positionSeconds, durationSeconds, completed }` |
| DELETE | `/api/progress?mediaId=` | Removes progress for one item |
| GET | `/api/history?limit=` | Viewing history |
| DELETE | `/api/history?id=` | Removes one entry; `?id=all` clears everything |

## Media and search

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/media?id=` | Cached metadata for one item |
| GET | `/api/media` | Recently cached items |
| POST | `/api/media` | Upserts `{ item }` or `{ items }` (validated) |
| GET | `/api/search?q=` | Cached metadata, library, watchlist and history matches |
| POST | `/api/search` | Records a search query (`resultCount`) unless disabled |

## Extensions

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/extensions/list` | Extensions and repositories for the current user |
| GET | `/api/extensions/catalog` | Public catalogue (guest safe) |
| GET/POST/DELETE | `/api/extensions/repositories` | `POST { url }` validates and syncs; `DELETE ?id=` |
| POST | `/api/extensions/install` | `{ extensionId, acceptPermissions: true }` |
| POST | `/api/extensions/uninstall` | `{ extensionId }` (official extensions cannot be removed) |
| POST | `/api/extensions/toggle` | `{ extensionId, enabled }` |
| POST | `/api/extensions/sync` | `{ repositoryId }` re-reads the repository |
| GET | `/api/extensions/source?extensionId=` | `{ url }` for official, module source for community |
| GET | `/api/extensions/sandbox?extensionId=` | Sandbox HTML with a per-extension CSP |
| POST | `/api/extensions/report` | `{ extensionId, reason, details }` |
| POST | `/api/extensions/error` | Extension runtime error reporting |

## Administration

All endpoints require `role = 'admin'` in the database.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/stats` | Counts and recent technical events |
| GET/POST | `/api/admin/reports` | List; `POST { id, status }` resolves or dismisses |
| GET/POST | `/api/admin/extensions` | List; `POST { extensionId, status }` enables/disables |
| GET | `/api/admin/events` | Recent diagnostics |
| GET | `/api/admin/audit` | Administrative audit log |

## Diagnostics

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/events` | `{ kind, name, durationMs?, meta? }`; no personal data |

## Status codes

`400` validation, `401` unauthenticated, `403` forbidden or CSRF failure, `404` not found,
`405` method, `409` conflict, `413` payload too large, `429` rate limited,
`500` unexpected, `502/504` upstream (GitHub) failure, `503` database not configured.
