import type { JSONContent } from '@tiptap/core'
import { DOMSerializer, Node as PMNode } from 'prosemirror-model'
import type { EditorCore } from '../../core/EditorCore'
import type { VersionSnapshotMeta } from '../../core/VersionHistory'
import type { VersionHistoryPanelI18n } from '../../i18n'
import { resolveUILayerHost } from '../layer-root'
import { icons } from '../toolbar/icons'

const PANEL_WIDTH = 248
const DAY_MS = 24 * 60 * 60 * 1000

let activePanel: VersionHistoryPanel | null = null

interface HistoryGroup {
  key: string
  label: string
  items: Array<{ entry: VersionSnapshotMeta; index: number }>
}

function startOfDay(ts: number) {
  const date = new Date(ts)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function normalizeBlockText(text: string) {
  return text.replace(/\s+/g, '')
}

function nodeText(node: JSONContent): string {
  if (typeof node.text === 'string') return node.text
  if (node.type === 'image') {
    return typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
  }
  if (Array.isArray(node.content)) return node.content.map((item) => nodeText(item)).join('')
  return ''
}

function collectBlockTexts(content: JSONContent | null): Set<string> {
  const texts = new Set<string>()
  const blocks = Array.isArray(content?.content) ? content.content : []
  blocks.forEach((block) => {
    const text = normalizeBlockText(nodeText(block))
    if (text) texts.add(text)
  })
  return texts
}

/**
 * 飞书式历史记录：右侧版本列表 + 主画布只读预览 + 顶部返回/翻页 banner。
 * 数据仍来自 VersionHistoryManager，预览只做静态渲染，不写回编辑器。
 *
 * @deprecated 0.0.7 起默认工具栏入口已移除，本面板暂时下线；
 * 历史能力请使用 `versionHistory` 外部 source + `VersionHistoryController` / `VersionHistoryView`。
 */
export class VersionHistoryPanel {
  private readonly core: EditorCore
  private readonly i18n: VersionHistoryPanelI18n
  private readonly locale: string

  private entries: VersionSnapshotMeta[] = []
  private selectedIndex = 0
  private opened = false
  private previousEditable = true

  private host: HTMLElement | null = null
  private panel: HTMLElement | null = null
  private listRoot: HTMLElement | null = null
  private preview: HTMLElement | null = null
  private previewScroll: HTMLElement | null = null
  private recordLabel: HTMLElement | null = null
  private prevButton: HTMLButtonElement | null = null
  private nextButton: HTMLButtonElement | null = null

  private readonly handleResize = () => this.applyLayout()
  private readonly handleEditorDestroy = () => this.close(false, false)
  private readonly handleKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    this.close()
  }

  constructor(core: EditorCore, i18n: VersionHistoryPanelI18n, locale?: string) {
    this.core = core
    this.i18n = i18n
    this.locale = locale || this.core.i18n.locale
  }

  public open() {
    if (this.opened) return
    if (activePanel && activePanel !== this) activePanel.close(false)
    this.opened = true
    activePanel = this

    const editorElement = this.core.editor.options.element as HTMLElement
    const uiRoot = editorElement.closest('[data-be-ui-root="true"]') as HTMLElement | null
    this.host = resolveUILayerHost('overlay', uiRoot || editorElement)

    this.previousEditable = this.core.editor.isEditable
    this.core.setEditable(false)

    this.buildDom()
    this.refresh()
    this.applyLayout()

    window.addEventListener('resize', this.handleResize)
    window.addEventListener('keydown', this.handleKeydown, true)
    this.core.editor.on('destroy', this.handleEditorDestroy)
  }

  public close(focusEditor = true, restoreEditable = true) {
    if (!this.opened) return
    this.opened = false
    if (activePanel === this) activePanel = null

    window.removeEventListener('resize', this.handleResize)
    window.removeEventListener('keydown', this.handleKeydown, true)
    this.core.editor.off('destroy', this.handleEditorDestroy)

    this.panel?.remove()
    this.preview?.remove()
    this.panel = null
    this.preview = null
    this.listRoot = null
    this.previewScroll = null
    this.recordLabel = null
    this.prevButton = null
    this.nextButton = null
    this.host = null

    if (restoreEditable) this.core.setEditable(this.previousEditable)
    if (focusEditor) this.core.editor.commands.focus()
  }

  public destroy() {
    this.close(false)
  }

  private buildDom() {
    if (!this.host) return

    const panel = document.createElement('aside')
    panel.className = 'be-history-panel'
    panel.dataset.beHistoryPanel = 'true'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', this.i18n.panelTitle)

    const header = document.createElement('div')
    header.className = 'be-history-panel-header'

    const title = document.createElement('div')
    title.className = 'be-history-panel-title'
    title.textContent = this.i18n.panelTitle

    const closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.className = 'be-history-icon-btn'
    closeButton.setAttribute('aria-label', this.i18n.closeAriaLabel)
    closeButton.innerHTML = icons.close
    closeButton.addEventListener('click', () => this.close())

    header.append(title, closeButton)

    const list = document.createElement('div')
    list.className = 'be-history-list'
    this.listRoot = list

    panel.append(header, list)

    const preview = document.createElement('div')
    preview.className = 'be-history-preview'
    preview.dataset.beHistoryPreview = 'true'

    const banner = document.createElement('div')
    banner.className = 'be-history-banner'

    const restoreButton = document.createElement('button')
    restoreButton.type = 'button'
    restoreButton.className = 'be-history-restore-btn'
    restoreButton.textContent = this.i18n.returnToThisVersion
    restoreButton.addEventListener('click', () => this.restoreSelected())

    const pager = document.createElement('div')
    pager.className = 'be-history-pager'

    const recordLabel = document.createElement('span')
    recordLabel.className = 'be-history-record-label'
    this.recordLabel = recordLabel

    const prevButton = document.createElement('button')
    prevButton.type = 'button'
    prevButton.className = 'be-history-icon-btn'
    prevButton.setAttribute('aria-label', this.i18n.previousVersion)
    prevButton.textContent = '‹'
    prevButton.addEventListener('click', () => this.move(-1))

    const nextButton = document.createElement('button')
    nextButton.type = 'button'
    nextButton.className = 'be-history-icon-btn'
    nextButton.setAttribute('aria-label', this.i18n.nextVersion)
    nextButton.textContent = '›'
    nextButton.addEventListener('click', () => this.move(1))

    this.prevButton = prevButton
    this.nextButton = nextButton
    pager.append(recordLabel, prevButton, nextButton)
    banner.append(restoreButton, pager)

    const scroll = document.createElement('div')
    scroll.className = 'be-history-preview-scroll'
    scroll.addEventListener('click', (event) => {
      const anchor = (event.target as HTMLElement | null)?.closest('a')
      if (anchor) event.preventDefault()
    })
    this.previewScroll = scroll

    preview.append(banner, scroll)

    this.panel = panel
    this.preview = preview
    this.host.append(preview, panel)

    requestAnimationFrame(() => {
      list.querySelector<HTMLElement>('[data-be-history-selected="true"]')?.scrollIntoView({
        block: 'nearest',
      })
    })
  }

  private refresh() {
    this.entries = this.core.versionHistory.listSnapshots()
    if (this.selectedIndex > this.entries.length - 1) {
      this.selectedIndex = Math.max(this.entries.length - 1, 0)
    }
    this.renderList()
    this.renderPreview()
  }

  private renderList() {
    const list = this.listRoot
    if (!list) return
    list.innerHTML = ''

    if (this.entries.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'be-history-empty'
      empty.textContent = this.i18n.noSnapshots
      list.appendChild(empty)
      return
    }

    this.groupEntries().forEach((group) => {
      const groupTitle = document.createElement('div')
      groupTitle.className = 'be-history-group-title'
      groupTitle.textContent = group.label
      list.appendChild(groupTitle)

      group.items.forEach(({ entry, index }) => {
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'be-history-item'
        if (index === this.selectedIndex) {
          item.dataset.beHistorySelected = 'true'
        }
        item.dataset.beHistoryItem = entry.id

        const time = document.createElement('div')
        time.className = 'be-history-item-time'
        time.textContent = this.formatItemTime(entry.createdAt)

        const meta = document.createElement('div')
        meta.className = 'be-history-item-meta'
        const author = document.createElement('span')
        author.textContent = `• ${entry.authorName}`
        meta.appendChild(author)

        if (entry.source === 'initial') {
          const created = document.createElement('span')
          created.className = 'be-history-item-tag'
          created.textContent = ` · ${this.i18n.createdDocument}`
          meta.appendChild(created)
        }

        item.append(time, meta)
        item.addEventListener('click', () => this.select(index))
        list.appendChild(item)
      })
    })
  }

  private groupEntries(): HistoryGroup[] {
    const today = startOfDay(Date.now())
    const groups: HistoryGroup[] = []

    this.entries.forEach((entry, index) => {
      const day = startOfDay(entry.createdAt)
      const key = String(day)
      let group = groups[groups.length - 1]
      if (!group || group.key !== key) {
        group = { key, label: this.formatDayLabel(day, today), items: [] }
        groups.push(group)
      }
      group.items.push({ entry, index })
    })

    return groups
  }

  private formatDayLabel(day: number, today: number) {
    if (day === today) return this.i18n.today
    if (day === today - DAY_MS) return this.i18n.yesterday
    return new Date(day).toLocaleDateString(this.locale, { month: 'long', day: 'numeric' })
  }

  private formatItemTime(ts: number) {
    const date = new Date(ts)
    const dateText = date.toLocaleDateString(this.locale, { month: 'long', day: 'numeric' })
    const timeText = date.toLocaleTimeString(this.locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    return `${dateText} ${timeText}`
  }

  private select(index: number) {
    if (index < 0 || index >= this.entries.length) return
    this.selectedIndex = index
    this.renderList()
    this.renderPreview()
  }

  private move(delta: number) {
    this.select(this.selectedIndex + delta)
  }

  private renderPreview() {
    const entry = this.entries[this.selectedIndex]
    const scroll = this.previewScroll

    if (this.recordLabel) {
      this.recordLabel.textContent = this.i18n.editRecord(
        this.entries.length ? this.selectedIndex + 1 : 0,
        this.entries.length,
      )
    }
    if (this.prevButton) this.prevButton.disabled = this.selectedIndex <= 0
    if (this.nextButton) {
      this.nextButton.disabled =
        this.selectedIndex >= this.entries.length - 1 || this.entries.length === 0
    }

    if (!scroll) return
    scroll.innerHTML = ''

    const paper = document.createElement('div')
    paper.className = 'be-history-preview-paper'

    const content = entry ? this.core.versionHistory.getSnapshotContent(entry.id) : null
    const doc = document.createElement('div')
    doc.className = 'ProseMirror be-history-preview-doc'

    if (!content) {
      doc.classList.add('be-history-preview-empty')
      doc.textContent = this.i18n.noSnapshots
      paper.appendChild(doc)
      scroll.appendChild(paper)
      return
    }

    try {
      const schema = this.core.editor.schema
      const node = PMNode.fromJSON(schema, content)
      const serializer = DOMSerializer.fromSchema(schema)
      doc.appendChild(serializer.serializeFragment(node.content))
    } catch {
      doc.classList.add('be-history-preview-empty')
      doc.textContent = this.i18n.previewUnavailable
      paper.appendChild(doc)
      scroll.appendChild(paper)
      return
    }

    this.markChangedBlocks(doc)
    paper.appendChild(doc)
    scroll.appendChild(paper)
    scroll.scrollTop = 0
  }

  /** 与该版本上一版对比，紫色标记新增/修改过的块 */
  private markChangedBlocks(doc: HTMLElement) {
    const previous = this.entries[this.selectedIndex + 1]
    if (!previous) return

    const previousContent = this.core.versionHistory.getSnapshotContent(previous.id)
    if (!previousContent) return

    const previousTexts = collectBlockTexts(previousContent)
    Array.from(doc.children).forEach((element) => {
      const text = normalizeBlockText(element.textContent || '')
      if (!text) return
      if (previousTexts.has(text)) return
      element.setAttribute('data-be-history-changed', 'true')
    })
  }

  private restoreSelected() {
    const entry = this.entries[this.selectedIndex]
    if (!entry) return
    if (!window.confirm(this.i18n.restoreConfirm)) return

    this.close(false)
    this.core.versionHistory.restoreSnapshot(entry.id)
    this.core.editor.commands.focus()
  }

  private applyLayout() {
    const panel = this.panel
    const preview = this.preview
    if (!panel || !preview) return

    const editorElement = this.core.editor.options.element as HTMLElement
    const uiRoot = editorElement.closest('[data-be-ui-root="true"]') as HTMLElement | null
    const scrollElement =
      (uiRoot?.querySelector('[data-be-scroll-container="true"]') as HTMLElement | null) ||
      editorElement

    const scrollRect = scrollElement.getBoundingClientRect()
    const rootRect = (uiRoot || editorElement).getBoundingClientRect()

    const width = Math.min(PANEL_WIDTH, Math.max(180, scrollRect.width * 0.42))
    const top = Math.max(0, scrollRect.top)
    const height = Math.max(260, scrollRect.height)
    const right = Math.max(8, window.innerWidth - rootRect.right)

    panel.style.width = `${width}px`
    panel.style.top = `${top}px`
    panel.style.right = `${right}px`
    panel.style.height = `${height}px`

    const overlayLeft = Math.max(0, scrollRect.left)
    const overlayRight = rootRect.right - width
    preview.style.left = `${overlayLeft}px`
    preview.style.top = `${top}px`
    preview.style.width = `${Math.max(320, overlayRight - overlayLeft)}px`
    preview.style.height = `${height}px`
  }
}
