import type { TableAxis, TableBoundaryHit } from './types'

export class TableChromeView {
  readonly root: HTMLElement
  private hoverFrame: HTMLElement
  private edgeBar: HTMLElement
  private insertLine: HTMLElement
  private insertPlus: HTMLButtonElement
  private tooltip: HTMLElement

  constructor(host: HTMLElement, onInsert: () => void) {
    this.root = document.createElement('div')
    this.root.className = 'be-table-interaction'
    this.root.dataset.version = 'v2'
    this.root.style.pointerEvents = 'none'

    this.hoverFrame = document.createElement('div')
    this.hoverFrame.className = 'be-table-interaction__hover-frame'
    this.hoverFrame.style.display = 'none'

    this.edgeBar = document.createElement('div')
    this.edgeBar.className = 'be-table-interaction__edge-bar'
    this.edgeBar.style.display = 'none'

    this.insertLine = document.createElement('div')
    this.insertLine.className = 'be-table-interaction__insert-line'
    this.insertLine.style.display = 'none'

    this.insertPlus = document.createElement('button')
    this.insertPlus.type = 'button'
    this.insertPlus.className = 'be-table-interaction__insert-plus'
    this.insertPlus.textContent = '+'
    this.insertPlus.style.display = 'none'
    this.insertPlus.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    this.insertPlus.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      onInsert()
    })

    this.tooltip = document.createElement('div')
    this.tooltip.className = 'be-table-interaction__tooltip'
    this.tooltip.style.display = 'none'

    this.root.append(this.hoverFrame, this.edgeBar, this.insertLine, this.insertPlus, this.tooltip)
    host.appendChild(this.root)
  }

  showHover(table: HTMLTableElement) {
    const rect = table.getBoundingClientRect()
    Object.assign(this.hoverFrame.style, {
      display: 'block',
      left: `${rect.left - 2}px`,
      top: `${rect.top - 2}px`,
      width: `${rect.width + 4}px`,
      height: `${rect.height + 4}px`,
    })
  }

  showEdge(table: HTMLTableElement, axis: TableAxis, index: number) {
    const tableRect = table.getBoundingClientRect()
    if (axis === 'row') {
      const rowRect = table.rows[index]?.getBoundingClientRect()
      if (!rowRect) return
      Object.assign(this.edgeBar.style, {
        display: 'block',
        left: `${tableRect.left - 12}px`,
        top: `${rowRect.top}px`,
        width: '4px',
        height: `${rowRect.height}px`,
      })
    } else {
      const cellRect = table.rows[0]?.cells[index]?.getBoundingClientRect()
      if (!cellRect) return
      Object.assign(this.edgeBar.style, {
        display: 'block',
        left: `${cellRect.left}px`,
        top: `${tableRect.top - 12}px`,
        width: `${cellRect.width}px`,
        height: '4px',
      })
    }
  }

  showInsert(hit: TableBoundaryHit, label: string) {
    if (hit.axis === 'row') {
      Object.assign(this.insertLine.style, {
        display: 'block',
        left: `${hit.table.getBoundingClientRect().left}px`,
        top: `${hit.lineY - 1}px`,
        width: `${hit.table.getBoundingClientRect().width}px`,
        height: '2px',
      })
    } else {
      Object.assign(this.insertLine.style, {
        display: 'block',
        left: `${hit.lineX - 1}px`,
        top: `${hit.table.getBoundingClientRect().top}px`,
        width: '2px',
        height: `${hit.table.getBoundingClientRect().height}px`,
      })
    }
    Object.assign(this.insertPlus.style, {
      display: 'flex',
      left: `${hit.plusX - 11}px`,
      top: `${hit.plusY - 11}px`,
    })
    Object.assign(this.tooltip.style, {
      display: 'block',
      left: `${hit.axis === 'row' ? hit.plusX - 92 : hit.plusX - 30}px`,
      top: `${hit.axis === 'row' ? hit.plusY - 34 : hit.plusY - 30}px`,
    })
    this.tooltip.textContent = label
  }

  hide() {
    this.hoverFrame.style.display = 'none'
    this.edgeBar.style.display = 'none'
    this.insertLine.style.display = 'none'
    this.insertPlus.style.display = 'none'
    this.tooltip.style.display = 'none'
  }

  destroy() {
    this.root.remove()
  }
}
