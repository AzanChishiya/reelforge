/**
 * HLS playlist parsing and rewriting.
 *
 * This is a line-based parser that understands quoted attributes. It never runs
 * a global regular expression over the whole document, so tag order, custom
 * tags and unrelated attributes survive a rewrite unchanged. DRM playlists are
 * rejected instead of rewritten.
 */

export class HlsError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const DRM_METHODS = new Set(['SAMPLE-AES', 'SAMPLE-AES-CTR', 'SAMPLE-AES-CENC'])
const URI_ATTRIBUTE_TAGS = [
  '#EXT-X-MEDIA',
  '#EXT-X-I-FRAME-STREAM-INF',
  '#EXT-X-MAP',
  '#EXT-X-KEY',
  '#EXT-X-SESSION-KEY',
]

export interface HlsAttribute {
  name: string
  value: string
}

export interface HlsTag {
  name: string
  attributes: HlsAttribute[]
}

/** Split a tag line into attributes, respecting double quotes. */
export function parseAttributes(line: string): HlsTag {
  const colon = line.indexOf(':')
  const name = (colon === -1 ? line : line.slice(0, colon)).trim()
  const rest = colon === -1 ? '' : line.slice(colon + 1)
  const attributes: HlsAttribute[] = []
  let current = ''
  let quoted = false
  const push = () => {
    const part = current.trim()
    current = ''
    if (!part) return
    const eq = part.indexOf('=')
    if (eq === -1) {
      attributes.push({ name: part.toUpperCase(), value: '' })
      return
    }
    attributes.push({ name: part.slice(0, eq).trim().toUpperCase(), value: part.slice(eq + 1).trim() })
  }
  for (const char of rest) {
    if (char === '"') {
      quoted = !quoted
      current += char
    } else if (char === ',' && !quoted) {
      push()
    } else {
      current += char
    }
  }
  push()
  return { name: name.toUpperCase(), attributes }
}

function attribute(tag: HlsTag, name: string): string | undefined {
  return tag.attributes.find((entry) => entry.name === name)?.value
}

function unquote(value: string): string {
  return value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value
}

/** Replace only the URI="..." attribute value, leaving everything else as-is. */
export function replaceUriAttribute(line: string, next: string): string {
  return line.replace(/URI="[^"]*"/i, `URI="${next}"`)
}

export function isDrmTag(line: string): boolean {
  if (!line.toUpperCase().startsWith('#EXT-X-KEY') && !line.toUpperCase().startsWith('#EXT-X-SESSION-KEY')) return false
  const tag = parseAttributes(line)
  const method = unquote(attribute(tag, 'METHOD') ?? '').toUpperCase()
  const keyFormat = attribute(tag, 'KEYFORMAT')
  if (keyFormat) return true
  return DRM_METHODS.has(method)
}

export function isMasterPlaylist(text: string): boolean {
  return text.split(/\r?\n/).some((line) => {
    const upper = line.trim().toUpperCase()
    return upper.startsWith('#EXT-X-STREAM-INF') || upper.startsWith('#EXT-X-I-FRAME-STREAM-INF')
  })
}

export type PlaylistKind = 'master' | 'media'

export interface RewrittenPlaylist {
  kind: PlaylistKind
  text: string
  uris: number
}

/**
 * Rewrite every media URI and every URI attribute through `resolve`.
 *
 * @throws HlsError('drm_protected') for SAMPLE-AES or KEYFORMAT playlists.
 */
export function rewritePlaylist(text: string, resolve: (uri: string) => string): RewrittenPlaylist {
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  let uris = 0
  const kind: PlaylistKind = isMasterPlaylist(text) ? 'master' : 'media'

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      out.push(line)
      continue
    }
    if (trimmed.startsWith('#')) {
      if (isDrmTag(trimmed)) {
        throw new HlsError('drm_protected', 'This playlist is protected by DRM and cannot be played here.')
      }
      const upper = trimmed.toUpperCase()
      const carriesUri = URI_ATTRIBUTE_TAGS.some((tag) => upper.startsWith(tag))
      if (carriesUri) {
        const tag = parseAttributes(trimmed)
        const uri = attribute(tag, 'URI')
        if (uri) {
          uris += 1
          out.push(replaceUriAttribute(line, resolve(unquote(uri))))
          continue
        }
      }
      out.push(line)
      continue
    }
    uris += 1
    out.push(resolve(trimmed))
  }

  return { kind, text: out.join('\n'), uris }
}

/** Collect the variant URIs of a master playlist, in listed order. */
export function listVariants(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    out.push(trimmed)
  }
  return out
}
