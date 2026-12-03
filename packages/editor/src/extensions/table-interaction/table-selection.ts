import type { EditorView } from 'prosemirror-view'
import { CellSelection } from 'prosemirror-tables'
import { cellDomPos } from './table-geometry'

function resolveCell(table: HTMLTableElement, axis: 'row' | 'column', index: number) {
  if (axis === 'row') return table.rows[index]?.cells[0] as HTMLTableCellElement | undefined
  return table.rows[0]?.cells[index] as HTMLTableCellElement | undefined
}

export function selectTableAxis(
  view: EditorView,
  table: HTMLTableElement,
  axis: 'row' | 'column',
  index: number,
  fromIndex = index,
) {
  const fromCell = resolveCell(table, axis, Math.min(fromIndex, index))
  const toCell = resolveCell(table, axis, Math.max(fromIndex, index))
  if (!fromCell || !toCell) return false
  const fromPos = cellDomPos(view, fromCell)
  const toPos = cellDomPos(view, toCell)
  if (fromPos === null || toPos === null) return false
  const $from = view.state.doc.resolve(fromPos)
  const $to = view.state.doc.resolve(toPos)
  const selection =
    axis === 'row' ? CellSelection.rowSelection($from, $to) : CellSelection.colSelection($from, $to)
  view.dispatch(view.state.tr.setSelection(selection))
  return true
}
