import type { EditorView } from 'prosemirror-view'
import type { Editor } from '@tiptap/core'
import { moveTableColumn, moveTableRow } from 'prosemirror-tables'
import { resolveUILayerHost } from '../../ui/layer-root'
import { TableChromeView } from './table-chrome-view'
import {
  axisIndexOf,
  axisSegmentRect,
  bandAxisAt,
  findTableNearPoint,
  insertZoneContains,
  nearestBoundary,
  resolveTableContext,
  type TableContext,
} from './table-geometry'
import { axisSelectionFromState, selectAxisRange } from './table-selection'
import { insertTableAxis } from './table-insertion'
import type { TableAxis, TableBoundaryHit, TableChromeI18n } from './types'

const MODAL_SELECTOR = [
  '.be-dialog-overlay',
  '.be-image-preview-overlay',
  '.el-overlay',
  '.el-message-box',
  '[aria-modal="true"]',
  'dialog[open]',
].join(',')

const UI_SELECTOR = [
  '.toolbar',
  '.toolbar-dropdown-menu',
  '.color-picker-dropdown',
  '.table-bubble-menu',
  '.be-block-handle',
  '.be-block-menu',
  '.be-dialog',
].join(',')

const REORDER_THRESHOLD = 6

interface DragState {
  table: HTMLTableElement
  axis: TableAxis
  from: number
  startX: number
  startY: number
  moved: boolean
  /** select = 沿功能条拖拽批量选中；reorder = 拖动已选中的行/列重排 */
  mode: 'select' | 'reorder'
}

/**
 * 飞书式表格交互：
 * - 悬停表格：上/左浅灰功能条 + 网格线圆点；
 * - 点击圆点/加号：在对应网格线插入行列；
 * - 点击功能条：选中整行/整列（Shift 点击扩展），拖动功能条：重排行列；
 * - 选中态用蓝色条 + 单元格蒙层表达，滚动/模态/失焦立即收起悬停层。
 */
export class TableInteractionController {
  private view: EditorView
  private chrome: TableChromeView
  private tables: HTMLTableElement[] = []
  private active: TableContext | null = null
  private hoverBoundary: TableBoundaryHit | null = null
  private drag: DragState | null = null
  private dragContext: TableContext | null = null
  private dragTarget: number | null = null
  private dragCurrent: number | null = null
  private armedInsert: TableBoundaryHit | null = null
  private suppressClick = false
  private pendingPointer: MouseEvent | null = null
  private hoverFrame = 0
  private hoverResyncFrame = 0
  private selectionFrame = 0
  private lastPoint: { x: number; y: number } | null = null
  private resizeObserver: ResizeObserver | null = null

  constructor(view: EditorView, _editor: Editor, i18n: TableChromeI18n) {
    this.view = view
    const host = resolveUILayerHost('overlay', view.dom as HTMLElement)
    this.chrome = new TableChromeView(host, i18n)
    this.refreshTables()
    this.syncSelection()

    window.addEventListener('mousemove', this.handlePointerMove, true)
    window.addEventListener('mousedown', this.handlePointerDown, true)
    window.addEventListener('mouseup', this.handlePointerUp, true)
    window.addEventListener('click', this.handleClick, true)
    window.addEventListener('scroll', this.handleViewportChange, true)
    window.addEventListener('resize', this.handleViewportChange)
    view.dom.addEventListener('blur', this.handleEditorBlur, true)

    // 图片/字体等非事务型布局变化不会触发 plugin update，用 ResizeObserver 兜底。
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.scheduleSelectionSync()
        this.scheduleHoverResync()
      })
      this.resizeObserver.observe(view.dom)
    }
  }

  update() {
    this.refreshTables()
    this.syncSelection()
    this.scheduleHoverResync()
  }

  /**
   * 文档内容变化（输入、协同、图片加载等）会让表格整体位移；
   * 悬停层是按 viewport 坐标绘制的，必须跟随重新定位，否则会偏移。
   */
  private scheduleHoverResync() {
    if (this.drag || !this.lastPoint) return
    if (!this.active && !this.hoverBoundary) return
    if (this.hoverResyncFrame) return
    this.hoverResyncFrame = window.requestAnimationFrame(() => {
      this.hoverResyncFrame = 0
      const point = this.lastPoint
      if (!point) return
      const target = document.elementFromPoint(point.x, point.y) as HTMLElement | null
      this.refreshHoverAt(point.x, point.y, target)
    })
  }

  private scheduleSelectionSync() {
    if (this.selectionFrame) return
    this.selectionFrame = window.requestAnimationFrame(() => {
      this.selectionFrame = 0
      this.syncSelection()
    })
  }

  private refreshTables() {
    const next = Array.from(this.view.dom.querySelectorAll<HTMLTableElement>('table'))
    this.tables = next
    if (this.active && !next.includes(this.active.table)) {
      this.resetHover()
    }
  }

  private hasModal(): boolean {
    return Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).some((element) => {
      const style = getComputedStyle(element)
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        element.getClientRects().length > 0
      )
    })
  }

  private handleEditorBlur = () => {
    if (this.drag) return
    this.resetHover()
  }

  private handlePointerMove = (event: MouseEvent) => {
    if (!this.view.editable) {
      this.resetHover()
      return
    }
    this.lastPoint = { x: event.clientX, y: event.clientY }
    if (this.drag) {
      this.updateDrag(event)
      return
    }
    this.scheduleHover(event)
  }

  private scheduleHover(event: MouseEvent) {
    this.pendingPointer = event
    if (this.hoverFrame) return
    this.hoverFrame = window.requestAnimationFrame(() => {
      this.hoverFrame = 0
      const pending = this.pendingPointer
      this.pendingPointer = null
      if (pending) this.refreshHover(pending)
    })
  }

  private refreshHover(event: MouseEvent) {
    this.refreshHoverAt(event.clientX, event.clientY, event.target as HTMLElement | null)
  }

  private refreshHoverAt(x: number, y: number, target: HTMLElement | null) {
    this.lastPoint = { x, y }

    if (this.hasModal()) {
      this.resetHover()
      return
    }

    if (target && !this.chrome.contains(target)) {
      if (target.closest('.be-table-chrome')) {
        // 其他编辑器实例的 chrome
        this.resetHover()
        return
      }
      if (target.closest(UI_SELECTOR)) {
        this.resetHover()
        return
      }
    }

    const table = this.resolveHoverTable(target, x, y)
    if (!table) {
      this.resetHover()
      return
    }
    const ctx = resolveTableContext(this.view, table)
    if (!ctx) {
      this.resetHover()
      return
    }

    this.active = ctx
    this.chrome.showFrame(ctx)
    this.updateHoverTarget(ctx, x, y, target)
  }

  private resolveHoverTable(
    target: HTMLElement | null,
    x: number,
    y: number,
  ): HTMLTableElement | null {
    const direct = target?.closest?.('table') as HTMLTableElement | null
    if (direct && this.view.dom.contains(direct)) return direct

    if (this.chrome.contains(target) && this.active) return this.active.table

    return findTableNearPoint(this.tables, x, y)
  }

  private updateHoverTarget(ctx: TableContext, x: number, y: number, target: HTMLElement | null) {
    // 圆点是本次 hover 才渲染出来的，事件 target 可能是渲染前的元素，
    // 因此用 elementFromPoint 再取一次当前命中的 chrome。
    const hitElement = document.elementFromPoint(x, y) as HTMLElement | null
    const insertElement =
      (hitElement?.closest('.be-table-chrome__insert') as HTMLElement | null) ??
      (target?.closest?.('.be-table-chrome__insert') as HTMLElement | null)
    if (insertElement) {
      this.chrome.setBandHover(null)
      this.setPreview(ctx, {
        axis: insertElement.dataset.axis as TableAxis,
        boundary: Number(insertElement.dataset.boundary),
      })
      this.chrome.setInsertTooltipVisible(true)
      return
    }

    const dot =
      (hitElement?.closest('.be-table-chrome__dot') as HTMLElement | null) ??
      (target?.closest?.('.be-table-chrome__dot') as HTMLElement | null)
    if (dot) {
      const axis = dot.dataset.axis as TableAxis
      const boundary = Number(dot.dataset.boundary)
      this.chrome.setBandHover(null)
      this.setPreview(ctx, { axis, boundary })
      return
    }

    const axis = bandAxisAt(ctx, x, y)
    if (axis) {
      const coord = axis === 'column' ? x : y
      const index = axisIndexOf(ctx, axis, coord)
      this.chrome.setBandHover(axisSegmentRect(ctx, axis, index, index))
      const boundary = nearestBoundary(ctx, axis, coord)
      if (boundary !== null) this.setPreview(ctx, { axis, boundary })
      else this.clearPreview()
      return
    }

    this.chrome.setBandHover(null)
    const current = this.hoverBoundary
    if (current && insertZoneContains(ctx, current.axis, current.boundary, x, y)) {
      this.setPreview(ctx, current)
    } else {
      this.clearPreview()
    }
  }

  private setPreview(ctx: TableContext, hit: TableBoundaryHit) {
    this.hoverBoundary = hit
    this.chrome.showInsert(ctx, hit)
    this.chrome.setInsertTooltipVisible(false)
  }

  private clearPreview() {
    this.hoverBoundary = null
    this.chrome.hideInsert()
  }

  private resetHover() {
    this.active = null
    this.clearPreview()
    this.chrome.hideHover()
  }

  private handlePointerDown = (event: MouseEvent) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (!target) return

    const insert = target.closest('.be-table-chrome__insert') as HTMLElement | null
    const dot = target.closest('.be-table-chrome__dot') as HTMLElement | null
    const band = target.closest('.be-table-chrome__band') as HTMLElement | null
    if (!insert && !dot && !band) {
      this.suppressClick = false
      return
    }

    event.preventDefault()
    event.stopPropagation()
    this.suppressClick = true

    const source = insert ?? dot
    if (source) {
      this.armedInsert = {
        axis: source.dataset.axis as TableAxis,
        boundary: Number(source.dataset.boundary),
      }
      return
    }

    const ctx = this.active
    if (!ctx || !band) return
    this.clearPreview()
    const axis = band.dataset.axis as TableAxis
    const coord = axis === 'column' ? event.clientX : event.clientY
    const index = axisIndexOf(ctx, axis, coord)

    const existing = axisSelectionFromState(this.view)
    const extendsAxis =
      event.shiftKey &&
      existing?.table === ctx.table &&
      (axis === 'column' ? existing.column : existing.row)
    const insideExisting =
      Boolean(
        existing &&
        existing.table === ctx.table &&
        (axis === 'column' ? existing.column : existing.row),
      ) &&
      (axis === 'column'
        ? index >= existing!.rect.left && index < existing!.rect.right
        : index >= existing!.rect.top && index < existing!.rect.bottom)

    let mode: 'select' | 'reorder' = 'select'
    let anchor = index
    if (extendsAxis && existing) {
      anchor = axis === 'column' ? existing.rect.left : existing.rect.top
      selectAxisRange(this.view, ctx, axis, anchor, index)
    } else if (insideExisting) {
      // 已选中的行/列：按住拖动 = 重排；未选中：拖动 = 批量选中
      mode = 'reorder'
    } else {
      selectAxisRange(this.view, ctx, axis, index, index)
    }

    this.view.focus()
    this.drag = {
      table: ctx.table,
      axis,
      from: anchor,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      mode,
    }
    this.dragContext = ctx
    this.dragTarget = null
    this.dragCurrent = index
  }

  private updateDrag(event: MouseEvent) {
    const drag = this.drag
    if (!drag) return

    const distance =
      drag.axis === 'column'
        ? Math.abs(event.clientX - drag.startX)
        : Math.abs(event.clientY - drag.startY)
    const threshold = drag.mode === 'select' ? 3 : REORDER_THRESHOLD
    if (!drag.moved && distance < threshold) return

    const ctx = resolveTableContext(this.view, drag.table)
    if (!ctx) return
    drag.moved = true
    this.dragContext = ctx

    const coord = drag.axis === 'column' ? event.clientX : event.clientY
    if (drag.mode === 'select') {
      const index = axisIndexOf(ctx, drag.axis, coord)
      if (index === this.dragCurrent) return
      this.dragCurrent = index
      selectAxisRange(this.view, ctx, drag.axis, drag.from, index)
      return
    }

    const bounds = drag.axis === 'column' ? ctx.columnBoundaries : ctx.rowBoundaries
    let target = 0
    for (let index = 0; index < bounds.length - 1; index += 1) {
      const center = (bounds[index] + bounds[index + 1]) / 2
      if (coord > center) target = index
    }
    target = Math.max(0, Math.min(bounds.length - 2, target))
    this.dragTarget = target

    const boundary = target <= drag.from ? target : target + 1
    const lineX = drag.axis === 'column' ? bounds[boundary] : ctx.rect.left
    const lineY = drag.axis === 'column' ? ctx.rect.top : bounds[boundary]
    this.chrome.showReorderLine({
      left: lineX - (drag.axis === 'column' ? 1.5 : 0),
      top: lineY - (drag.axis === 'column' ? 0 : 1.5),
      width: drag.axis === 'column' ? 3 : ctx.rect.width,
      height: drag.axis === 'column' ? ctx.rect.height : 3,
    })
  }

  private handlePointerUp = (event: MouseEvent) => {
    // click 事件在本轮 mouseup 之后同步触发；下一轮宏任务再复位，
    // 避免鼠标在 chrome 上抬起后未产生 click 导致后续点击被吞。
    window.setTimeout(() => {
      this.suppressClick = false
    }, 0)

    if (this.armedInsert) {
      const armed = this.armedInsert
      this.armedInsert = null
      const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
      const hitElement = element?.closest(
        '.be-table-chrome__insert, .be-table-chrome__dot',
      ) as HTMLElement | null
      const sameTarget =
        hitElement &&
        hitElement.dataset.axis === armed.axis &&
        Number(hitElement.dataset.boundary) === armed.boundary
      if (sameTarget) this.commitInsert(armed)
      return
    }

    const drag = this.drag
    if (!drag) return
    const ctx = this.dragContext
    const target = this.dragTarget
    this.drag = null
    this.dragContext = null
    this.dragTarget = null
    this.dragCurrent = null
    this.chrome.hideReorderLine()

    // 批量选中模式松手即完成，不做重排
    if (drag.mode === 'select') return
    if (!drag.moved || !ctx || target === null) return
    const limit = drag.axis === 'column' ? ctx.map.width - 1 : ctx.map.height - 1
    const to = Math.max(0, Math.min(limit, target))
    if (to === drag.from) return

    const command =
      drag.axis === 'column'
        ? moveTableColumn({ from: drag.from, to, select: true })
        : moveTableRow({ from: drag.from, to, select: true })
    command(this.view.state, (tr) => this.view.dispatch(tr))
  }

  private commitInsert(hit: TableBoundaryHit) {
    const table = this.active?.table
    if (!table) return
    const ctx = resolveTableContext(this.view, table)
    if (!ctx) return
    insertTableAxis(this.view, ctx, hit.axis, hit.boundary)
    this.clearPreview()
    if (this.lastPoint) {
      const { x, y } = this.lastPoint
      const target = document.elementFromPoint(x, y) as HTMLElement | null
      this.active = null
      this.refreshHoverAt(x, y, target)
    }
  }

  private handleClick = (event: MouseEvent) => {
    if (!this.suppressClick) return
    this.suppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }

  private handleViewportChange = () => {
    this.resetHover()
    this.scheduleSelectionSync()
  }

  private syncSelection() {
    if (!this.view.editable) {
      this.chrome.setSelectionBars({})
      return
    }
    const info = axisSelectionFromState(this.view)
    if (!info) {
      this.chrome.setSelectionBars({})
      return
    }
    const ctx = resolveTableContext(this.view, info.table)
    if (!ctx) {
      this.chrome.setSelectionBars({})
      return
    }

    const bars: {
      column?: { left: number; top: number; width: number; height: number }
      row?: { left: number; top: number; width: number; height: number }
    } = {}
    if (info.column) {
      bars.column = axisSegmentRect(ctx, 'column', info.rect.left, info.rect.right - 1)
    }
    if (info.row) {
      bars.row = axisSegmentRect(ctx, 'row', info.rect.top, info.rect.bottom - 1)
    }
    this.chrome.setSelectionBars(bars)
  }

  destroy() {
    window.removeEventListener('mousemove', this.handlePointerMove, true)
    window.removeEventListener('mousedown', this.handlePointerDown, true)
    window.removeEventListener('mouseup', this.handlePointerUp, true)
    window.removeEventListener('click', this.handleClick, true)
    window.removeEventListener('scroll', this.handleViewportChange, true)
    window.removeEventListener('resize', this.handleViewportChange)
    this.view.dom.removeEventListener('blur', this.handleEditorBlur, true)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (this.hoverFrame) window.cancelAnimationFrame(this.hoverFrame)
    if (this.hoverResyncFrame) window.cancelAnimationFrame(this.hoverResyncFrame)
    if (this.selectionFrame) window.cancelAnimationFrame(this.selectionFrame)
    this.chrome.destroy()
  }
}
