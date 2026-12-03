import type { EditorView } from 'prosemirror-view'
import type { Editor } from '@tiptap/core'

export type TableAxis = 'row' | 'column'

export interface TableBoundaryHit {
  table: HTMLTableElement
  axis: TableAxis
  /** 0-based row/column boundary; 0 = before first row/column */
  boundary: number
  placement: 'before' | 'after'
  lineX: number
  lineY: number
  plusX: number
  plusY: number
}

export interface TableEdgeHit {
  table: HTMLTableElement
  axis: TableAxis
  index: number
}

export interface TableChromeI18n {
  insertRow: string
  insertColumn: string
}

export interface TableInteractionContext {
  view: EditorView
  editor: Editor
  i18n: TableChromeI18n
}
