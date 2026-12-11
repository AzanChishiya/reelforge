# Extension SDK 1.0

An extension is an ES module (`.js`) with a default export. All methods are optional, but
only declared `capabilities` are callable. The module runs inside a sandboxed iframe; it
has no access to the DOM, cookies, storage or the ReelForge API.

TypeScript definitions: [extensions/sdk/index.d.ts](../../extensions/sdk/index.d.ts).

## Interface

```ts
export default {
  browse?(options: { category?: string; page?: number; limit?: number; sort?: string }): Promise<{ items: RawMedia[] }>
  search?(query: string, options: { limit?: number }): Promise<{ items: RawMedia[] }>
  details?(externalId: string): Promise<{ item: RawMedia & { sources?: RawSource[]; subtitles?: RawSubtitle[] } }>
  sources?(externalId: string): Promise<{ sources: RawSource[]; subtitles?: RawSubtitle[] }>
  subtitles?(externalId: string): Promise<{ subtitles: RawSubtitle[] }>
}
```

## Types

```ts
interface RawMedia {
  externalId: string          // stable id inside your provider
  title: string
  type?: 'movie' | 'series' | 'anime' | 'documentary' | 'short' | 'other'
  year?: number
  posterUrl?: string          // https only
  backdropUrl?: string
  description?: string
  genres?: string[]
  runtimeSeconds?: number
  identifiers?: Record<string, string>   // e.g. { imdb: 'tt0017136' }
  providerUrl?: string
  license?: string
}

interface RawSource {
  id: string
  url: string                 // https only
  format: 'mp4' | 'webm' | 'hls' | 'dash'
  label?: string
  provider?: string
  quality?: string            // only when you know the real value
  verified?: boolean          // only when you actually checked it
}

interface RawSubtitle {
  id: string
  label: string
  language: string            // ISO 639-1
  url: string                 // https only
  format?: 'vtt' | 'srt'      // default vtt
  default?: boolean
}
```

## Rules

1. **Return data, never UI.** Unknown fields are discarded.
2. **https only.** Images and playback URLs must use https.
3. **No invented metadata.** Omit a field rather than guessing.
4. **Stay within `allowedHosts`.** The sandbox CSP blocks everything else.
5. **Be fast.** Aim for under three seconds per call; the host times out after 14 s.
6. **No side effects on the host.** You cannot touch the DOM of ReelForge.

## Runtime semantics

- One sandbox per extension, started lazily on the first call and reused.
- `search` and `browse` run across extensions in parallel with a concurrency limit of 3.
- Results are merged and de-duplicated by `identifiers` when present.
- Every payload is validated with Zod; a malformed response is reported as an extension
  error and never rendered.
- Failures are recorded in `rf_extension_errors` and shown on the extension card
  ("Last error").

## Reference implementation

`extensions/examples/internet-archive/` — a working extension over the Internet Archive
public-domain collections. Copy it as a starting point:

```bash
cp -r extensions/examples/internet-archive my-extension
```

Then change `id`, `name`, `allowedHosts` and the API calls.
