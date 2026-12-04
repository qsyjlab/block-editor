import type { EditorView } from 'prosemirror-view'
import { addColumn, addRow, type TableRect } from 'prosemirror-tables'
import type { TableAxis } from './types'
import type { TableContext } from './table-geometry'
import { restoreSelectionAfterInsert } from './table-selection'

/**
 * 在指定网格线插入一行/一列。
 * boundary 为 0..width（或 0..height），与飞书插入点的语义一致：
 * 0 = 第一列/行之前，width = 最后一列/行之后。
 */
export function insertTableAxis(
  view: EditorView,
  ctx: TableContext,
  axis: TableAxis,
  boundary: number,
): boolean {
  const limit = axis === 'column' ? ctx.map.width : ctx.map.height
  const target = Math.max(0, Math.min(limit, Math.round(boundary)))

  const rect: TableRect = {
    map: ctx.map,
    tableStart: ctx.pos + 1,
    table: ctx.node,
    left: 0,
    right: ctx.map.width,
    top: 0,
    bottom: ctx.map.height,
  }

  const hadFocus = view.hasFocus()
  const tr = view.state.tr
  try {
    if (axis === 'column') addColumn(tr, rect, target)
    else addRow(tr, rect, target)
  } catch {
    return false
  }

  restoreSelectionAfterInsert(view, tr)
  view.dispatch(tr)
  if (hadFocus) view.focus()
  return true
}
