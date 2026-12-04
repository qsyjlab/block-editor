export type TableAxis = 'row' | 'column'

/** 表格几何快照：只描述 DOM 坐标，不含 ProseMirror 内部结构。 */
export interface TableMetrics {
  table: HTMLTableElement
  /** 表格节点在文档中的起始位置 */
  pos: number
  rect: DOMRect
  /** 长度 = 表宽 + 1，单位 px（含合并单元格的插值边界） */
  columnBoundaries: number[]
  /** 长度 = 表高 + 1，单位 px */
  rowBoundaries: number[]
  firstRowRect: DOMRect
  firstColumnWidth: number
}

/** 插入点：boundary 为 0..width（或 0..height），表示在第 boundary 条网格线上插入。 */
export interface TableBoundaryHit {
  axis: TableAxis
  boundary: number
}

export interface TableChromeI18n {
  insertRow: string
  insertColumn: string
}

export interface TableChromeRect {
  left: number
  top: number
  width: number
  height: number
}
