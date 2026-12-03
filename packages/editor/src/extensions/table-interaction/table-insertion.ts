import type { EditorView } from 'prosemirror-view'
import type { Command, Selection, Transaction } from 'prosemirror-state'
import { TextSelection } from 'prosemirror-state'
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
} from 'prosemirror-tables'
import { cellDomPos } from './table-geometry'

function anchorCell(table: HTMLTableElement, axis: 'row' | 'column', boundary: number): HTMLTableCellElement | null {
  if (axis === 'row') {
    const rowIndex = Math.max(0, Math.min(table.rows.length - 1, boundary === table.rows.length ? boundary - 1 : boundary))
    return (table.rows[rowIndex]?.cells[0] as HTMLTableCellElement | undefined) ?? null
  }
  const row = table.rows[0]
  if (!row) return null
  const col = Math.max(0, Math.min(row.cells.length - 1, boundary === row.cells.length ? boundary - 1 : boundary))
  return (row.cells[col] as HTMLTableCellElement | undefined) ?? null
}

export function insertTableAxis(
  view: EditorView,
  table: HTMLTableElement,
  axis: 'row' | 'column',
  boundary: number,
  placement: 'before' | 'after',
): boolean {
  const cell = anchorCell(table, axis, boundary)
  if (!cell) return false
  const pos = cellDomPos(view, cell)
  if (pos === null) return false
  const originalSelection: Selection = view.state.selection
  const anchorPos = Math.min(pos + 1, view.state.doc.content.size)
  const tempState = view.state.apply(
    view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(anchorPos))),
  )
  const command: Command =
    axis === 'column'
      ? placement === 'before'
        ? addColumnBefore
        : addColumnAfter
      : placement === 'before'
        ? addRowBefore
        : addRowAfter

  const captured: Transaction[] = []
  const accepted = command(tempState, (transaction: Transaction) => {
    captured.push(transaction)
  })
  const tr = captured[0]
  if (!accepted || !tr) return false
  const mapped = originalSelection.map(tr.doc, tr.mapping)
  tr.setSelection(mapped)
  view.dispatch(tr)
  view.focus()
  return true
}
