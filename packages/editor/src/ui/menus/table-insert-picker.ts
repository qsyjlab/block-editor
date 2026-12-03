import type { Editor } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'
import { resolveUILayerHost } from '../layer-root'
import { scrollTableAfterInsertion } from '../../extensions/table-interaction/table-geometry'

export interface TableInsertPickerOptions {
  title: string
  onSelect?: (rows: number, cols: number) => boolean | void
}

const MAX_ROWS = 8
const MAX_COLS = 10

function tableJson(rows: number, cols: number): JSONContent {
  return {
    type: 'table',
    content: Array.from({ length: rows }, (_, rowIndex) => ({
      type: 'tableRow',
      content: Array.from({ length: cols }, () => ({
        type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
        content: [{ type: 'paragraph' }],
      })),
    })),
  }
}

/**
 * 飞书风格表格尺寸选择器：在光标附近弹出 8×10 网格，hover 选择行列数。
 * 不直接插入；选择后由调用方决定 insertContent 或 replaceCurrentBlock。
 */
export function openTableInsertPicker(
  editor: Editor,
  options: TableInsertPickerOptions,
): () => void {
  document.querySelector('.be-table-insert-picker')?.remove()

  const host = resolveUILayerHost('dropdown')
  const panel = document.createElement('div')
  panel.className = 'be-table-insert-picker'
  panel.dataset.beLayerKind = 'table-insert-picker'
  panel.style.pointerEvents = 'auto'

  const header = document.createElement('div')
  header.className = 'be-table-insert-picker__header'
  const title = document.createElement('span')
  title.textContent = options.title
  const count = document.createElement('strong')
  count.className = 'be-table-insert-picker__count'
  count.textContent = '3 × 3'
  header.append(title, count)

  const grid = document.createElement('div')
  grid.className = 'be-table-insert-picker__grid'
  const cells: HTMLElement[][] = []
  for (let row = 0; row < MAX_ROWS; row += 1) {
    const rowCells: HTMLElement[] = []
    for (let col = 0; col < MAX_COLS; col += 1) {
      const cell = document.createElement('button')
      cell.type = 'button'
      cell.className = 'be-table-insert-picker__cell'
      cell.dataset.row = String(row + 1)
      cell.dataset.col = String(col + 1)
      cell.setAttribute('aria-label', `${col + 1} 列 × ${row + 1} 行`)
      cell.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
      })
      cell.addEventListener('mouseenter', () => highlight(row + 1, col + 1))
      cell.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        choose(row + 1, col + 1)
      })
      grid.appendChild(cell)
      rowCells.push(cell)
    }
    cells.push(rowCells)
  }

  const hint = document.createElement('div')
  hint.className = 'be-table-insert-picker__hint'
  hint.textContent = '点击选择表格大小'

  panel.append(header, grid, hint)
  host.appendChild(panel)
  position()

  let hoverRows = 3
  let hoverCols = 3
  highlight(hoverRows, hoverCols)

  function position() {
    const view = editor.view
    let left = window.innerWidth / 2 - 120
    let top = window.innerHeight / 2 - 130
    try {
      const coords = view.coordsAtPos(view.state.selection.from)
      left = coords.left
      top = coords.bottom + 8
    } catch {
      // keep center fallback
    }
    const panelRect = panel.getBoundingClientRect()
    left = Math.max(8, Math.min(left, window.innerWidth - panelRect.width - 8))
    top = Math.max(8, Math.min(top, window.innerHeight - panelRect.height - 8))
    panel.style.left = `${left}px`
    panel.style.top = `${top}px`
  }

  function highlight(rows: number, cols: number) {
    hoverRows = rows
    hoverCols = cols
    count.textContent = `${cols} × ${rows}`
    cells.forEach((rowCells, rowIndex) => {
      rowCells.forEach((cell, colIndex) => {
        cell.classList.toggle('is-active', rowIndex < rows && colIndex < cols)
      })
    })
  }

  function choose(rows: number, cols: number) {
    cleanup()
    if (options.onSelect?.(rows, cols)) return
    editor
      .chain()
      .focus()
      .insertContent([tableJson(rows, cols), { type: 'paragraph' }])
      .run()
    scrollTableAfterInsertion(editor.view, editor)
  }

  function onPointerDown(event: PointerEvent) {
    if (panel.contains(event.target as Node)) return
    cleanup()
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      cleanup()
    }
  }
  function onWindowChange() {
    position()
  }

  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('resize', onWindowChange)
  window.addEventListener('scroll', onWindowChange, true)

  let cleaned = false
  function cleanup() {
    if (cleaned) return
    cleaned = true
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('resize', onWindowChange)
    window.removeEventListener('scroll', onWindowChange, true)
    panel.remove()
  }

  return cleanup
}
