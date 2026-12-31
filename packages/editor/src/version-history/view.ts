import { resolveVersionHistoryViewI18n } from './i18n'
import type {
  VersionHistoryControllerLike,
  VersionHistoryDiffRow,
  VersionHistoryEntry,
  VersionHistoryState,
  VersionHistoryViewI18n,
  VersionHistoryViewOptions,
  VersionHistoryViewSlotContext,
} from './types'

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  return node
}

function appendContent(parent: HTMLElement, content: Node | string | null | undefined): void {
  if (content == null) return
  if (typeof content === 'string') {
    parent.appendChild(document.createTextNode(content))
    return
  }
  parent.appendChild(content)
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return Boolean(
    value &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function',
  )
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatEntryTime(value: number | string | undefined): string {
  if (value == null || value === '') return ''
  if (typeof value === 'number') {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
      date.getHours(),
    )}:${pad2(date.getMinutes())}`
  }
  return value.replace('T', ' ').slice(0, 16)
}

function safeSourceKey(source: string): string {
  const key = source.toLowerCase().replace(/[^a-z0-9_-]/g, '')
  return key || 'unknown'
}

/**
 * 历史版本默认渲染器。
 *
 * 只依赖 controller 的公开状态/动作，不依赖 EditorCore；宿主可以：
 * - 直接使用本类作为默认 UI；
 * - 通过 slots 局部替换；
 * - 或完全不使用本类，只订阅 controller 自己渲染。
 */
export class VersionHistoryView<TContent = unknown> {
  private readonly options: VersionHistoryViewOptions<TContent>
  private readonly i18n: VersionHistoryViewI18n
  private readonly root: HTMLElement
  private unsubscribe: (() => void) | null = null
  private actionPending = false
  private destroyed = false

  constructor(options: VersionHistoryViewOptions<TContent>) {
    this.options = options
    this.i18n = resolveVersionHistoryViewI18n(options.i18n)
    this.root = el('div', `be-vh be-vh--${options.variant || 'inline'}`)
    this.root.dataset.beVersionHistoryView = 'true'
    this.root.setAttribute('role', 'region')
    this.root.setAttribute('aria-label', this.i18n.title)
    this.root.tabIndex = -1
    this.root.addEventListener('click', this.handleClick)
    this.root.addEventListener('keydown', this.handleKeydown)

    options.container.replaceChildren(this.root)
    this.unsubscribe = options.controller.subscribe(() => this.render())
  }

  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.unsubscribe?.()
    this.unsubscribe = null
    this.root.removeEventListener('click', this.handleClick)
    this.root.removeEventListener('keydown', this.handleKeydown)
    this.root.remove()
  }

  private get slotContext(): VersionHistoryViewSlotContext<TContent> {
    return {
      controller: this.options.controller,
      state: this.options.controller.state,
      i18n: this.i18n,
    }
  }

  private render(): void {
    if (this.destroyed) return
    const state = this.options.controller.state
    this.root.replaceChildren()
    if (this.options.showHeader !== false) {
      this.root.appendChild(this.renderHeader())
    }
    if (state.error && state.status === 'ready' && state.contentStatus !== 'error') {
      this.root.appendChild(this.renderErrorBanner(state.error))
    }
    this.root.appendChild(this.renderBody(state))
    if (this.options.showFooter !== false) {
      const footer = this.renderFooter(state)
      if (footer) this.root.appendChild(footer)
    }
  }

  private renderErrorBanner(message: string): HTMLElement {
    const banner = el('div', 'be-vh__error')
    banner.setAttribute('role', 'alert')
    banner.textContent = message
    return banner
  }

  private renderHeader(): HTMLElement {
    const header = el('header', 'be-vh__header')
    const custom = this.options.slots?.header?.(this.slotContext)
    if (custom != null) {
      appendContent(header, custom)
      return header
    }

    const titles = el('div', 'be-vh__header-titles')
    const title = el('h2', 'be-vh__title')
    title.textContent = this.i18n.title
    const subtitle = el('p', 'be-vh__subtitle')
    subtitle.textContent = this.i18n.subtitle
    titles.append(title, subtitle)
    header.appendChild(titles)

    if (this.options.onClose) {
      const close = el('button', 'be-vh__icon-btn be-vh__close')
      close.type = 'button'
      close.dataset.beVhAction = 'close'
      close.setAttribute('aria-label', this.i18n.close)
      close.title = this.i18n.close
      close.textContent = '×'
      header.appendChild(close)
    }
    return header
  }

  private renderBody(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const body = el('div', 'be-vh__body')
    body.append(this.renderList(state), this.renderPreview(state))
    return body
  }

  private renderList(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const list = el('aside', 'be-vh__list')
    const head = el('div', 'be-vh__list-head')
    const label = el('span')
    label.textContent = this.i18n.listTitle
    const total = el('span')
    total.textContent = this.i18n.total(state.total)
    head.append(label, total)
    list.appendChild(head)

    if (state.status === 'error') {
      list.appendChild(this.renderState(this.i18n.loadError, this.i18n.retry, 'retry-list'))
      return list
    }

    if (state.status === 'loading' && state.entries.length === 0) {
      list.appendChild(this.renderState(this.i18n.loading))
      return list
    }

    if (state.entries.length === 0) {
      const custom = this.options.slots?.empty?.(this.slotContext)
      if (custom != null) {
        appendContent(list, custom)
        return list
      }
      const empty = this.renderState(this.i18n.empty, undefined)
      const hint = el('div', 'be-vh__state-hint')
      hint.textContent = this.i18n.emptyHint
      empty.appendChild(hint)
      list.appendChild(empty)
      return list
    }

    state.entries.forEach((entry) => {
      list.appendChild(this.renderListItem(entry, state))
    })

    if (state.hasMore) {
      const more = el('button', 'be-vh__link-btn be-vh__load-more')
      more.type = 'button'
      more.dataset.beVhAction = 'load-more'
      more.disabled = state.loadingMore
      more.textContent = state.loadingMore ? this.i18n.loading : this.i18n.loadMore
      list.appendChild(more)
    }

    return list
  }

  private renderListItem(
    entry: VersionHistoryEntry,
    state: Readonly<VersionHistoryState<TContent>>,
  ): HTMLElement {
    const custom = this.options.slots?.listItem?.(entry, this.slotContext)
    if (custom != null) {
      if (typeof custom === 'string') {
        const wrapper = el('div', 'be-vh__item-custom')
        wrapper.textContent = custom
        return wrapper
      }
      return custom as unknown as HTMLElement
    }

    const item = el('button', 'be-vh__item')
    item.type = 'button'
    item.dataset.beVhAction = 'select'
    item.dataset.entryId = entry.id
    if (state.selectedId === entry.id) {
      item.classList.add('is-active')
      item.setAttribute('aria-current', 'true')
    }

    const top = el('span', 'be-vh__item-top')
    const version = el('b', 'be-vh__item-version')
    version.textContent = entry.versionNo != null ? this.i18n.versionNo(entry.versionNo) : entry.id
    top.appendChild(version)
    if (entry.source) {
      const source = el('span', `be-vh__source is-${safeSourceKey(entry.source)}`)
      source.textContent = this.i18n.sourceLabels[entry.source] || entry.source
      top.appendChild(source)
    }
    item.appendChild(top)

    if (entry.label) {
      const label = el('span', 'be-vh__item-label')
      label.textContent = entry.label
      item.appendChild(label)
    }

    const author = entry.authorName?.trim() || this.i18n.unknownAuthor
    const time = formatEntryTime(entry.createdAt)
    const meta = el('span', 'be-vh__item-meta')
    meta.textContent = time ? `${author} · ${time}` : author
    item.appendChild(meta)

    if (typeof entry.charCount === 'number') {
      const chars = el('span', 'be-vh__item-meta')
      chars.textContent = this.i18n.charCount(entry.charCount)
      item.appendChild(chars)
    }

    return item
  }

  private renderPreview(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const preview = el('section', 'be-vh__preview')
    const entry = state.selected
    if (!entry) {
      preview.appendChild(this.renderState(this.i18n.selectPrompt))
      return preview
    }

    const head = el('header', 'be-vh__preview-head')
    const heading = el('div', 'be-vh__preview-heading')
    const titleRow = el('h3', 'be-vh__preview-title')
    titleRow.textContent = entry.versionNo != null ? this.i18n.versionNo(entry.versionNo) : entry.id
    if (entry.label) {
      const label = el('span', 'be-vh__preview-label')
      label.textContent = entry.label
      titleRow.appendChild(label)
    }
    const meta = el('p', 'be-vh__preview-meta')
    const author = entry.authorName?.trim() || this.i18n.unknownAuthor
    const time = formatEntryTime(entry.createdAt)
    meta.textContent = time ? `${author} · ${time}` : author
    heading.append(titleRow, meta)
    head.appendChild(heading)

    if (this.options.controller.canDiff) {
      head.appendChild(this.renderTabs(state))
    }
    preview.appendChild(head)

    if (state.contentStatus === 'loading') {
      preview.appendChild(this.renderState(this.i18n.detailLoading))
      return preview
    }

    if (state.contentStatus === 'error') {
      preview.appendChild(this.renderState(this.i18n.detailError, this.i18n.retry, 'retry-detail'))
      return preview
    }

    if (state.contentStatus !== 'ready') {
      preview.appendChild(this.renderState(this.i18n.selectPrompt))
      return preview
    }

    if (state.mode === 'diff' && this.options.controller.canDiff) {
      preview.appendChild(this.renderDiff(state))
      return preview
    }

    preview.appendChild(this.renderContentHost(state))
    return preview
  }

  private renderTabs(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const tabs = el('div', 'be-vh__tabs')
    const modes: Array<{ mode: 'preview' | 'diff'; label: string }> = [
      { mode: 'preview', label: this.i18n.preview },
      { mode: 'diff', label: this.i18n.diff },
    ]
    modes.forEach(({ mode, label }) => {
      const tab = el('button', 'be-vh__tab')
      tab.type = 'button'
      tab.dataset.beVhAction = mode === 'preview' ? 'mode-preview' : 'mode-diff'
      tab.textContent = label
      const active = state.mode === mode
      if (active) tab.classList.add('is-active')
      tab.setAttribute('aria-pressed', String(active))
      tabs.appendChild(tab)
    })
    return tabs
  }

  private renderContentHost(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const host = el('div', 'be-vh__content')
    const content = state.content
    if (content === null) {
      host.appendChild(this.renderState(this.i18n.noContent))
      return host
    }

    const slot = this.options.slots?.preview
    if (slot) {
      const custom = slot(content, host, this.slotContext)
      if (custom != null) appendContent(host, custom)
      return host
    }

    if (this.options.renderPreview) {
      try {
        const result = this.options.renderPreview(host, content)
        if (isPromiseLike(result)) {
          void Promise.resolve(result).catch(() => {
            if (!this.destroyed) {
              host.replaceChildren(this.renderState(this.i18n.detailError))
            }
          })
        }
      } catch {
        host.replaceChildren(this.renderState(this.i18n.detailError))
      }
      return host
    }

    if (typeof content === 'string') {
      host.textContent = content
      return host
    }

    const fallback = el('pre', 'be-vh__fallback')
    try {
      fallback.textContent = JSON.stringify(content, null, 2)
    } catch {
      fallback.textContent = String(content)
    }
    host.appendChild(fallback)
    return host
  }

  private renderDiff(state: Readonly<VersionHistoryState<TContent>>): HTMLElement {
    const diff = el('div', 'be-vh__diff')
    const summary = el('div', 'be-vh__diff-summary')
    summary.textContent = this.i18n.diffSummary(state.diffCounts)
    diff.appendChild(summary)

    const custom = this.options.slots?.diff?.(state.diffRows, this.slotContext)
    if (custom != null) {
      appendContent(diff, custom)
      return diff
    }

    if (state.diffRows.length === 0) {
      diff.appendChild(this.renderState(this.i18n.diffEmpty))
      return diff
    }

    const list = el('ul', 'be-vh__diff-list')
    state.diffRows.forEach((row) => {
      list.appendChild(this.renderDiffRow(row))
    })
    diff.appendChild(list)
    return diff
  }

  private renderDiffRow(row: VersionHistoryDiffRow): HTMLElement {
    const item = el('li', `be-vh__diff-row is-${row.kind}`)
    const kind = el('span', 'be-vh__diff-kind')
    kind.textContent =
      row.kind === 'added'
        ? this.i18n.added
        : row.kind === 'removed'
          ? this.i18n.removed
          : this.i18n.modified
    const text = el('div', 'be-vh__diff-text')
    const label = el('p')
    label.textContent = row.label
    text.appendChild(label)
    if (row.kind === 'modified' && row.before) {
      const before = el('p', 'be-vh__diff-before')
      before.textContent = `原：${row.before}`
      text.appendChild(before)
    }
    item.append(kind, text)
    return item
  }

  private renderFooter(state: Readonly<VersionHistoryState<TContent>>): HTMLElement | null {
    const controller = this.options.controller
    const extra = this.options.slots?.footerExtra?.(this.slotContext)
    const footer = el('footer', 'be-vh__footer')
    if (extra != null) appendContent(footer, extra)

    if (!controller.supportsCreate && !controller.supportsRestore && extra == null) {
      return null
    }

    const spacer = el('span', 'be-vh__footer-spacer')
    footer.appendChild(spacer)

    if (controller.supportsCreate) {
      const create = el('button', 'be-vh__btn be-vh__btn--ghost')
      create.type = 'button'
      create.dataset.beVhAction = 'create'
      create.disabled = !controller.canCreate || state.creating
      create.textContent = state.creating ? this.i18n.creating : this.i18n.create
      footer.appendChild(create)
    }

    if (controller.supportsRestore) {
      const restore = el('button', 'be-vh__btn be-vh__btn--primary')
      restore.type = 'button'
      restore.dataset.beVhAction = 'restore'
      restore.disabled = !controller.canRestore || !state.selected || state.restoring
      restore.textContent = state.restoring ? this.i18n.restoring : this.i18n.restore
      footer.appendChild(restore)
    }

    return footer
  }

  private renderState(
    text: string,
    retryLabel?: string,
    retryAction?: 'retry-list' | 'retry-detail',
  ): HTMLElement {
    const state = el('div', 'be-vh__state')
    const message = el('span')
    message.textContent = text
    state.appendChild(message)
    if (retryLabel && retryAction) {
      const retry = el('button', 'be-vh__link-btn')
      retry.type = 'button'
      retry.dataset.beVhAction = retryAction
      retry.textContent = retryLabel
      state.appendChild(retry)
    }
    return state
  }

  private readonly handleClick = (event: MouseEvent): void => {
    if (this.destroyed) return
    const target = event.target
    if (!(target instanceof Element)) return
    const actionNode = target.closest<HTMLElement>('[data-be-vh-action]')
    if (!actionNode || !this.root.contains(actionNode)) return
    if (actionNode instanceof HTMLButtonElement && actionNode.disabled) return

    const action = actionNode.dataset.beVhAction
    if (!action) return
    event.preventDefault()

    switch (action) {
      case 'close':
        this.options.onClose?.()
        break
      case 'select': {
        const entryId = actionNode.dataset.entryId
        if (entryId) void this.options.controller.select(entryId)
        break
      }
      case 'mode-preview':
        void this.options.controller.setMode('preview')
        break
      case 'mode-diff':
        void this.options.controller.setMode('diff')
        break
      case 'retry-list':
        void this.options.controller.load()
        break
      case 'retry-detail': {
        const entryId = this.options.controller.state.selectedId
        if (entryId) void this.options.controller.select(entryId, { force: true })
        break
      }
      case 'load-more':
        void this.options.controller.loadMore()
        break
      case 'create':
        void this.handleCreate()
        break
      case 'restore':
        void this.handleRestore()
        break
      default:
        break
    }
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    if (!this.options.onClose) return
    event.preventDefault()
    event.stopPropagation()
    this.options.onClose()
  }

  private async handleCreate(): Promise<void> {
    const controller = this.options.controller
    if (this.actionPending || controller.state.creating || !controller.canCreate) return
    this.actionPending = true
    try {
      const label = await this.options.promptCreateLabel?.()
      if (label === null) return
      await controller.create(label || undefined)
    } catch {
      // 宿主弹框取消或抛错：不改变 controller 状态
    } finally {
      this.actionPending = false
    }
  }

  private async handleRestore(): Promise<void> {
    const controller: VersionHistoryControllerLike<TContent> = this.options.controller
    const entry = controller.state.selected
    if (this.actionPending || controller.state.restoring || !entry || !controller.canRestore) {
      return
    }
    this.actionPending = true
    try {
      const confirmed = this.options.confirmRestore
        ? await this.options.confirmRestore(entry)
        : window.confirm(this.i18n.restoreConfirm(entry))
      if (!confirmed) return
      await controller.restore()
    } catch {
      // 宿主确认框取消或抛错：不触发恢复
    } finally {
      this.actionPending = false
    }
  }
}
