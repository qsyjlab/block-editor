import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import type { Editor } from '@tiptap/core'
import { VersionHistoryManager } from '../VersionHistory'

function buildDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  }
}

function createFakeEditor(initial: JSONContent) {
  const fake = {
    content: initial,
    state: { doc: { textContent: 'hello' } },
    getJSON() {
      return fake.content
    },
    commands: {
      setContent(next: JSONContent) {
        fake.content = next
        fake.state.doc.textContent = (next.content?.[0]?.content?.[0]?.text as string) || ''
      },
    },
  }
  return fake as unknown as Editor
}

describe('VersionHistoryManager', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T03:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates an initial snapshot marked as initial', () => {
    const manager = new VersionHistoryManager(createFakeEditor(buildDoc('a')))
    const snapshots = manager.listSnapshots()
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0].source).toBe('initial')
  })

  it('merges continuous auto snapshots inside the merge window', () => {
    const editor = createFakeEditor(buildDoc('a'))
    const manager = new VersionHistoryManager(editor, { autoSnapshotIntervalMs: 1000 })

    editor.commands.setContent(buildDoc('b'), true)
    manager.captureAutoSnapshot()
    expect(manager.listSnapshots()).toHaveLength(2)

    vi.advanceTimersByTime(5000)
    editor.commands.setContent(buildDoc('bc'), true)
    manager.captureAutoSnapshot()

    const merged = manager.listSnapshots()
    expect(merged).toHaveLength(2)
    expect(merged[0].source).toBe('auto')
    expect(manager.getSnapshotContent(merged[0].id)).toEqual(buildDoc('bc'))

    vi.advanceTimersByTime(4 * 60 * 1000)
    editor.commands.setContent(buildDoc('abc'), true)
    manager.captureAutoSnapshot()

    expect(manager.listSnapshots()).toHaveLength(3)
  })

  it('keeps manual snapshots separated and exposes their content', () => {
    const editor = createFakeEditor(buildDoc('a'))
    const manager = new VersionHistoryManager(editor, { autoSnapshotIntervalMs: 1000 })

    const manual = manager.createManualSnapshot('manual')
    expect(manual?.source).toBe('manual')

    const latest = manager.listSnapshots()[0]
    expect(manager.getSnapshotContent(latest.id)).toEqual(buildDoc('a'))
  })
})
