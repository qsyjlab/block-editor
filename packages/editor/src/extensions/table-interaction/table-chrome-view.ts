import type { TableAxis, TableBoundaryHit, TableChromeI18n, TableChromeRect } from './types'
import type { TableContext } from './table-geometry'
import { bandRectOf, dotRectOf, insertLineRectOf, plusRectOf } from './table-geometry'

const PLUS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'

/**
 * 表格外围 chrome：上/左浅灰功能条 + 边界圆点 + 插入按钮 + 行列选中蓝条。
 * 所有元素都是单个 overlay 内的绝对定位节点，避免每个表格各自建层。
 */
export class TableChromeView {
  readonly root: HTMLElement
  private topBand: HTMLElement
  private leftBand: HTMLElement
  private hoverSegment: HTMLElement
  private dotsLayer: HTMLElement
  private insertButton: HTMLButtonElement
  private insertLine: HTMLElement
  private insertTooltip: HTMLElement
  private columnBar: HTMLElement
  private rowBar: HTMLElement
  private reorderLine: HTMLElement
  private i18n: TableChromeI18n
  private dotsSignature = ''
  private clipLeft = 0
  private clipRight = 0

  constructor(host: HTMLElement, i18n: TableChromeI18n) {
    this.i18n = i18n

    this.root = document.createElement('div')
    this.root.className = 'be-table-chrome'
    this.root.style.pointerEvents = 'none'

    this.topBand = document.createElement('div')
    this.topBand.className = 'be-table-chrome__band be-table-chrome__band--top'
    this.topBand.dataset.axis = 'column'
    this.leftBand = document.createElement('div')
    this.leftBand.className = 'be-table-chrome__band be-table-chrome__band--left'
    this.leftBand.dataset.axis = 'row'

    this.hoverSegment = document.createElement('div')
    this.hoverSegment.className = 'be-table-chrome__band-hover'

    this.dotsLayer = document.createElement('div')
    this.dotsLayer.className = 'be-table-chrome__dots'

    this.insertButton = document.createElement('button')
    this.insertButton.type = 'button'
    this.insertButton.className = 'be-table-chrome__insert'
    this.insertButton.innerHTML = PLUS_ICON
    this.insertButton.style.display = 'none'

    this.insertLine = document.createElement('div')
    this.insertLine.className = 'be-table-chrome__insert-line'
    this.insertLine.style.display = 'none'

    this.insertTooltip = document.createElement('div')
    this.insertTooltip.className = 'be-table-chrome__insert-tooltip'
    this.insertTooltip.style.display = 'none'
    this.insertTooltip.style.opacity = '0'

    this.columnBar = document.createElement('div')
    this.columnBar.className = 'be-table-chrome__selection be-table-chrome__selection--column'
    this.columnBar.style.display = 'none'
    this.rowBar = document.createElement('div')
    this.rowBar.className = 'be-table-chrome__selection be-table-chrome__selection--row'
    this.rowBar.style.display = 'none'

    this.reorderLine = document.createElement('div')
    this.reorderLine.className = 'be-table-chrome__reorder-line'
    this.reorderLine.style.display = 'none'

    this.root.append(
      this.topBand,
      this.leftBand,
      this.hoverSegment,
      this.dotsLayer,
      this.columnBar,
      this.rowBar,
      this.insertLine,
      this.insertButton,
      this.insertTooltip,
      this.reorderLine,
    )
    host.appendChild(this.root)
  }

  contains(node: Node | null): boolean {
    return Boolean(node && this.root.contains(node))
  }

  /** 显示/刷新功能条与圆点；只有几何变化时才重建圆点。 */
  showFrame(ctx: TableContext) {
    const wrapper = ctx.table.closest('.tableWrapper') as HTMLElement | null
    const wrapperRect = wrapper?.getBoundingClientRect()
    this.clipLeft = wrapperRect ? Math.max(ctx.rect.left, wrapperRect.left) : ctx.rect.left
    this.clipRight = wrapperRect ? Math.min(ctx.rect.right, wrapperRect.right) : ctx.rect.right
    // 兜底：整个 chrome 层按表格横向范围（左右各留 24px 给圆点/功能条）硬裁剪，
    // 即使功能条/圆点在缩进或横向滚动时算出了超出表格的范围，也不会画到编辑器/侧栏上。
    const chromeLeft = Math.max(0, this.clipLeft - 24)
    const chromeRight = Math.min(window.innerWidth, this.clipRight + 24)
    this.root.style.clipPath = `inset(0px ${Math.max(0, window.innerWidth - chromeRight)}px 0px ${chromeLeft}px)`

    // 宽表横向滚动时，功能条/圆点只覆盖滚动视口内可见的部分，避免画到右侧面板上。
    const topBand = bandRectOf(ctx, 'column')
    topBand.left = this.clipLeft
    topBand.width = Math.max(0, this.clipRight - this.clipLeft)
    this.place(this.topBand, topBand)
    const leftBand = bandRectOf(ctx, 'row')
    leftBand.left = this.clipLeft - (ctx.rect.left - leftBand.left)
    this.place(this.leftBand, leftBand)
    this.topBand.style.display = 'block'
    this.leftBand.style.display = 'block'

    const signature = this.signatureOf(ctx)
    if (signature === this.dotsSignature) return
    this.dotsSignature = signature
    this.renderDots(ctx)
  }

  private signatureOf(ctx: TableContext): string {
    const round = (value: number) => Math.round(value)
    const rect = ctx.rect
    return [
      round(rect.left),
      round(rect.top),
      round(rect.width),
      round(rect.height),
      ctx.columnBoundaries.map(round).join(','),
      ctx.rowBoundaries.map(round).join(','),
      round(this.clipLeft),
      round(this.clipRight),
    ].join('|')
  }

  private renderDots(ctx: TableContext) {
    this.dotsLayer.textContent = ''
    const fragment = document.createDocumentFragment()

    for (let boundary = 0; boundary <= ctx.map.width; boundary += 1) {
      fragment.appendChild(this.createDot(ctx, 'column', boundary, this.i18n.insertColumn))
    }
    for (let boundary = 0; boundary <= ctx.map.height; boundary += 1) {
      fragment.appendChild(this.createDot(ctx, 'row', boundary, this.i18n.insertRow))
    }
    this.dotsLayer.appendChild(fragment)
  }

  private createDot(
    ctx: TableContext,
    axis: TableAxis,
    boundary: number,
    label: string,
  ): HTMLElement {
    const dot = document.createElement('button')
    dot.type = 'button'
    dot.className = 'be-table-chrome__dot'
    dot.dataset.axis = axis
    dot.dataset.boundary = String(boundary)
    dot.setAttribute('aria-label', label)
    const rect = dotRectOf(ctx, axis, boundary)
    if (axis === 'column') {
      const centerX = rect.left + rect.width / 2
      if (centerX < this.clipLeft - 6 || centerX > this.clipRight + 6) {
        dot.style.display = 'none'
        return dot
      }
    } else {
      // 行方向的圆点固定在可见区域左缘；表格横向滚出后不能跟着跑到面板外
      const centerX = this.clipLeft - 16
      rect.left = centerX - rect.width / 2
    }
    this.place(dot, rect)
    return dot
  }

  setBandHover(segment: TableChromeRect | null) {
    if (!segment) {
      this.hoverSegment.style.display = 'none'
      return
    }
    this.place(this.hoverSegment, segment)
    this.hoverSegment.style.display = 'block'
  }

  showInsert(ctx: TableContext, hit: TableBoundaryHit) {
    const label = hit.axis === 'column' ? this.i18n.insertColumn : this.i18n.insertRow
    const rect = plusRectOf(ctx, hit.axis, hit.boundary)
    this.place(this.insertButton, rect)
    this.insertButton.dataset.axis = hit.axis
    this.insertButton.dataset.boundary = String(hit.boundary)
    this.insertButton.setAttribute('aria-label', label)
    this.insertButton.style.display = 'inline-flex'

    this.place(this.insertLine, insertLineRectOf(ctx, hit.axis, hit.boundary))
    this.insertLine.style.display = 'block'
    this.insertLine.dataset.axis = hit.axis

    this.insertTooltip.textContent = label
    this.insertTooltip.style.display = 'block'
    this.insertTooltip.style.opacity = '0'
    this.positionTooltip(rect)
  }

  /** 指针在插入按钮上时才显示飞书式深色 tooltip。 */
  setInsertTooltipVisible(visible: boolean) {
    if (this.insertButton.style.display === 'none') return
    this.insertTooltip.style.opacity = visible ? '1' : '0'
  }

  private positionTooltip(plus: TableChromeRect) {
    const tooltip = this.insertTooltip
    const gap = 8
    const width = tooltip.offsetWidth
    const height = tooltip.offsetHeight
    const centerX = plus.left + plus.width / 2
    const left = Math.max(8, Math.min(centerX - width / 2, window.innerWidth - width - 8))
    let top = plus.top - height - gap
    let placement: 'top' | 'bottom' = 'top'
    if (top < 8) {
      top = plus.top + plus.height + gap
      placement = 'bottom'
    }
    tooltip.dataset.placement = placement
    tooltip.style.left = `${Math.round(left)}px`
    tooltip.style.top = `${Math.round(top)}px`
  }

  hideInsert() {
    this.insertButton.style.display = 'none'
    this.insertLine.style.display = 'none'
    this.insertTooltip.style.display = 'none'
    this.insertTooltip.style.opacity = '0'
  }

  setSelectionBars(bars: { column?: TableChromeRect; row?: TableChromeRect }) {
    if (bars.column) {
      this.place(this.columnBar, bars.column)
      this.columnBar.style.display = 'block'
    } else {
      this.columnBar.style.display = 'none'
    }
    if (bars.row) {
      this.place(this.rowBar, bars.row)
      this.rowBar.style.display = 'block'
    } else {
      this.rowBar.style.display = 'none'
    }
  }

  showReorderLine(rect: TableChromeRect) {
    this.place(this.reorderLine, rect)
    this.reorderLine.style.display = 'block'
  }

  hideReorderLine() {
    this.reorderLine.style.display = 'none'
  }

  /** 收起悬停层，保留行列选中蓝条。 */
  hideHover() {
    this.topBand.style.display = 'none'
    this.leftBand.style.display = 'none'
    this.hoverSegment.style.display = 'none'
    this.dotsLayer.textContent = ''
    this.dotsSignature = ''
    this.hideInsert()
    this.hideReorderLine()
  }

  destroy() {
    this.root.remove()
  }

  private place(element: HTMLElement, rect: TableChromeRect) {
    element.style.left = `${Math.round(rect.left)}px`
    element.style.top = `${Math.round(rect.top)}px`
    element.style.width = `${Math.round(rect.width)}px`
    element.style.height = `${Math.round(rect.height)}px`
  }
}
