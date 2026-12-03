import type { EditorView } from 'prosemirror-view'
import type { Editor } from '@tiptap/core'
import { resolveUILayerHost } from '../../ui/layer-root'
import { TableChromeView } from './table-chrome-view'
import {
  getTableFromPoint,
  isInLeftEdge,
  isInTopEdge,
  resolveColumnBoundary,
  resolveRowBoundary,
  resolveTableEdge,
} from './table-geometry'
import { selectTableAxis } from './table-selection'
import { insertTableAxis } from './table-insertion'
import type { TableBoundaryHit, TableChromeI18n, TableEdgeHit } from './types'

const MODAL_SELECTOR = [
  '.be-dialog-overlay',
  '.be-image-preview-overlay',
  '.el-overlay',
  '.el-message-box',
  '[aria-modal="true"]',
  'dialog[open]',
].join(',')

export class TableInteractionController {
  private view: EditorView
  private i18n: TableChromeI18n
  private chrome: TableChromeView
  private insertHit: TableBoundaryHit | null = null
  private drag: { axis: 'row' | 'column'; start: number } | null = null
  private suppressClick = false

  constructor(view: EditorView, _editor: Editor, i18n: TableChromeI18n) {
    this.view = view
    this.i18n = i18n
    const host = resolveUILayerHost('overlay', view.dom as HTMLElement)
    this.chrome = new TableChromeView(host, () => this.commitInsert())
    window.addEventListener('mousemove', this.onMouseMove, true)
    window.addEventListener('mousedown', this.onMouseDown, true)
    window.addEventListener('mouseup', this.onMouseUp, true)
    window.addEventListener('click', this.onClick, true)
    window.addEventListener('scroll', this.hide, true)
    window.addEventListener('resize', this.hide)
  }

  private hasModal(): boolean {
    return Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).some((element) => {
      const style = getComputedStyle(element)
      return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0
    })
  }

  private nearPlus(x: number, y: number): boolean {
    if (this.insertHit === null) return false
    const plus = this.chrome.root.querySelector('.be-table-interaction__insert-plus') as HTMLElement
    const rect = plus.getBoundingClientRect()
    return x >= rect.left - 14 && x <= rect.right + 14 && y >= rect.top - 14 && y <= rect.bottom + 14
  }

  private isUiTarget(target: HTMLElement | null): boolean {
    return Boolean(
      target?.closest(
        '.toolbar, .toolbar-dropdown-menu, .table-bubble-menu, .be-block-handle, .be-dialog, .be-table-interaction',
      ),
    )
  }

  private onMouseMove = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('.be-table-interaction__insert-plus')) return
    if (this.isUiTarget(target) || this.hasModal()) {
      this.hide()
      return
    }
    if (event.buttons && this.drag) {
      this.updateDrag(event)
      return
    }
    if (this.nearPlus(event.clientX, event.clientY)) return
    const table = getTableFromPoint(this.view, event.clientX, event.clientY)
    if (!table) {
      this.hide()
      return
    }

    this.chrome.showHover(table)

    if (isInTopEdge(table, event.clientX, event.clientY)) {
      const boundary = resolveColumnBoundary(table, event.clientX)
      if (boundary) {
        this.insertHit = boundary
        this.chrome.showInsert(boundary, this.i18n.insertColumn)
        return
      }
      const edge = resolveTableEdge(table, event.clientX, event.clientY)
      if (edge) {
        this.insertHit = null
        this.chrome.showEdge(table, 'column', edge.index)
        return
      }
    }

    if (isInLeftEdge(table, event.clientX, event.clientY)) {
      const boundary = resolveRowBoundary(table, event.clientY)
      if (boundary) {
        this.insertHit = boundary
        this.chrome.showInsert(boundary, this.i18n.insertRow)
        return
      }
      const edge = resolveTableEdge(table, event.clientX, event.clientY)
      if (edge) {
        this.insertHit = null
        this.chrome.showEdge(table, 'row', edge.index)
        return
      }
    }

    this.hide()
  }

  private onMouseDown = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('.column-resize-handle, .be-table-interaction__insert-plus')) return
    if (this.isUiTarget(target) || event.button !== 0 || this.hasModal()) return
    const table = getTableFromPoint(this.view, event.clientX, event.clientY)
    if (!table) return
    const edge: TableEdgeHit | null = resolveTableEdge(table, event.clientX, event.clientY)
    if (!edge) return

    event.preventDefault()
    event.stopPropagation()
    this.drag = { axis: edge.axis, start: edge.index }
    this.suppressClick = true
    selectTableAxis(this.view, table, edge.axis, edge.index)
  }

  private updateDrag(event: MouseEvent) {
    if (!this.drag) return
    const table = getTableFromPoint(this.view, event.clientX, event.clientY)
    if (!table) return
    const edge = resolveTableEdge(table, event.clientX, event.clientY)
    if (!edge) return
    if (edge.axis !== this.drag.axis) return
    selectTableAxis(this.view, table, edge.axis, edge.index, this.drag.start)
  }

  private onMouseUp = () => {
    this.drag = null
  }

  private onClick = (event: MouseEvent) => {
    if (!this.suppressClick) return
    this.suppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }

  private commitInsert() {
    const hit = this.insertHit
    if (!hit) return
    insertTableAxis(this.view, hit.table, hit.axis, hit.boundary, hit.placement)
    this.hide()
  }

  private hide = () => {
    this.insertHit = null
    this.chrome.hide()
  }

  destroy() {
    window.removeEventListener('mousemove', this.onMouseMove, true)
    window.removeEventListener('mousedown', this.onMouseDown, true)
    window.removeEventListener('mouseup', this.onMouseUp, true)
    window.removeEventListener('click', this.onClick, true)
    window.removeEventListener('scroll', this.hide, true)
    window.removeEventListener('resize', this.hide)
    this.chrome.destroy()
  }
}
