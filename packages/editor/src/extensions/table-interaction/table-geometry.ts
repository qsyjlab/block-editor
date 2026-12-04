import type { Node as PMNode } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'
import { TableMap } from 'prosemirror-tables'
import type { TableAxis, TableChromeRect, TableMetrics } from './types'

/** 表格外侧的功能条厚度（飞书：贴着表格上/左缘的浅灰色条）。 */
export const BAND = 10
/** 插入点圆点直径。 */
export const DOT_SIZE = 4
/** 圆点圆心到表格边缘的距离（在功能条外侧留 2px 间隙）。 */
export const DOT_OFFSET = BAND + 6
/** 圆点命中热区边长；保持在下方的表格上边距内，避免抢段落点击。 */
export const DOT_HIT = 12
/** 边条上判定“靠近网格线”的阈值。 */
export const BOUNDARY_TOLERANCE = 6
/** 插入按钮边长（飞书为蓝色圆形按钮）。 */
export const INSERT_SIZE = 32

export interface TableContext extends TableMetrics {
  node: PMNode
  map: TableMap
}

const posCache = new WeakMap<HTMLTableElement, number>()

/** 找到表格 DOM 对应的文档位置；优先 posAtDOM，失败时回退遍历。 */
export function resolveTablePos(view: EditorView, table: HTMLTableElement): number | null {
  const cached = posCache.get(table)
  if (
    cached !== undefined &&
    view.state.doc.nodeAt(cached)?.type.name === 'table' &&
    isTableDom(view, cached, table)
  ) {
    return cached
  }

  let found: number | null = null
  try {
    const inside = view.posAtDOM(table, 0)
    const candidate = inside - 1
    if (candidate >= 0 && view.state.doc.nodeAt(candidate)?.type.name === 'table') {
      found = candidate
    }
  } catch {
    found = null
  }

  if (found === null) {
    view.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'table') return true
      if (isTableDom(view, pos, table)) {
        found = pos
        return false
      }
      return true
    })
  }

  if (found === null) return null
  posCache.set(table, found)
  return found
}

function isTableDom(view: EditorView, pos: number, table: HTMLTableElement): boolean {
  const dom = view.nodeDOM(pos)
  if (dom === table) return true
  if (dom instanceof HTMLElement) return dom.querySelector('table') === table
  return false
}

export function resolveTableContext(
  view: EditorView,
  table: HTMLTableElement,
): TableContext | null {
  if (!table.isConnected) return null
  const pos = resolveTablePos(view, table)
  if (pos === null) return null
  const node = view.state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'table') return null

  const rect = table.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null

  const map = TableMap.get(node)
  if (map.width <= 0 || map.height <= 0) return null

  const columnBoundaries = buildColumnBoundaries(view, table, map, pos, rect)
  const rowBoundaries = buildRowBoundaries(view, table, map, pos, rect)
  const firstRow = table.rows[0]
  const firstRowRect = firstRow ? firstRow.getBoundingClientRect() : rect
  const firstColumnWidth =
    columnBoundaries[1] - columnBoundaries[0] || rect.width / Math.max(map.width, 1)

  return {
    table,
    pos,
    node,
    map,
    rect,
    columnBoundaries,
    rowBoundaries,
    firstRowRect,
    firstColumnWidth,
  }
}

function buildColumnBoundaries(
  view: EditorView,
  table: HTMLTableElement,
  map: TableMap,
  tablePos: number,
  rect: DOMRect,
): number[] {
  const count = map.width
  const bounds = new Array<number>(count + 1).fill(Number.NaN)
  bounds[0] = rect.left
  bounds[count] = rect.right

  const firstRow = table.rows[0]
  if (firstRow) {
    for (const cell of Array.from(firstRow.cells)) {
      const cellRect = cell.getBoundingClientRect()
      const mapRect = mapRectOfDomCell(view, cell, map, tablePos)
      if (!mapRect) continue
      const span = mapRect.right - mapRect.left
      if (span <= 0) continue
      bounds[mapRect.left] = cellRect.left
      bounds[mapRect.right] = cellRect.right
      for (let step = 1; step < span; step += 1) {
        bounds[mapRect.left + step] = cellRect.left + (cellRect.width * step) / span
      }
    }
  }

  return fillMissingBoundaries(bounds, rect.left, rect.right)
}

function buildRowBoundaries(
  view: EditorView,
  table: HTMLTableElement,
  map: TableMap,
  tablePos: number,
  rect: DOMRect,
): number[] {
  const count = map.height
  const bounds = new Array<number>(count + 1).fill(Number.NaN)
  bounds[0] = rect.top
  bounds[count] = rect.bottom

  for (const row of Array.from(table.rows)) {
    const cell = row.cells[0]
    if (!cell) continue
    const rowRect = row.getBoundingClientRect()
    const mapRect = mapRectOfDomCell(view, cell, map, tablePos)
    if (!mapRect) continue
    const span = mapRect.bottom - mapRect.top
    if (span <= 0) continue
    bounds[mapRect.top] = rowRect.top
    bounds[mapRect.bottom] = rowRect.bottom
    for (let step = 1; step < span; step += 1) {
      bounds[mapRect.top + step] = rowRect.top + (rowRect.height * step) / span
    }
  }

  return fillMissingBoundaries(bounds, rect.top, rect.bottom)
}

function mapRectOfDomCell(
  view: EditorView,
  cell: HTMLTableCellElement,
  map: TableMap,
  tablePos: number,
): { left: number; right: number; top: number; bottom: number } | null {
  try {
    const inside = view.posAtDOM(cell, 0)
    return map.findCell(inside - (tablePos + 1))
  } catch {
    return null
  }
}

function fillMissingBoundaries(bounds: number[], start: number, end: number): number[] {
  const last = bounds.length - 1
  for (let index = 0; index <= last; index += 1) {
    if (Number.isFinite(bounds[index])) continue
    let prev = index - 1
    while (prev >= 0 && !Number.isFinite(bounds[prev])) prev -= 1
    let next = index + 1
    while (next <= last && !Number.isFinite(bounds[next])) next += 1
    if (prev >= 0 && next <= last) {
      bounds[index] =
        bounds[prev] + ((bounds[next] - bounds[prev]) * (index - prev)) / (next - prev)
    } else if (prev >= 0) {
      bounds[index] = bounds[prev]
    } else if (next <= last) {
      bounds[index] = bounds[next]
    } else {
      bounds[index] = start + ((end - start) * index) / last
    }
  }
  return bounds
}

/** 指针落在表格上/左功能条时返回对应轴。 */
export function bandAxisAt(metrics: TableMetrics, x: number, y: number): TableAxis | null {
  const { rect } = metrics
  if (y >= rect.top - BAND - 1 && y <= rect.top + 1 && x >= rect.left - 4 && x <= rect.right + 4) {
    return 'column'
  }
  if (
    x >= rect.left - BAND - 1 &&
    x <= rect.left + 1 &&
    y >= rect.top - 4 &&
    y <= rect.bottom + 4
  ) {
    return 'row'
  }
  return null
}

export function axisIndexOf(metrics: TableMetrics, axis: TableAxis, coord: number): number {
  const bounds = axis === 'column' ? metrics.columnBoundaries : metrics.rowBoundaries
  const count = bounds.length - 1
  if (count <= 1) return 0
  if (coord <= bounds[0]) return 0
  if (coord >= bounds[count]) return count - 1
  let low = 0
  let high = count
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (bounds[mid + 1] <= coord) low = mid + 1
    else high = mid
  }
  return Math.min(count - 1, Math.max(0, low))
}

export function nearestBoundary(
  metrics: TableMetrics,
  axis: TableAxis,
  coord: number,
  tolerance = BOUNDARY_TOLERANCE,
): number | null {
  const bounds = axis === 'column' ? metrics.columnBoundaries : metrics.rowBoundaries
  let best: { boundary: number; distance: number } | null = null
  for (let index = 0; index < bounds.length; index += 1) {
    const distance = Math.abs(coord - bounds[index])
    if (!best || distance < best.distance) best = { boundary: index, distance }
  }
  if (!best || best.distance > tolerance) return null
  return best.boundary
}

export function bandRectOf(metrics: TableMetrics, axis: TableAxis): TableChromeRect {
  const { rect } = metrics
  return axis === 'column'
    ? { left: rect.left, top: rect.top - BAND, width: rect.width, height: BAND }
    : { left: rect.left - BAND, top: rect.top, width: BAND, height: rect.height }
}

export function axisSegmentRect(
  metrics: TableMetrics,
  axis: TableAxis,
  fromIndex: number,
  toIndex: number,
): TableChromeRect {
  const { rect } = metrics
  if (axis === 'column') {
    const left = metrics.columnBoundaries[fromIndex] ?? rect.left
    const right = metrics.columnBoundaries[toIndex + 1] ?? rect.right
    return { left, top: rect.top - BAND, width: Math.max(0, right - left), height: BAND }
  }
  const top = metrics.rowBoundaries[fromIndex] ?? rect.top
  const bottom = metrics.rowBoundaries[toIndex + 1] ?? rect.bottom
  return { left: rect.left - BAND, top, width: BAND, height: Math.max(0, bottom - top) }
}

export function dotRectOf(
  metrics: TableMetrics,
  axis: TableAxis,
  boundary: number,
): TableChromeRect {
  const { rect } = metrics
  const centerX =
    axis === 'column' ? (metrics.columnBoundaries[boundary] ?? rect.left) : rect.left - DOT_OFFSET
  const centerY =
    axis === 'column' ? rect.top - DOT_OFFSET : (metrics.rowBoundaries[boundary] ?? rect.top)
  return {
    left: centerX - DOT_SIZE / 2,
    top: centerY - DOT_SIZE / 2,
    width: DOT_SIZE,
    height: DOT_SIZE,
  }
}

export function plusRectOf(
  metrics: TableMetrics,
  axis: TableAxis,
  boundary: number,
): TableChromeRect {
  const { rect } = metrics
  // 飞书：插入按钮悬在功能条外侧、正对网格线
  if (axis === 'column') {
    const x = metrics.columnBoundaries[boundary] ?? rect.left
    const y = rect.top - BAND - INSERT_SIZE / 2 - 2
    return {
      left: x - INSERT_SIZE / 2,
      top: y - INSERT_SIZE / 2,
      width: INSERT_SIZE,
      height: INSERT_SIZE,
    }
  }
  const x = rect.left - BAND - INSERT_SIZE / 2 - 2
  const y = metrics.rowBoundaries[boundary] ?? rect.top
  return {
    left: x - INSERT_SIZE / 2,
    top: y - INSERT_SIZE / 2,
    width: INSERT_SIZE,
    height: INSERT_SIZE,
  }
}

/** 插入预览线：列 = 贯穿表格高度的竖线，行 = 贯穿表格宽度的横线。 */
export function insertLineRectOf(
  metrics: TableMetrics,
  axis: TableAxis,
  boundary: number,
): TableChromeRect {
  const { rect } = metrics
  if (axis === 'column') {
    const x = metrics.columnBoundaries[boundary] ?? rect.left
    return { left: x - 1, top: rect.top, width: 2, height: rect.height }
  }
  const y = metrics.rowBoundaries[boundary] ?? rect.top
  return { left: rect.left, top: y - 1, width: rect.width, height: 2 }
}

/** 圆点 + 插入按钮 + 边界附近组成的“存活区”，指针在其中不收起插入按钮。 */
export function insertZoneContains(
  metrics: TableMetrics,
  axis: TableAxis,
  boundary: number,
  x: number,
  y: number,
): boolean {
  const plus = plusRectOf(metrics, axis, boundary)
  const pad = 8
  if (
    x >= plus.left - pad &&
    x <= plus.left + plus.width + pad &&
    y >= plus.top - pad &&
    y <= plus.top + plus.height + pad
  ) {
    return true
  }

  const { rect } = metrics
  if (axis === 'column') {
    const lineX = metrics.columnBoundaries[boundary] ?? rect.left
    return Math.abs(x - lineX) <= 12 && y >= plus.top - pad && y <= metrics.firstRowRect.bottom + 4
  }
  const lineY = metrics.rowBoundaries[boundary] ?? rect.top
  return (
    Math.abs(y - lineY) <= 12 &&
    x >= plus.left - pad &&
    x <= rect.left + metrics.firstColumnWidth + 4
  )
}

/** 命中表格：表格内部或外侧 28px 内。 */
export function findTableNearPoint(
  tables: HTMLTableElement[],
  x: number,
  y: number,
): HTMLTableElement | null {
  let best: { table: HTMLTableElement; distance: number } | null = null
  for (const table of tables) {
    if (!table.isConnected) continue
    const rect = table.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    if (x < rect.left - 28 || x > rect.right + 28 || y < rect.top - 28 || y > rect.bottom + 28) {
      continue
    }
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
    const distance = Math.hypot(dx, dy)
    if (!best || distance < best.distance) best = { table, distance }
  }
  return best?.table ?? null
}

export function pointInRect(rect: TableChromeRect | DOMRect, x: number, y: number, pad = 0) {
  return (
    x >= rect.left - pad &&
    x <= rect.left + rect.width + pad &&
    y >= rect.top - pad &&
    y <= rect.top + rect.height + pad
  )
}

/** 表格尺寸选择器插入表格后，把表格顶部滚到可视区域，避免被工具栏裁切。 */
export function scrollTableAfterInsertion(view: EditorView): void {
  const { $from } = view.state.selection
  const topIndex = $from.index(0)
  if (topIndex <= 0) return

  const tableNode = view.state.doc.child(topIndex - 1)
  if (tableNode.type.name !== 'table') return

  let tablePos = 0
  for (let index = 0; index < topIndex - 1; index += 1) {
    tablePos += view.state.doc.child(index).nodeSize
  }

  const nodeDom = view.nodeDOM(tablePos)
  const table =
    nodeDom instanceof HTMLTableElement
      ? nodeDom
      : nodeDom instanceof HTMLElement
        ? nodeDom.querySelector('table')
        : null
  if (!table) return

  window.requestAnimationFrame(() => {
    const scroller = table.closest(
      '.editor-scroll-area, .doc-scroll, [data-be-scroll-container]',
    ) as HTMLElement | null
    if (scroller) {
      const containerRect = scroller.getBoundingClientRect()
      const tableRect = table.getBoundingClientRect()
      const nextTop = scroller.scrollTop + tableRect.top - containerRect.top - 84
      scroller.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' })
      return
    }
    table.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
}
