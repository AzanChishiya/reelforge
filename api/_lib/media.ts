import type { SupabaseClient } from '@supabase/supabase-js'
import { mediaInputSchema } from '../../src/lib/validation.js'
import { ApiError } from './http.js'
import { mediaRowFromInput, mediaId } from './serialize.js'

export function parseMediaInput(value: unknown) {
  const parsed = mediaInputSchema.safeParse(value)
  if (!parsed.success) {
    throw new ApiError(
      400,
      'invalid_media',
      'Media metadata is not valid.',
      parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    )
  }
  return parsed.data
}

/** Upsert a media row from client-supplied extension metadata. Returns its id. */
export async function ensureMedia(supa: SupabaseClient, input: unknown): Promise<string> {
  const media = parseMediaInput(input)
  const row = mediaRowFromInput(media)
  const { error } = await supa.from('rf_media_items').upsert(row, { onConflict: 'id' })
  if (error) {
    console.error('[media] upsert failed', error.message)
    throw new ApiError(500, 'media_write_failed', 'Could not save media metadata.')
  }
  return row.id
}

export async function mediaExists(supa: SupabaseClient, id: string): Promise<boolean> {
  const { data } = await supa.from('rf_media_items').select('id').eq('id', id).maybeSingle()
  return Boolean(data)
}

export function requireMediaId(value: unknown): string {
  if (typeof value !== 'string' || value.length < 3 || value.length > 200 || !value.includes(':')) {
    throw new ApiError(400, 'invalid_media_id', 'A valid media id is required.')
  }
  return value
}

export function joinMedia(rows: any[] | null | undefined) {
  return (rows ?? []).filter((r) => r && r.media)
}

export function mediaKey(extensionId: string, externalId: string) {
  return mediaId(extensionId, externalId)
}

/** Merge duplicate provider results by external identifiers. */
export function dedupeMedia<T extends { id: string; identifiers?: Record<string, string>; description?: string }>(
  items: T[],
): T[] {
  const byId = new Map<string, T>()
  const byExternal = new Map<string, string>()
  for (const item of items) {
    if (byId.has(item.id)) continue
    const externalKey = item.identifiers
      ? Object.entries(item.identifiers)
          .filter(([, v]) => Boolean(v))
          .map(([k, v]) => `${k}:${v}`)
          .join('|')
      : ''
    if (externalKey && byExternal.has(externalKey)) {
      const existingId = byExternal.get(externalKey)!
      const existing = byId.get(existingId)!
      byId.set(existingId, {
        ...existing,
        description: existing.description ?? item.description,
      })
      continue
    }
    byId.set(item.id, item)
    if (externalKey) byExternal.set(externalKey, item.id)
  }
  return [...byId.values()]
}
