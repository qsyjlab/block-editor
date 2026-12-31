import type { VersionHistoryViewI18n } from './types'

const zhSourceLabels: Record<string, string> = {
  AUTO: '自动',
  MANUAL: '手动',
  RESTORE: '恢复',
  IMPORT: '导入',
  COLLAB: '协同',
  INITIAL: '初始',
}

const enSourceLabels: Record<string, string> = {
  AUTO: 'Auto',
  MANUAL: 'Manual',
  RESTORE: 'Restore',
  IMPORT: 'Import',
  COLLAB: 'Collab',
  INITIAL: 'Initial',
}

export const zhVersionHistoryViewI18n: VersionHistoryViewI18n = {
  title: '历史版本',
  subtitle: '按策略自动留存，也可以手动保存版本。',
  close: '关闭',
  listTitle: '版本记录',
  total: (total) => `${total} 个`,
  loading: '加载中…',
  loadError: '历史版本加载失败，请稍后重试。',
  retry: '重试',
  empty: '还没有历史版本',
  emptyHint: '保存正文后会自动生成。',
  selectPrompt: '选择一个版本查看内容',
  detailLoading: '正在加载版本内容…',
  detailError: '版本内容加载失败',
  noContent: '该版本没有正文内容。',
  preview: '预览',
  diff: '对比当前',
  diffSummary: (counts) =>
    `新增 ${counts.added} · 删除 ${counts.removed} · 修改 ${counts.modified}`,
  diffEmpty: '与当前正文一致。',
  added: '新增',
  removed: '删除',
  modified: '修改',
  loadMore: '加载更多',
  create: '存为版本',
  restore: '恢复到此版本',
  restoring: '恢复中…',
  creating: '保存中…',
  unknownAuthor: '未知作者',
  versionNo: (versionNo) => `V${versionNo}`,
  charCount: (count) => `${count} 字`,
  restoreConfirm: (entry) =>
    `将把「版本 V${entry.versionNo ?? entry.id}」的内容恢复为当前正文，并生成一个新版本。确定恢复吗？`,
  sourceLabels: zhSourceLabels,
}

export const enVersionHistoryViewI18n: VersionHistoryViewI18n = {
  title: 'Version history',
  subtitle: 'Snapshots are kept automatically and can also be saved manually.',
  close: 'Close',
  listTitle: 'Versions',
  total: (total) => `${total}`,
  loading: 'Loading…',
  loadError: 'Failed to load version history. Please retry.',
  retry: 'Retry',
  empty: 'No versions yet',
  emptyHint: 'A version is created after the document is saved.',
  selectPrompt: 'Select a version to view its content',
  detailLoading: 'Loading version content…',
  detailError: 'Failed to load version content',
  noContent: 'This version has no content.',
  preview: 'Preview',
  diff: 'Compare current',
  diffSummary: (counts) =>
    `${counts.added} added · ${counts.removed} removed · ${counts.modified} modified`,
  diffEmpty: 'No changes from the current document.',
  added: 'Added',
  removed: 'Removed',
  modified: 'Modified',
  loadMore: 'Load more',
  create: 'Save version',
  restore: 'Restore this version',
  restoring: 'Restoring…',
  creating: 'Saving…',
  unknownAuthor: 'Unknown author',
  versionNo: (versionNo) => `V${versionNo}`,
  charCount: (count) => `${count} chars`,
  restoreConfirm: (entry) =>
    `Restore version V${entry.versionNo ?? entry.id} as the current document? A new version will be created.`,
  sourceLabels: enSourceLabels,
}

/** locale 字符串或 partial 覆盖；partial 以中文为基准，传 'en' 得到英文完整文案 */
export function resolveVersionHistoryViewI18n(
  input?: string | Partial<VersionHistoryViewI18n> | null,
): VersionHistoryViewI18n {
  if (!input) return zhVersionHistoryViewI18n
  if (typeof input === 'string') {
    return input.toLowerCase().startsWith('en')
      ? enVersionHistoryViewI18n
      : zhVersionHistoryViewI18n
  }
  return {
    ...zhVersionHistoryViewI18n,
    ...input,
    sourceLabels: {
      ...zhVersionHistoryViewI18n.sourceLabels,
      ...(input.sourceLabels || {}),
    },
  }
}
