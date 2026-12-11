import { describe, expect, it } from 'vitest'
import { HlsError, isDrmTag, isMasterPlaylist, parseAttributes, rewritePlaylist } from '../../api/_lib/hls'

const resolve = (uri: string) => `https://proxy.test/seg?u=${encodeURIComponent(uri)}`

const MASTER = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",URI="audio/en.m3u8"',
  '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2"',
  '1080p/index.m3u8',
  '#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100000,URI="iframe/index.m3u8"',
  '',
].join('\n')

describe('HLS classification', () => {
  it('detects a master playlist', () => {
    expect(isMasterPlaylist(MASTER)).toBe(true)
  })

  it('detects a media playlist', () => {
    const media = ['#EXTM3U', '#EXT-X-TARGETDURATION:6', '#EXTINF:6.0,', 'seg1.ts'].join('\n')
    expect(isMasterPlaylist(media)).toBe(false)
  })
})

describe('quoted attribute parsing', () => {
  it('keeps commas inside quoted values together', () => {
    const tag = parseAttributes('#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.4,mp4a.40.2",RESOLUTION=1280x720')
    expect(tag.attributes.find((entry) => entry.name === 'CODECS')?.value).toBe('"avc1.4,mp4a.40.2"')
    expect(tag.attributes.find((entry) => entry.name === 'RESOLUTION')?.value).toBe('1280x720')
  })
})

describe('playlist rewriting', () => {
  it('rewrites variant URIs and URI attributes while keeping tag order', () => {
    const result = rewritePlaylist(MASTER, resolve)
    expect(result.kind).toBe('master')
    expect(result.uris).toBe(3)
    expect(result.text).toContain('URI="https://proxy.test/seg?u=audio%2Fen.m3u8"')
    expect(result.text).toContain('URI="https://proxy.test/seg?u=iframe%2Findex.m3u8"')
    expect(result.text).toContain('https://proxy.test/seg?u=1080p%2Findex.m3u8')
    // Unrelated metadata is untouched.
    expect(result.text).toContain('CODECS="avc1.640028,mp4a.40.2"')
    expect(result.text.indexOf('#EXT-X-MEDIA')).toBeLessThan(result.text.indexOf('#EXT-X-STREAM-INF'))
  })

  it('rewrites media segments and keeps encryption declarations', () => {
    const media = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-KEY:METHOD=AES-128,URI="keys/k1",IV=0x00000000000000000000000000000001',
      '#EXTINF:6.0,',
      'seg1.ts',
      '#EXT-X-ENDLIST',
    ].join('\n')
    const result = rewritePlaylist(media, resolve)
    expect(result.kind).toBe('media')
    expect(result.uris).toBe(2)
    expect(result.text).toContain('METHOD=AES-128')
    expect(result.text).toContain('IV=0x00000000000000000000000000000001')
    expect(result.text).toContain('https://proxy.test/seg?u=seg1.ts')
  })

  it('rejects SAMPLE-AES playlists', () => {
    const media = ['#EXTM3U', '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"', '#EXTINF:6.0,', 'seg1.ts'].join('\n')
    expect(() => rewritePlaylist(media, resolve)).toThrow(HlsError)
  })

  it('rejects Widevine KEYFORMAT playlists even with AES-128', () => {
    const media = [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"',
      '#EXTINF:6.0,',
      'seg1.ts',
    ].join('\n')
    expect(() => rewritePlaylist(media, resolve)).toThrow(HlsError)
  })

  it('flags DRM tags', () => {
    expect(isDrmTag('#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="k"')).toBe(true)
    expect(isDrmTag('#EXT-X-KEY:METHOD=AES-128,URI="k"')).toBe(false)
  })
})
