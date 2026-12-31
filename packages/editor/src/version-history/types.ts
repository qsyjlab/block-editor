/**
 * 历史版本浏览能力的公共契约。
 *
 * 该模块不依赖 EditorCore / Tiptap / DOM：
 * - 数据由宿主通过 `VersionHistorySource` 注入（REST、本地快照、其他存储均可）；
 * - `VersionHistoryController` 只负责列表、选中、预览/diff、恢复/创建的状态；
 * - 渲染由 `VersionHistoryView` 或宿主自定义 renderer 完成。
 */

export interface VersionHistoryEntry {
  /** 宿主稳定 id；服务端版本可用 versionNo 字符串 */
  id: string
  versionNo?: number
  label?: string
  source?: string
  authorName?: string
  createdAt?: number | string
  charCount?: number
  blockCount?: number
  /** 宿主扩展字段，内核不消费 */
  meta?: Record<string, unknown>
}

export interface VersionHistoryListQuery {
  page: number
  pageSize: number
}

export interface VersionHistoryPage {
  items: VersionHistoryEntry[]
  total: number
}

export interface VersionHistorySource<TContent = unknown> {
  /** 分页列表；view/controller 不关心数据来自 REST 还是本地快照 */
  list(query: VersionHistoryListQuery): Promise<VersionHistoryPage>
  /** 读取单版本完整内容；返回 null 表示该版本无正文 */
  load(entry: VersionHistoryEntry): Promise<TContent | null>
  /** diff 基准；不提供则隐藏「对比」入口 */
  current?(): Promise<TContent | null>
  /** 手动存版本；不提供则隐藏「存为版本」入口 */
  create?(label?: string): Promise<void>
  /** 恢复版本；由宿主完成落库/索引/审计，成功后自行 reload 编辑器 */
  restore?(entry: VersionHistoryEntry): Promise<void>
}

export type VersionHistoryMode = 'preview' | 'diff'

export type VersionHistoryDiffKind = 'added' | 'removed' | 'modified'

export interface VersionHistoryDiffRow {
  kind: VersionHistoryDiffKind
  label: string
  before?: string
}

export interface VersionHistoryDiffCounts {
  added: number
  removed: number
  modified: number
}

export type VersionHistoryListStatus = 'idle' | 'loading' | 'ready' | 'error'
export type VersionHistoryContentStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface VersionHistoryState<TContent = unknown> {
  status: VersionHistoryListStatus
  entries: VersionHistoryEntry[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
  loadingMore: boolean
  selectedId: string | null
  selected: VersionHistoryEntry | null
  content: TContent | null
  contentStatus: VersionHistoryContentStatus
  mode: VersionHistoryMode
  diffRows: VersionHistoryDiffRow[]
  diffCounts: VersionHistoryDiffCounts
  restoring: boolean
  creating: boolean
  error: string
}

export interface VersionHistoryControllerOptions<TContent = unknown> {
  source: VersionHistorySource<TContent>
  pageSize?: number
  /** 权限可传函数，便于宿主在打开期间动态变化 */
  canRestore?: boolean | (() => boolean)
  canCreate?: boolean | (() => boolean)
  /**
   * 版本内容与当前正文的 diff。返回行由 controller 截断到 maxDiffRows；
   * 不提供则隐藏 diff 入口。
   */
  diff?: (content: TContent, current: TContent | null) => VersionHistoryDiffRow[]
  maxDiffRows?: number
  /** 恢复成功后回调（宿主在这里关闭抽屉、reload 正文等） */
  onRestored?: (entry: VersionHistoryEntry) => void | Promise<void>
  /** 手动创建版本成功后回调 */
  onCreated?: (entry: VersionHistoryEntry | null) => void | Promise<void>
  onError?: (error: unknown, phase: 'list' | 'content' | 'diff' | 'restore' | 'create') => void
}

export interface VersionHistoryViewI18n {
  title: string
  subtitle: string
  close: string
  listTitle: string
  total: (total: number) => string
  loading: string
  loadError: string
  retry: string
  empty: string
  emptyHint: string
  selectPrompt: string
  detailLoading: string
  detailError: string
  noContent: string
  preview: string
  diff: string
  diffSummary: (counts: VersionHistoryDiffCounts) => string
  diffEmpty: string
  added: string
  removed: string
  modified: string
  loadMore: string
  create: string
  restore: string
  restoring: string
  creating: string
  unknownAuthor: string
  versionNo: (versionNo: number) => string
  charCount: (count: number) => string
  restoreConfirm: (entry: VersionHistoryEntry) => string
  sourceLabels: Record<string, string>
}

export interface VersionHistoryViewSlotContext<TContent = unknown> {
  controller: VersionHistoryControllerLike<TContent>
  state: Readonly<VersionHistoryState<TContent>>
  i18n: VersionHistoryViewI18n
}

export interface VersionHistoryViewSlots<TContent = unknown> {
  header?: (ctx: VersionHistoryViewSlotContext<TContent>) => Node | string | null
  listItem?: (
    entry: VersionHistoryEntry,
    ctx: VersionHistoryViewSlotContext<TContent>,
  ) => Node | string | null
  preview?: (
    content: TContent,
    host: HTMLElement,
    ctx: VersionHistoryViewSlotContext<TContent>,
  ) => Node | string | void | null
  diff?: (
    rows: VersionHistoryDiffRow[],
    ctx: VersionHistoryViewSlotContext<TContent>,
  ) => Node | string | null
  empty?: (ctx: VersionHistoryViewSlotContext<TContent>) => Node | string | null
  footerExtra?: (ctx: VersionHistoryViewSlotContext<TContent>) => Node | string | null
}

export interface VersionHistoryViewOptions<TContent = unknown> {
  container: HTMLElement
  controller: VersionHistoryControllerLike<TContent>
  /** inline：填满宿主容器；overlay：由宿主负责定位，本类只加修饰类 */
  variant?: 'inline' | 'overlay'
  showHeader?: boolean
  showFooter?: boolean
  onClose?: () => void
  /** 外部预览渲染；不提供时退化为纯文本/JSON 兜底 */
  renderPreview?: (host: HTMLElement, content: TContent) => void | Promise<void>
  /** 手动存版本前的命名提示；null 表示取消，undefined 表示不填 */
  promptCreateLabel?: () => Promise<string | null | undefined> | string | null | undefined
  /** 恢复前确认；默认 window.confirm */
  confirmRestore?: (entry: VersionHistoryEntry) => Promise<boolean> | boolean
  slots?: VersionHistoryViewSlots<TContent>
  i18n?: string | Partial<VersionHistoryViewI18n>
}

/** view 只需要 controller 的公开状态/动作，避免测试里构造完整实例的类型耦合 */
export interface VersionHistoryControllerLike<TContent = unknown> {
  readonly state: Readonly<VersionHistoryState<TContent>>
  readonly canCreate: boolean
  readonly canRestore: boolean
  readonly supportsCreate: boolean
  readonly supportsRestore: boolean
  readonly canDiff: boolean
  subscribe(listener: (state: Readonly<VersionHistoryState<TContent>>) => void): () => void
  load(page?: number): Promise<void>
  loadMore(): Promise<void>
  select(entryId: string, options?: { force?: boolean }): Promise<void>
  setMode(mode: VersionHistoryMode): Promise<void>
  create(label?: string): Promise<void>
  restore(): Promise<void>
}
