# Android roadmap

ReelForge keeps platform-neutral logic separate from browser UI so a future Android client
can reuse it.

## Already reusable

| Layer | Location | Notes |
| --- | --- | --- |
| Domain types | `src/lib/types.ts` | Pure TypeScript, no DOM |
| Manifest validation | `src/lib/manifest.ts` | Zod schemas; also used by the server |
| Payload normalisation | `src/extensions/normalize.ts` | Pure functions over JSON |
| Message protocol | `src/extensions/runtime.ts` | Message shapes are platform independent; only the transport changes |
| HTTP API | `/api` | Already consumed by URL + cookie; an app can use the same endpoints |
| Database schema | `supabase/migrations` | Unchanged |

## What an Android client needs

1. **Transport** — replace the iframe with a WebView that loads the same sandbox document
   (`/api/extensions/sandbox`) and postMessage bridge, or run JS in a separate
   `WebView`/QuickJS context with the same protocol.
2. **Player** — Media3 (ExoPlayer) replaces the HTML5 player. Map `PlaybackSource` to
   `MediaItem`: MP4/WebM progressive, HLS via the HLS module. Keep the same resume and
   progress rules (10 s writes, pause/end/unmount).
3. **Storage** — Room for the local cache instead of IndexedDB; DataStore for settings.
4. **Auth** — use the same session endpoints. Android needs a cookie jar and a WebView
   cookie store, or a token variant of the API.
5. **UI** — Jetpack Compose screens mirroring Home, Discover, Search, Details, Library,
   History, Extensions and Settings.
6. **Offline** — cache public metadata only, exactly as the web client does.

## Not planned

- Downloading content that providers do not explicitly allow.
- Embedding extension code outside a sandbox.
- DRM circumvention of any kind.

## Suggested milestones

1. Read-only client: browse, search, details, playback, progress sync.
2. Library and history management.
3. Extension management with the WebView sandbox.
4. Offline metadata and background sync.
5. Play Store packaging with Android App Links for `/media/*` and `/watch/*`.
