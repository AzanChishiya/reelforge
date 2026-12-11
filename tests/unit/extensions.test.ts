import { describe, expect, it, vi } from 'vitest'
import { assertInstalled, assertInstalledRow } from '../../api/_lib/extensionService'

/**
 * A disabled extension must stay reachable so the user can enable it again.
 * These tests guard the install/toggle split in the extension service.
 */
function fakeClient(row: Record<string, unknown> | null) {
  const builder: any = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => ({ data: row, error: null }),
  }
  return { from: () => builder } as any
}

const disabled = { user_id: 'user-1', extension_id: 'org.example.demo', enabled: false }
const enabled = { ...disabled, enabled: true }

describe('extension installation checks', () => {
  it('returns a disabled installation so it can be re-enabled', async () => {
    const row = await assertInstalledRow(fakeClient(disabled), 'user-1', 'org.example.demo')
    expect(row.enabled).toBe(false)
  })

  it('still blocks calls to a disabled extension', async () => {
    await expect(assertInstalled(fakeClient(disabled), 'user-1', 'org.example.demo')).rejects.toMatchObject({
      code: 'extension_disabled',
    })
  })

  it('allows calls to an enabled extension', async () => {
    const row = await assertInstalled(fakeClient(enabled), 'user-1', 'org.example.demo')
    expect(row.enabled).toBe(true)
  })

  it('rejects a missing installation', async () => {
    const client = fakeClient(null)
    await expect(assertInstalledRow(client, 'user-1', 'org.example.demo')).rejects.toMatchObject({
      code: 'not_installed',
    })
    await expect(assertInstalled(client, 'user-1', 'org.example.demo')).rejects.toMatchObject({
      code: 'not_installed',
    })
  })

  it('rejects an empty extension id before querying', async () => {
    const client = fakeClient(disabled)
    const spy = vi.spyOn(client, 'from')
    await expect(assertInstalledRow(client, 'user-1', '')).rejects.toMatchObject({ code: 'invalid_extension' })
    expect(spy).not.toHaveBeenCalled()
  })
})
