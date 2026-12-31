import type { JSONContent } from '@tiptap/core'
import type { VersionHistoryManager } from '../core/VersionHistory'
import type { VersionHistoryEntry, VersionHistorySource } from './types'

function toEntry(
  snapshot: ReturnType<VersionHistoryManager['listSnapshots']>[number],
): VersionHistoryEntry {
  return {
    id: snapshot.id,
    label: snapshot.label,
    source: snapshot.source.toUpperCase(),
    authorName: snapshot.authorName,
    createdAt: snapshot.createdAt,
  }
}

/**
 * 把编辑器内置的本地快照 manager 适配成历史版本数据源。
 * 宿主也可以完全不用它，直接注入 REST / 其他 storage 的 source。
 */
export function createLocalVersionHistorySource(
  manager: VersionHistoryManager,
): VersionHistorySource<JSONContent> {
  return {
    async list({ page, pageSize }) {
      const all = manager.listSnapshots()
      const start = Math.max(0, page - 1) * pageSize
      return {
        items: all.slice(start, start + pageSize).map(toEntry),
        total: all.length,
      }
    },
    async load(entry) {
      return manager.getSnapshotContent(entry.id)
    },
    async current() {
      return manager.getCurrentContent()
    },
    async create(label) {
      manager.createManualSnapshot(label)
    },
    async restore(entry) {
      const restored = manager.restoreSnapshot(entry.id)
      if (!restored) throw new Error('Version snapshot was not found')
    },
  }
}
