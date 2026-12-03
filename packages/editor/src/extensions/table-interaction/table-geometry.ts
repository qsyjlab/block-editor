import type { EditorView } from 'prosemirror-view'
import type { TableAxis, TableBoundaryHit, TableEdgeHit } from './types'

const EDGE = 16
const BOUNDARY = 8

export function getTableFromPoint(view: EditorView, clientX: number, clientY: number) {
  const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null
  const direct = target?.closest('table') as HTMLTableElement | null
  if (direct && view.dom.contains(direct)) return direct

  const tables = Array.from(view.dom.querySelectorAll('table')) as HTMLTableElement[]
  let best: { table: HTMLTableElement; distance: number } | null = null
  for (const table of tables) {
    const rect = table.getBoundingClientRect()
    if (
      clientX < rect.left - EDGE ||
      clientX > rect.right + EDGE ||
      clientY < rect.top - EDGE ||
      clientY > rect.bottom + EDGE
    ) {
      continue
    }
    const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0
    const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0
    const distance = Math.hypot(dx, dy)
    if (!best || distance < best.distance) best = { table, distance }
  }
  return best?.table ?? null
}

export function isInTopEdge(table: HTMLTableElement, x: number, y: number) {
  const rect = table.getBoundingClientRect()
  return y >= rect.top - EDGE && y <= rect.top + EDGE && x >= rect.left - EDGE && x <= rect.right + EDGE
}

export function isInLeftEdge(table: HTMLTableElement, x: number, y: number) {
  const rect = table.getBoundingClientRect()
  return x >= rect.left - EDGE && x <= rect.left + EDGE && y >= rect.top - EDGE && y <= rect.bottom + EDGE
}

function firstRowCells(table: HTMLTableElement): HTMLTableCellElement[] {
  return Array.from(table.rows[0]?.cells ?? []) as HTMLTableCellElement[]
}

function rowRects(table: HTMLTableElement) {
  return Array.from(table.rows).map((row) => row.getBoundingClientRect())
}

export function resolveColumnBoundary(
  table: HTMLTableElement,
  clientX: number,
): TableBoundaryHit | null {
  const rect = table.getBoundingClientRect()
  const cells = firstRowCells(table)
  if (!cells.length) return null
  let best: {
    boundary: number
    placement: 'before' | 'after'
    lineX: number
    distance: number
  } | null = null

  for (let index = 0; index < cells.length; index += 1) {
    const cellRect = cells[index].getBoundingClientRect()
    const candidates = [
      { boundary: index, placement: 'before' as const, lineX: cellRect.left, distance: Math.abs(clientX - cellRect.left) },
      { boundary: index + 1, placement: 'after' as const, lineX: cellRect.right, distance: Math.abs(clientX - cellRect.right) },
    ]
    for (const candidate of candidates) {
      if (best === null || candidate.distance < best.distance) best = candidate
    }
  }

  if (best === null || best.distance > BOUNDARY) return null
  return {
    table,
    axis: 'column',
    boundary: best.boundary,
    placement: best.placement,
    lineX: best.lineX,
    lineY: rect.top,
    plusX: best.lineX,
    plusY: rect.top - 26,
  }
}

export function resolveRowBoundary(
  table: HTMLTableElement,
  clientY: number,
): TableBoundaryHit | null {
  const rows = rowRects(table)
  if (!rows.length) return null
  let best: {
    boundary: number
    placement: 'before' | 'after'
    lineY: number
    distance: number
  } | null = null

  for (let index = 0; index < rows.length; index += 1) {
    const rowRect = rows[index]
    const candidates = [
      { boundary: index, placement: 'before' as const, lineY: rowRect.top, distance: Math.abs(clientY - rowRect.top) },
      {
        boundary: index + 1,
        placement: 'after' as const,
        lineY: rowRect.bottom,
        distance: Math.abs(clientY - rowRect.bottom),
      },
    ]
    for (const candidate of candidates) {
      if (best === null || candidate.distance < best.distance) best = candidate
    }
  }

  if (best === null || best.distance > BOUNDARY) return null
  const rect = table.getBoundingClientRect()
  return {
    table,
    axis: 'row',
    boundary: best.boundary,
    placement: best.placement,
    lineX: rect.left,
    lineY: best.lineY,
    plusX: rect.left - 26,
    plusY: best.lineY,
  }
}

export function resolveTableEdge(table: HTMLTableElement, x: number, y: number): TableEdgeHit | null {
  if (isInTopEdge(table, x, y)) {
    const cells = firstRowCells(table)
    const index = Math.max(
      0,
      Math.min(
        cells.length - 1,
        cells.findIndex((cell) => {
          const cellRect = cell.getBoundingClientRect()
          return x >= cellRect.left && x <= cellRect.right
        }),
      ),
    )
    return { table, axis: 'column', index }
  }
  if (isInLeftEdge(table, x, y)) {
    const rows = Array.from(table.rows)
    const index = Math.max(
      0,
      Math.min(
        rows.length - 1,
        rows.findIndex((row) => {
          const rowRect = row.getBoundingClientRect()
          return y >= rowRect.top && y <= rowRect.bottom
        }),
      ),
    )
    return { table, axis: 'row', index }
  }
  return null
}

export function cellDomPos(view: EditorView, cell: HTMLTableCellElement): number | null {
  try {
    return view.posAtDOM(cell, 0) - 1
  } catch {
    return null
  }
}

export function tableDomPos(view: EditorView, table: HTMLTableElement): number | null {
  try {
    return view.posAtDOM(table, 0) - 1
  } catch {
    return null
  }
}

export function getAxisCells(
  table: HTMLTableElement,
  axis: TableAxis,
  index: number,
): HTMLTableCellElement[] {
  if (axis === 'row') {
    return Array.from(table.rows[index]?.cells ?? []) as HTMLTableCellElement[]
  }
  return Array.from(table.rows).map((row) => row.cells[index] as HTMLTableCellElement).filter(Boolean)
}

/** 插入表格后确保表格顶部不被工具栏/视口裁掉。 */
export function scrollTableAfterInsertion(view: EditorView, editor: { state: EditorView['state'] }) {
  const state = editor.state
  const $from = state.selection.$from
  const topIndex = $from.index(0)
  if (topIndex <= 0) return
  const tableNode = state.doc.child(topIndex - 1)
  if (tableNode.type.name !== 'table') return
  let tablePos = 0
  for (let index = 0; index < topIndex - 1; index += 1) {
    tablePos += state.doc.child(index).nodeSize
  }
  const nodeDom = view.nodeDOM(tablePos) as HTMLElement | null
  const tableEl =
    nodeDom instanceof HTMLTableElement
      ? nodeDom
      : (nodeDom?.querySelector('table') as HTMLTableElement | null)
  if (!tableEl) return

  window.requestAnimationFrame(() => {
    const scroller = tableEl.closest(
      '.editor-scroll-area, .doc-scroll, [data-be-scroll-container]',
    ) as HTMLElement | null
    if (scroller) {
      const containerRect = scroller.getBoundingClientRect()
      const tableRect = tableEl.getBoundingClientRect()
      const nextTop = scroller.scrollTop + tableRect.top - containerRect.top - 84
      scroller.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' })
      return
    }
    tableEl.scrollIntoView({ block: 'center', inline: 'nearest' })
  })
}
