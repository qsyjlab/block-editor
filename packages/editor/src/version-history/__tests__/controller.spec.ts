import { describe, expect, it, vi } from 'vitest'
import { VersionHistoryController } from '../controller'
import type { VersionHistoryEntry, VersionHistorySource } from '../types'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const entries: VersionHistoryEntry[] = [
  {
    id: 'v3',
    versionNo: 3,
    label: '评审通过版',
    source: 'MANUAL',
    authorName: 'Alice',
    createdAt: '2026-12-14T18:00:00+08:00',
    charCount: 120,
  },
  {
    id: 'v2',
    versionNo: 2,
    source: 'AUTO',
    authorName: 'Bob',
    createdAt: '2026-12-14T17:00:00+08:00',
    charCount: 110,
  },
  {
    id: 'v1',
    versionNo: 1,
    source: 'IMPORT',
    authorName: 'Carol',
    createdAt: '2026-12-14T16:00:00+08:00',
    charCount: 100,
  },
]

interface MockSource extends VersionHistorySource<string> {
  list: ReturnType<typeof vi.fn>
  load: ReturnType<typeof vi.fn>
  current: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  restore: ReturnType<typeof vi.fn>
}

function makeSource(): MockSource {
  return {
    list: vi.fn(async ({ page, pageSize }: { page: number; pageSize: number }) => ({
      items: entries.slice((page - 1) * pageSize, page * pageSize),
      total: entries.length,
    })),
    load: vi.fn(async (entry: VersionHistoryEntry) => `content-${entry.id}`),
    current: vi.fn(async () => 'current'),
    create: vi.fn(async () => undefined),
    restore: vi.fn(async () => undefined),
  }
}

describe('VersionHistoryController · list', () => {
  it('loads the first page, selects the first version and loads its content', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source, pageSize: 2 })

    await controller.load()

    expect(source.list).toHaveBeenCalledWith({ page: 1, pageSize: 2 })
    expect(source.load).toHaveBeenCalledWith(entries[0])
    expect(controller.state.status).toBe('ready')
    expect(controller.state.total).toBe(3)
    expect(controller.state.page).toBe(1)
    expect(controller.state.hasMore).toBe(true)
    expect(controller.state.selectedId).toBe('v3')
    expect(controller.state.content).toBe('content-v3')
    expect(controller.state.contentStatus).toBe('ready')
  })

  it('appends the next page without changing the current selection', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source, pageSize: 2 })
    await controller.load()

    await controller.loadMore()

    expect(source.list).toHaveBeenLastCalledWith({ page: 2, pageSize: 2 })
    expect(controller.state.entries.map((entry) => entry.id)).toEqual(['v3', 'v2', 'v1'])
    expect(controller.state.page).toBe(2)
    expect(controller.state.hasMore).toBe(false)
    expect(controller.state.selectedId).toBe('v3')
    expect(controller.state.loadingMore).toBe(false)
  })

  it('keeps an existing selection when refreshing', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source, pageSize: 2 })
    await controller.load()
    await controller.select('v2')

    await controller.load()

    expect(controller.state.selectedId).toBe('v2')
    expect(controller.state.content).toBe('content-v2')
    expect(source.load).toHaveBeenCalledWith(entries[1])
  })

  it('clears the selection when the list is empty', async () => {
    const source = makeSource()
    source.list.mockResolvedValue({ items: [], total: 0 })
    const controller = new VersionHistoryController({ source })

    await controller.load()

    expect(controller.state.entries).toEqual([])
    expect(controller.state.selectedId).toBeNull()
    expect(controller.state.content).toBeNull()
    expect(controller.state.contentStatus).toBe('idle')
  })

  it('reports list failures and calls onError', async () => {
    const source = makeSource()
    source.list.mockRejectedValue(new Error('network down'))
    const onError = vi.fn()
    const controller = new VersionHistoryController({ source, onError })

    await controller.load()

    expect(controller.state.status).toBe('error')
    expect(controller.state.error).toBe('network down')
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'list')
  })
})

describe('VersionHistoryController · selection', () => {
  it('ignores a stale content response when the user switches quickly', async () => {
    const source = makeSource()
    let hold = false
    const slowA = deferred<string>()
    const slowB = deferred<string>()
    source.load.mockImplementation(async (entry: VersionHistoryEntry) => {
      if (!hold) return `content-${entry.id}`
      return entry.id === 'v1' ? slowA.promise : slowB.promise
    })

    const controller = new VersionHistoryController({ source })
    await controller.load()
    hold = true

    const selectV1 = controller.select('v1')
    const selectV2 = controller.select('v2')
    slowA.resolve('content-v1')
    await selectV1
    slowB.resolve('content-v2')
    await selectV2

    expect(controller.state.selectedId).toBe('v2')
    expect(controller.state.content).toBe('content-v2')
  })

  it('keeps the selection and reports content failures', async () => {
    const source = makeSource()
    const onError = vi.fn()
    const controller = new VersionHistoryController({ source, onError })
    await controller.load()
    source.load.mockRejectedValue(new Error('detail failed'))

    await controller.select('v2')

    expect(controller.state.selectedId).toBe('v2')
    expect(controller.state.contentStatus).toBe('error')
    expect(controller.state.content).toBeNull()
    expect(controller.state.error).toBe('detail failed')
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'content')
  })

  it('supports retry by forcing a reload of the same entry', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source })
    await controller.load()
    source.load.mockClear()

    await controller.select('v3')

    expect(source.load).not.toHaveBeenCalled()
    await controller.select('v3', { force: true })
    expect(source.load).toHaveBeenCalledWith(entries[0])
  })
})

describe('VersionHistoryController · diff', () => {
  const rows = [
    { kind: 'added' as const, label: '新增' },
    { kind: 'modified' as const, label: '修改', before: '旧' },
  ]

  it('loads the current content lazily and computes diff rows', async () => {
    const source = makeSource()
    const diff = vi.fn(() => rows)
    const controller = new VersionHistoryController({ source, diff })
    await controller.load()

    expect(controller.state.diffRows).toEqual([])
    await controller.setMode('diff')

    expect(source.current).toHaveBeenCalledTimes(1)
    expect(diff).toHaveBeenCalledWith('content-v3', 'current')
    expect(controller.state.mode).toBe('diff')
    expect(controller.state.diffRows).toEqual(rows)
    expect(controller.state.diffCounts).toEqual({ added: 1, removed: 0, modified: 1 })
  })

  it('reuses the current content and recomputes diff when the version changes', async () => {
    const source = makeSource()
    const diff = vi.fn(() => rows)
    const controller = new VersionHistoryController({ source, diff })
    await controller.load()
    await controller.setMode('diff')

    await controller.select('v2')

    expect(source.current).toHaveBeenCalledTimes(1)
    expect(diff).toHaveBeenLastCalledWith('content-v2', 'current')
  })

  it('truncates rendered rows to maxDiffRows before counting', async () => {
    const source = makeSource()
    const many = Array.from({ length: 10 }, (_, index) => ({
      kind: 'added' as const,
      label: `row-${index}`,
    }))
    const controller = new VersionHistoryController({
      source,
      diff: () => many,
      maxDiffRows: 3,
    })
    await controller.load()
    await controller.setMode('diff')

    expect(controller.state.diffRows).toHaveLength(3)
    expect(controller.state.diffCounts).toEqual({ added: 3, removed: 0, modified: 0 })
  })

  it('hides diff when no diff strategy or current content is provided', async () => {
    const source = makeSource()
    delete (source as Partial<MockSource>).current
    const controller = new VersionHistoryController({ source, diff: () => rows })
    await controller.load()

    expect(controller.canDiff).toBe(false)
    await controller.setMode('diff')
    expect(controller.state.mode).toBe('preview')
  })

  it('reports diff failures without dropping the loaded version content', async () => {
    const source = makeSource()
    source.current.mockRejectedValue(new Error('current failed'))
    const onError = vi.fn()
    const controller = new VersionHistoryController({
      source,
      diff: () => rows,
      onError,
    })
    await controller.load()

    await controller.setMode('diff')

    expect(controller.state.content).toBe('content-v3')
    expect(controller.state.diffRows).toEqual([])
    expect(controller.state.error).toBe('current failed')
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'diff')
  })
})

describe('VersionHistoryController · actions', () => {
  it('restores the selected version, calls onRestored and refreshes the list', async () => {
    const source = makeSource()
    const onRestored = vi.fn()
    const controller = new VersionHistoryController({ source, onRestored })
    await controller.load()
    await controller.select('v2')

    await controller.restore()

    expect(source.restore).toHaveBeenCalledWith(entries[1])
    expect(onRestored).toHaveBeenCalledWith(entries[1])
    expect(controller.state.restoring).toBe(false)
    expect(controller.state.selectedId).toBe('v3')
    expect(source.list).toHaveBeenLastCalledWith({ page: 1, pageSize: 30 })
  })

  it('does not restore without permission or when no version is selected', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source, canRestore: false })
    await controller.load()

    await controller.restore()
    expect(source.restore).not.toHaveBeenCalled()

    const empty = makeSource()
    empty.list.mockResolvedValue({ items: [], total: 0 })
    const emptyController = new VersionHistoryController({ source: empty })
    await emptyController.load()
    await emptyController.restore()
    expect(empty.restore).not.toHaveBeenCalled()
  })

  it('creates a manual version with a trimmed label and refreshes', async () => {
    const source = makeSource()
    const onCreated = vi.fn()
    const controller = new VersionHistoryController({ source, onCreated })
    await controller.load()

    await controller.create('  评审通过版  ')

    expect(source.create).toHaveBeenCalledWith('评审通过版')
    expect(onCreated).toHaveBeenCalledWith(null)
    expect(controller.state.creating).toBe(false)
    expect(source.list).toHaveBeenCalledTimes(2)
  })

  it('does not create without permission', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source, canCreate: false })
    await controller.load()

    await controller.create('x')

    expect(source.create).not.toHaveBeenCalled()
  })

  it('reports restore failures without leaving the busy flag set', async () => {
    const source = makeSource()
    source.restore.mockRejectedValue(new Error('restore failed'))
    const onError = vi.fn()
    const controller = new VersionHistoryController({ source, onError })
    await controller.load()

    await controller.restore()

    expect(controller.state.restoring).toBe(false)
    expect(controller.state.error).toBe('restore failed')
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'restore')
  })

  it('reports create failures without leaving the busy flag set', async () => {
    const source = makeSource()
    source.create.mockRejectedValue(new Error('create failed'))
    const onError = vi.fn()
    const controller = new VersionHistoryController({ source, onError })
    await controller.load()

    await controller.create('x')

    expect(controller.state.creating).toBe(false)
    expect(controller.state.error).toBe('create failed')
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'create')
  })
})

describe('VersionHistoryController · lifecycle', () => {
  it('notifies subscribers immediately and stops after unsubscribe', async () => {
    const source = makeSource()
    const controller = new VersionHistoryController({ source })
    const listener = vi.fn()
    const unsubscribe = controller.subscribe(listener)
    expect(listener).toHaveBeenCalledTimes(1)

    await controller.load()
    expect(listener.mock.calls.length).toBeGreaterThan(1)

    const count = listener.mock.calls.length
    unsubscribe()
    await controller.select('v2')
    expect(listener.mock.calls.length).toBe(count)
  })

  it('ignores pending responses after destroy', async () => {
    const source = makeSource()
    const pending = deferred<{ items: VersionHistoryEntry[]; total: number }>()
    source.list.mockReturnValue(pending.promise)
    const onError = vi.fn()
    const controller = new VersionHistoryController({ source, onError })

    const loading = controller.load()
    controller.destroy()
    pending.resolve({ items: entries, total: entries.length })
    await loading

    expect(controller.state.status).toBe('loading')
    expect(controller.state.entries).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  it('exposes source capabilities and permission getters', () => {
    const source = makeSource()
    const controller = new VersionHistoryController({
      source,
      canRestore: () => false,
      canCreate: true,
    })
    expect(controller.supportsCreate).toBe(true)
    expect(controller.supportsRestore).toBe(true)
    expect(controller.canCreate).toBe(true)
    expect(controller.canRestore).toBe(false)
    expect(controller.canDiff).toBe(false)
  })
})
