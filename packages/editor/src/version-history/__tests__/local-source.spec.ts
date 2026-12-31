import { describe, expect, it, vi } from 'vitest'
import type { VersionHistoryManager } from '../../core/VersionHistory'
import { createLocalVersionHistorySource } from '../local-source'

function makeManager() {
  return {
    listSnapshots: vi.fn(() => [
      {
        id: 's1',
        createdAt: 1000,
        source: 'initial',
        label: 'Initial',
        excerpt: '',
        authorName: 'Alice',
      },
      {
        id: 's2',
        createdAt: 2000,
        source: 'manual',
        label: 'Review',
        excerpt: '',
        authorName: 'Bob',
      },
      {
        id: 's3',
        createdAt: 3000,
        source: 'auto',
        label: 'Auto',
        excerpt: '',
        authorName: 'Bob',
      },
    ]),
    getSnapshotContent: vi.fn((id: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: id }] }],
    })),
    getCurrentContent: vi.fn(() => ({ type: 'doc', content: [] })),
    createManualSnapshot: vi.fn(() => null),
    restoreSnapshot: vi.fn(() => true),
  }
}

describe('createLocalVersionHistorySource', () => {
  it('maps snapshots and paginates them', async () => {
    const manager = makeManager()
    const source = createLocalVersionHistorySource(manager as unknown as VersionHistoryManager)

    const first = await source.list({ page: 1, pageSize: 2 })
    expect(first.total).toBe(3)
    expect(first.items.map((item) => item.id)).toEqual(['s1', 's2'])
    expect(first.items[0]).toMatchObject({
      source: 'INITIAL',
      authorName: 'Alice',
      createdAt: 1000,
    })
    expect(first.items[1]).toMatchObject({ source: 'MANUAL', label: 'Review' })

    const second = await source.list({ page: 2, pageSize: 2 })
    expect(second.items.map((item) => item.id)).toEqual(['s3'])
    expect(second.items[0].source).toBe('AUTO')
  })

  it('loads content, returns current content and creates manual snapshots', async () => {
    const manager = makeManager()
    const source = createLocalVersionHistorySource(manager as unknown as VersionHistoryManager)
    const entry = { id: 's2' }

    expect(await source.load(entry)).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 's2' }] }],
    })
    expect(await source.current?.()).toEqual({ type: 'doc', content: [] })
    await source.create?.('label')
    expect(manager.createManualSnapshot).toHaveBeenCalledWith('label')
  })

  it('restores snapshots and throws for unknown ids', async () => {
    const manager = makeManager()
    const source = createLocalVersionHistorySource(manager as unknown as VersionHistoryManager)

    await expect(source.restore?.({ id: 's2' })).resolves.toBeUndefined()
    expect(manager.restoreSnapshot).toHaveBeenCalledWith('s2')

    manager.restoreSnapshot.mockReturnValue(false)
    await expect(source.restore?.({ id: 'missing' })).rejects.toThrow(
      'Version snapshot was not found',
    )
  })
})
