import type { EditorView } from 'prosemirror-view'
import type { ResolvedPos } from 'prosemirror-model'
import { Selection, TextSelection, type Transaction } from 'prosemirror-state'
import { CellSelection, selectedRect } from 'prosemirror-tables'
import type { TableAxis } from './types'
import type { TableContext } from './table-geometry'

export interface AxisSelectionInfo {
  table: HTMLTableElement
  rect: { left: number; right: number; top: number; bottom: number }
  column: boolean
  row: boolean
}

function cellPosAt(ctx: TableContext, row: number, col: number): number | null {
  const index = row * ctx.map.width + col
  const offset = ctx.map.map[index]
  if (offset === undefined) return null
  return ctx.pos + 1 + offset
}

function isCellResolved($pos: ResolvedPos): boolean {
  const role = $pos.nodeAfter?.type.spec?.tableRole
  return role === 'cell' || role === 'header_cell'
}

/** 选中整行/整列（或 from..to 区间），使用 CellSelection 保持表格命令可用。 */
export function selectAxisRange(
  view: EditorView,
  ctx: TableContext,
  axis: TableAxis,
  fromIndex: number,
  toIndex: number,
): boolean {
  const maxIndex = axis === 'column' ? ctx.map.width - 1 : ctx.map.height - 1
  if (maxIndex < 0) return false
  const from = Math.max(0, Math.min(maxIndex, Math.min(fromIndex, toIndex)))
  const to = Math.max(0, Math.min(maxIndex, Math.max(fromIndex, toIndex)))

  const anchorPos = axis === 'column' ? cellPosAt(ctx, 0, from) : cellPosAt(ctx, from, 0)
  const headPos =
    axis === 'column'
      ? cellPosAt(ctx, ctx.map.height - 1, to)
      : cellPosAt(ctx, to, ctx.map.width - 1)
  if (anchorPos === null || headPos === null) return false

  try {
    const $anchor = view.state.doc.resolve(anchorPos)
    const $head = view.state.doc.resolve(headPos)
    const selection =
      axis === 'column'
        ? CellSelection.colSelection($anchor, $head)
        : CellSelection.rowSelection($anchor, $head)
    view.dispatch(view.state.tr.setSelection(selection))
    return true
  } catch {
    return false
  }
}

/** 当前选区若是整行/整列选择，返回表格 DOM 与行列区间。 */
export function axisSelectionFromState(view: EditorView): AxisSelectionInfo | null {
  const selection = view.state.selection
  if (!(selection instanceof CellSelection)) return null

  let rect: { left: number; right: number; top: number; bottom: number }
  try {
    const selected = selectedRect(view.state)
    rect = {
      left: selected.left,
      right: selected.right,
      top: selected.top,
      bottom: selected.bottom,
    }
  } catch {
    return null
  }

  const table = tableDomForCell(view, selection)
  if (!table) return null

  return {
    table,
    rect,
    column: selection.isColSelection(),
    row: selection.isRowSelection(),
  }
}

function tableDomForCell(view: EditorView, selection: CellSelection): HTMLTableElement | null {
  const $cell = selection.$anchorCell
  let depth = $cell.depth
  while (depth >= 0 && $cell.node(depth).type.name !== 'table') depth -= 1
  if (depth < 0) return null
  const tablePos = $cell.before(depth)
  const dom = view.nodeDOM(tablePos)
  if (dom instanceof HTMLTableElement) return dom
  if (dom instanceof HTMLElement) return dom.querySelector('table')
  return null
}

/** 插入行/列后恢复原选区：CellSelection 重建，文本/节点选区按位置映射。 */
export function restoreSelectionAfterInsert(view: EditorView, tr: Transaction): void {
  const original = view.state.selection

  if (original instanceof CellSelection) {
    const anchor = tr.mapping.map(original.$anchorCell.pos)
    const head = tr.mapping.map(original.$headCell.pos)
    try {
      const $anchor = tr.doc.resolve(anchor)
      const $head = tr.doc.resolve(head)
      if (isCellResolved($anchor) && isCellResolved($head)) {
        tr.setSelection(new CellSelection($anchor, $head))
        return
      }
    } catch {
      // fall through
    }
  }

  if (original instanceof TextSelection && !original.empty) {
    try {
      tr.setSelection(
        TextSelection.create(tr.doc, tr.mapping.map(original.from), tr.mapping.map(original.to)),
      )
      return
    } catch {
      // fall through
    }
  }

  const mapped = tr.mapping.map(original.head)
  try {
    tr.setSelection(Selection.near(tr.doc.resolve(mapped), 1))
  } catch {
    // keep prosemirror-tables' own selection
  }
}
