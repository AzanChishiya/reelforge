# Changelog

All notable changes are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.1] — 2026-12-11

### Added

- Two more official sources: Wikimedia Commons (public-domain and freely licensed
  video through the free WebM transcodes) and NASA Films (public-domain mission
  films and clips). The seed script now publishes every manifest under
  `extensions/examples/` and installs new official sources for existing accounts.

### Fixed

- A disabled extension could not be enabled again. The toggle endpoint checked the
  enabled flag instead of the installation; it now uses the installation row.
- Repository sync no longer re-enables an extension that a moderator disabled.
- Source and sandbox endpoints now require an installation and an active extension.
- The licence field is trimmed to the length the client accepts, so long rights
  statements no longer make a whole Internet Archive result fail validation.
- Registration no longer builds a Postgres `or` filter from the email address.
- Login matches the email exactly, so `%` and `_` no longer act as wildcards.
- Collection items in the library summary and the data export are read only for the
  signed-in account, not the whole table.
- An invalid history id now returns 400 instead of a database error.
- Reporting an unknown extension returns 404 instead of a database error.
- NASA source: a naming clash broke `search`; the helper is renamed.

## [1.0.0] — 2026-12-11

### Added

- Media discovery with home dashboard, category browsing, type/genre/year filters,
  sorting and pagination.
- Global search across installed extensions, cached metadata, the library and the
  watchlist, with debouncing, cancellation, timeouts and duplicate merging.
- Details pages with credits, playback sources, notes and collection actions.
- Universal player: native MP4/WebM, HLS via hls.js with quality levels, subtitles,
  picture-in-picture, speed control, keyboard shortcuts, resume and progress persistence.
- Personal library: watchlist, favourites, collections, in-progress list and private notes.
- Viewing history with per-item removal, clear-all and a privacy switch.
- Extension ecosystem: manifest specification, JSON Schema, TypeScript SDK, GitHub
  repository validation, manifest discovery in monorepos, install/update/disable/uninstall,
  permission review, health monitoring and reporting.
- Sandboxed extension runtime: `sandbox="allow-scripts"` iframe with an opaque origin,
  per-extension Content-Security-Policy, validated messages, capability checks and timeouts.
- Official Internet Archive extension over public-domain collections, with real search,
  details and playback sources.
- Accounts: registration, login, sessions, profile, password change, data export and
  account deletion. scrypt password hashing and Postgres-backed sessions.
- Administration: reports, extension status changes, diagnostics and an audit log.
- Progressive web app: manifest, icons, service worker, offline shell, install prompt.
- Settings for appearance, playback, extensions, privacy and application behaviour.
- Command palette (`Ctrl/⌘ K`), toasts, dialogs, skeletons, empty states and keyboard
  accessibility throughout.
- Diagnostics page with browser format support, storage, cache, PWA and extension health.
- Documentation, database migration, unit tests and an end-to-end API smoke test.
