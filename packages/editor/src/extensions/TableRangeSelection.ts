import { Extension } from '@tiptap/core'
import type { EditorView } from 'prosemirror-view'
import type { ResolvedPos } from 'prosemirror-model'
import { Plugin } from 'prosemirror-state'
import { CellSelection } from 'prosemirror-tables'

function cellRole($pos: ResolvedPos): number | null {
  for (let depth = $pos.depth; depth >= 1; depth -= 1) {
    const role = $pos.node(depth)?.type?.spec?.tableRole
    if (role === 'cell' || role === 'header_cell') return depth
  }
  return null
}

function cellPosFromDom(view: EditorView, cell: HTMLElement): number | null {
  try {
    const inside = view.posAtDOM(cell, 0)
    return [inside - 1, inside].find((pos) => {
      if (pos < 0) return false
      const node = view.state.doc.nodeAt(pos)
      return node?.type?.spec?.tableRole === 'cell' || node?.type?.spec?.tableRole === 'header_cell'
    }) ?? null
  } catch {
    return null
  }
}

function currentAnchorCellPos(view: EditorView): number | null {
  const selection = view.state.selection
  if (selection instanceof CellSelection) {
    return selection.$anchorCell.pos
  }
  const depth = cellRole(selection.$from)
  return depth === null ? null : selection.$from.before(depth)
}

/**
 * Shift+点击单元格形成矩形 CellSelection，补齐表格多选入口。
 * 文本编辑/普通点击不受影响。
 */
export const TableRangeSelection = Extension.create({
  name: 'tableRangeSelection',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              if (!event.shiftKey) return false
              const target = event.target as HTMLElement | null
              const cell = target?.closest('td, th') as HTMLElement | null
              if (!cell) return false

              const headCell = cellPosFromDom(view, cell)
              const anchorCell = currentAnchorCellPos(view)
              if (headCell === null || anchorCell === null) return false

              const anchorResolved = view.state.doc.resolve(anchorCell)
              const headResolved = view.state.doc.resolve(headCell)
              if (anchorResolved.node(-1) !== headResolved.node(-1)) return false

              const selection = CellSelection.create(view.state.doc, anchorCell, headCell)
              view.dispatch(view.state.tr.setSelection(selection))
              event.preventDefault()
              view.focus()
              return true
            },
          },
        },
      }),
    ]
  },
})
