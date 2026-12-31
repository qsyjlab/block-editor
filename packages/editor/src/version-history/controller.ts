import type {
  VersionHistoryControllerLike,
  VersionHistoryControllerOptions,
  VersionHistoryDiffCounts,
  VersionHistoryDiffRow,
  VersionHistoryEntry,
  VersionHistoryMode,
  VersionHistoryState,
} from './types'

const DEFAULT_PAGE_SIZE = 30
const DEFAULT_MAX_DIFF_ROWS = 80

function emptyCounts(): VersionHistoryDiffCounts {
  return { added: 0, removed: 0, modified: 0 }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return String(error ?? '')
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback
}

function resolvePermission(flag: boolean | (() => boolean) | undefined): boolean {
  if (typeof flag === 'function') {
    try {
      return flag()
    } catch {
      return false
    }
  }
  return flag !== false
}

function mergeEntries(
  previous: VersionHistoryEntry[],
  incoming: VersionHistoryEntry[],
): VersionHistoryEntry[] {
  const seen = new Set(previous.map((entry) => entry.id))
  const merged = [...previous]
  incoming.forEach((entry) => {
    if (seen.has(entry.id)) return
    seen.add(entry.id)
    merged.push(entry)
  })
  return merged
}

function countDiff(rows: VersionHistoryDiffRow[]): VersionHistoryDiffCounts {
  return rows.reduce<VersionHistoryDiffCounts>((counts, row) => {
    counts[row.kind] += 1
    return counts
  }, emptyCounts())
}

/**
 * 历史版本状态机。
 *
 * 不自动加载：宿主在打开抽屉/面板时调用 `load()`，避免组件挂载即请求。
 * 所有异步动作都带 token，快速切换版本或重复打开不会写回过期结果。
 */
export class VersionHistoryController<
  TContent = unknown,
> implements VersionHistoryControllerLike<TContent> {
  private readonly options: VersionHistoryControllerOptions<TContent>
  private readonly pageSize: number
  private readonly maxDiffRows: number
  private readonly listeners = new Set<(state: Readonly<VersionHistoryState<TContent>>) => void>()
  private readonly snapshot: VersionHistoryState<TContent> = {
    status: 'idle',
    entries: [],
    total: 0,
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    hasMore: false,
    loadingMore: false,
    selectedId: null,
    selected: null,
    content: null,
    contentStatus: 'idle',
    mode: 'preview',
    diffRows: [],
    diffCounts: emptyCounts(),
    restoring: false,
    creating: false,
    error: '',
  }

  private listToken = 0
  private contentToken = 0
  private diffToken = 0
  private currentContent: TContent | null = null
  private currentLoaded = false
  private destroyed = false

  constructor(options: VersionHistoryControllerOptions<TContent>) {
    this.options = options
    this.pageSize = normalizePositiveInteger(options.pageSize, DEFAULT_PAGE_SIZE)
    this.maxDiffRows = normalizePositiveInteger(options.maxDiffRows, DEFAULT_MAX_DIFF_ROWS)
    this.snapshot.pageSize = this.pageSize
  }

  public get state(): Readonly<VersionHistoryState<TContent>> {
    return this.snapshot
  }

  public get supportsCreate(): boolean {
    return typeof this.options.source.create === 'function'
  }

  public get supportsRestore(): boolean {
    return typeof this.options.source.restore === 'function'
  }

  public get canCreate(): boolean {
    return this.supportsCreate && resolvePermission(this.options.canCreate)
  }

  public get canRestore(): boolean {
    return this.supportsRestore && resolvePermission(this.options.canRestore)
  }

  public get canDiff(): boolean {
    return Boolean(this.options.diff && this.options.source.current)
  }

  public subscribe(listener: (state: Readonly<VersionHistoryState<TContent>>) => void): () => void {
    if (this.destroyed) return () => undefined
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  public async load(page = 1): Promise<void> {
    if (this.destroyed) return
    const targetPage = Math.max(1, Math.floor(page) || 1)
    const token = ++this.listToken
    if (targetPage === 1) {
      this.currentContent = null
      this.currentLoaded = false
      this.diffToken += 1
    }
    this.patch({ status: 'loading', loadingMore: false, error: '' })

    try {
      const result = await this.options.source.list({
        page: targetPage,
        pageSize: this.pageSize,
      })
      if (this.destroyed || token !== this.listToken) return

      const items = Array.isArray(result.items) ? result.items : []
      const entries = targetPage === 1 ? items : mergeEntries(this.state.entries, items)
      const reportedTotal = Number(result.total)
      const total = Number.isFinite(reportedTotal)
        ? Math.max(0, Math.floor(reportedTotal))
        : entries.length
      const selected = this.state.selectedId
        ? entries.find((entry) => entry.id === this.state.selectedId) || null
        : null

      this.patch({
        status: 'ready',
        entries,
        total: Math.max(total, entries.length),
        page: targetPage,
        hasMore: entries.length < Math.max(total, entries.length),
        selectedId: selected ? selected.id : null,
        selected,
      })

      if (targetPage !== 1) return

      if (!entries.length) {
        this.clearSelection()
        return
      }

      if (selected) {
        const needsReload = this.state.contentStatus !== 'ready'
        await this.select(selected.id, { force: needsReload })
        if (!needsReload && this.state.mode === 'diff') {
          await this.refreshDiff()
        }
        return
      }

      await this.select(entries[0].id)
    } catch (error) {
      if (this.destroyed || token !== this.listToken) return
      this.patch({ status: 'error', error: errorText(error) })
      this.reportError(error, 'list')
    }
  }

  public async loadMore(): Promise<void> {
    if (this.destroyed) return
    if (this.state.status === 'loading' || this.state.loadingMore || !this.state.hasMore) {
      return
    }

    const token = ++this.listToken
    const targetPage = this.state.page + 1
    this.patch({ loadingMore: true, error: '' })

    try {
      const result = await this.options.source.list({
        page: targetPage,
        pageSize: this.pageSize,
      })
      if (this.destroyed || token !== this.listToken) return

      const entries = mergeEntries(this.state.entries, result.items || [])
      const reportedTotal = Number(result.total)
      const total = Number.isFinite(reportedTotal)
        ? Math.max(0, Math.floor(reportedTotal))
        : entries.length
      this.patch({
        status: 'ready',
        entries,
        total: Math.max(total, entries.length),
        page: targetPage,
        hasMore: entries.length < Math.max(total, entries.length),
        loadingMore: false,
      })
    } catch (error) {
      if (this.destroyed || token !== this.listToken) return
      this.patch({ loadingMore: false, error: errorText(error) })
      this.reportError(error, 'list')
    }
  }

  public async select(entryId: string, options: { force?: boolean } = {}): Promise<void> {
    if (this.destroyed) return
    const entry = this.state.entries.find((item) => item.id === entryId)
    if (!entry) return

    const same = this.state.selectedId === entryId
    if (same && !options.force && this.state.contentStatus === 'ready') {
      this.patch({ selected: entry })
      return
    }

    const token = ++this.contentToken
    this.diffToken += 1
    this.patch({
      selectedId: entryId,
      selected: entry,
      content: null,
      contentStatus: 'loading',
      diffRows: [],
      diffCounts: emptyCounts(),
      error: '',
    })

    try {
      const content = await this.options.source.load(entry)
      if (this.destroyed || token !== this.contentToken) return
      this.patch({ content, contentStatus: 'ready' })
      if (this.state.mode === 'diff') {
        await this.refreshDiff()
      }
    } catch (error) {
      if (this.destroyed || token !== this.contentToken) return
      this.patch({
        content: null,
        contentStatus: 'error',
        diffRows: [],
        diffCounts: emptyCounts(),
        error: errorText(error),
      })
      this.reportError(error, 'content')
    }
  }

  public async setMode(mode: VersionHistoryMode): Promise<void> {
    if (this.destroyed) return
    if (mode === 'diff' && !this.canDiff) return
    this.patch({ mode, error: '' })
    if (mode === 'diff') {
      await this.refreshDiff()
    }
  }

  public async create(label?: string): Promise<void> {
    if (this.destroyed || this.state.creating || !this.canCreate) return
    const create = this.options.source.create
    if (!create) return

    this.patch({ creating: true, error: '' })
    try {
      await create(label?.trim() || undefined)
      if (this.destroyed) return
      await this.options.onCreated?.(null)
      if (this.destroyed) return
      this.currentContent = null
      this.currentLoaded = false
      this.resetSelection()
      await this.load(1)
    } catch (error) {
      if (this.destroyed) return
      this.patch({ error: errorText(error) })
      this.reportError(error, 'create')
    } finally {
      if (!this.destroyed) this.patch({ creating: false })
    }
  }

  public async restore(): Promise<void> {
    const entry = this.state.selected
    if (this.destroyed || this.state.restoring || !entry || !this.canRestore) return
    const restore = this.options.source.restore
    if (!restore) return

    this.patch({ restoring: true, error: '' })
    try {
      await restore(entry)
      if (this.destroyed) return
      this.currentContent = null
      this.currentLoaded = false
      await this.options.onRestored?.(entry)
      if (this.destroyed) return
      this.resetSelection()
      await this.load(1)
    } catch (error) {
      if (this.destroyed) return
      this.patch({ error: errorText(error) })
      this.reportError(error, 'restore')
    } finally {
      if (!this.destroyed) this.patch({ restoring: false })
    }
  }

  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.listToken += 1
    this.contentToken += 1
    this.diffToken += 1
    this.listeners.clear()
  }

  private async refreshDiff(): Promise<void> {
    const diff = this.options.diff
    const current = this.options.source.current
    const content = this.state.content
    if (!diff || !current || content === null) {
      this.patch({ diffRows: [], diffCounts: emptyCounts() })
      return
    }

    const token = ++this.diffToken
    try {
      if (!this.currentLoaded) {
        const nextCurrent = await current()
        if (this.destroyed || token !== this.diffToken) return
        this.currentContent = nextCurrent
        this.currentLoaded = true
      }

      const rows = diff(content, this.currentContent)
      if (this.destroyed || token !== this.diffToken) return
      const visibleRows = Array.isArray(rows) ? rows.slice(0, this.maxDiffRows) : []
      this.patch({
        diffRows: visibleRows,
        diffCounts: countDiff(visibleRows),
        error: '',
      })
    } catch (error) {
      if (this.destroyed || token !== this.diffToken) return
      this.patch({
        diffRows: [],
        diffCounts: emptyCounts(),
        error: errorText(error),
      })
      this.reportError(error, 'diff')
    }
  }

  private clearSelection(): void {
    this.contentToken += 1
    this.diffToken += 1
    this.patch({
      selectedId: null,
      selected: null,
      content: null,
      contentStatus: 'idle',
      diffRows: [],
      diffCounts: emptyCounts(),
    })
  }

  /** 创建/恢复会产生新版本，重新加载后默认选中最新一条 */
  private resetSelection(): void {
    this.clearSelection()
  }

  private patch(partial: Partial<VersionHistoryState<TContent>>): void {
    if (this.destroyed) return
    Object.assign(this.snapshot, partial)
    this.listeners.forEach((listener) => {
      try {
        listener(this.state)
      } catch {
        // 单个宿主 renderer 抛错不应中断 controller 状态
      }
    })
  }

  private reportError(
    error: unknown,
    phase: 'list' | 'content' | 'diff' | 'restore' | 'create',
  ): void {
    try {
      this.options.onError?.(error, phase)
    } catch {
      // 忽略宿主错误回调自身的异常
    }
  }
}
