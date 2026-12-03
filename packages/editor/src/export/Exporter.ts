import { Editor } from '@tiptap/core'
import { saveAs } from 'file-saver'

function normalizeCalloutLabel(type: string): 'INFO' | 'SUCCESS' | 'WARNING' | 'DANGER' {
  if (type === 'success') return 'SUCCESS'
  if (type === 'warning') return 'WARNING'
  if (type === 'danger') return 'DANGER'
  return 'INFO'
}

const CSS_COLOR_FN_RE =
  /color\(\s*(?:srgb|display-p3)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/gi

/** html2canvas 1.x 不认识 CSS Color 4 的 color(srgb/display-p3)，转成 rgba。 */
function normalizeUnsupportedCssColor(value: string): string {
  return value.replace(CSS_COLOR_FN_RE, (_match, r, g, b, a) => {
    const channel = (input: string) => Math.max(0, Math.min(255, Math.round(Number(input) * 255)))
    const alpha = a === undefined ? 1 : Math.max(0, Math.min(1, Number(a)))
    return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${alpha})`
  })
}

/** 把克隆节点里 html2canvas 不支持的颜色函数改成 rgba。 */
function sanitizeElementColors(root: ParentNode, view: Window | null = document.defaultView) {
  const properties = [
    'color',
    'backgroundColor',
    'borderTopColor',
    'borderRightColor',
    'borderBottomColor',
    'borderLeftColor',
    'outlineColor',
    'textDecorationColor',
    'caretColor',
    'boxShadow',
    'textShadow',
    'fill',
    'stroke',
  ] as const

  root.querySelectorAll<HTMLElement>('*').forEach((element) => {
    const style = view?.getComputedStyle(element)
    if (!style) return
    properties.forEach((property) => {
      const value = style[property]
      if (!value || !value.includes('color(')) return
      const normalized = normalizeUnsupportedCssColor(value)
      if (normalized === value) return
      ;(element.style as unknown as Record<string, string>)[property] = normalized
    })
  })
}

function transformCalloutToMarkdownFriendlyHtml(sourceHtml: string): string {
  const parser = new DOMParser()
  const doc = parser.parseFromString(sourceHtml, 'text/html')

  // 缩进属性用文本前缀保留，导入时再还原为 data-indent
  doc
    .querySelectorAll<HTMLElement>(
      'p[data-indent],h1[data-indent],h2[data-indent],h3[data-indent],h4[data-indent],h5[data-indent],h6[data-indent]',
    )
    .forEach((el) => {
      const level = Number(el.getAttribute('data-indent') || 0)
      if (level <= 0) return
      const prefix = `[indent:${level}] `
      if (el.firstChild?.nodeType === Node.TEXT_NODE) {
        el.firstChild.textContent = `${prefix}${el.firstChild.textContent || ''}`
      } else {
        el.insertBefore(doc.createTextNode(prefix), el.firstChild)
      }
    })

  // Tiptap 表格带 colgroup，且没有 thead；turndown-plugin-gfm 依赖
  // “THEAD 或第一个 TBODY 的首行全为 TH” 识别表头，否则整张表会以原始 HTML 保留。
  // 这里把全 TH 的首行提升为 thead，并移除 colgroup，保证导出为 GFM 表格。
  doc.querySelectorAll('table').forEach((table) => {
    const firstRow = table.rows[0]
    if (!firstRow) return
    const allHeaderCells = Array.from(firstRow.cells).every((cell) => cell.tagName === 'TH')
    if (!allHeaderCells) return
    if (!table.tHead) {
      const thead = doc.createElement('thead')
      thead.appendChild(firstRow.cloneNode(true))
      table.insertBefore(thead, table.firstChild)
      firstRow.remove()
    }
    table.querySelectorAll('colgroup').forEach((colgroup) => colgroup.remove())
  })

  // GFM 表格单元格不能包含多段换行；Tiptap 单元格内容是 <p>，turndown 会把
  // 段落替换成 \n\n，导致表格被拆成多行纯文本。导出前把单元格拍平成单行。
  doc.querySelectorAll('th,td').forEach((cell) => {
    const paragraphs = Array.from(cell.children).filter(
      (child) => child.tagName === 'P',
    ) as HTMLElement[]
    if (!paragraphs.length) {
      cell.querySelectorAll('br').forEach((br) => br.replaceWith(' '))
      return
    }
    const inlineHtml = paragraphs
      .map((paragraph) => paragraph.innerHTML.trim())
      .filter(Boolean)
      .join(' / ')
    const otherHtml = Array.from(cell.children)
      .filter((child) => child.tagName !== 'P')
      .map((child) => (child as HTMLElement).innerHTML.trim())
      .filter(Boolean)
      .join(' ')
    cell.innerHTML = [inlineHtml, otherHtml].filter(Boolean).join(' ')
    cell.querySelectorAll('br').forEach((br) => br.replaceWith(' '))
  })

  // callout 保留为 [!TYPE] 风格
  doc.querySelectorAll('div[data-callout-type]').forEach((callout) => {
    const calloutType = normalizeCalloutLabel(callout.getAttribute('data-callout-type') || 'info')
    const blockquote = doc.createElement('blockquote')

    const marker = doc.createElement('p')
    marker.textContent = `[!${calloutType}]`
    blockquote.appendChild(marker)

    const contentEl = callout.querySelector('.be-callout-content') as HTMLElement | null
    const source = contentEl || callout

    Array.from(source.children).forEach((child) => {
      blockquote.appendChild(child.cloneNode(true))
    })

    if (blockquote.children.length === 1) {
      const empty = doc.createElement('p')
      empty.textContent = ''
      blockquote.appendChild(empty)
    }

    callout.replaceWith(blockquote)
  })

  return doc.body.innerHTML
}

export class Exporter {
  private static readonly PDF_EXCLUDE_SELECTOR = [
    '.toolbar',
    '.toolbar-dropdown-menu',
    '.global-tooltip',
    '.table-bubble-menu',
    '.be-selection-tooltip',
    '.be-inline-toolbar',
    '.be-slash-menu',
    '.be-block-handle',
    '.be-block-handle-menu',
    '.code-block-header',
    '.be-image-align-bar',
    '.be-resize-handle',
    '.be-multiselect-bar',
    '.be-block-multiselect-overlays',
    '.tippy-box',
    '.tippy-popper',
    '.comment-panel',
    '.outline-sidebar',
    '.ProseMirror-gapcursor',
  ].join(',')

  constructor(private editor: Editor) {}

  private createPdfExportElement(): { element: HTMLElement; cleanup: () => void } | null {
    const editorContainer =
      (this.editor.view.dom.closest('.editor-container') as HTMLElement | null) ||
      (document.querySelector('.editor-container') as HTMLElement | null)

    if (!editorContainer) return null

    const proseMirror = this.editor.view.dom as HTMLElement
    const exportRoot = document.createElement('div')
    exportRoot.className = 'be-pdf-export-root be-editor-root'
    Object.assign(exportRoot.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '794px',
      padding: '40px',
      boxSizing: 'border-box',
      background: '#fff',
      color: '#111827',
      pointerEvents: 'none',
      zIndex: '-1',
    })

    const titleInput = editorContainer.querySelector('.doc-title-input') as HTMLInputElement | null
    if (titleInput?.value?.trim()) {
      const titleEl = document.createElement('h1')
      titleEl.textContent = titleInput.value.trim()
      titleEl.style.margin = '0 0 24px'
      titleEl.style.fontSize = '32px'
      titleEl.style.lineHeight = '1.3'
      titleEl.style.color = '#111827'
      exportRoot.appendChild(titleEl)
    }

    const contentClone = proseMirror.cloneNode(true) as HTMLElement
    contentClone.style.display = 'block'
    contentClone.style.width = '100%'
    contentClone.style.minHeight = '1px'
    contentClone.style.color = '#111827'
    contentClone.querySelectorAll(Exporter.PDF_EXCLUDE_SELECTOR).forEach((el) => el.remove())
    exportRoot.appendChild(contentClone)

    document.body.appendChild(exportRoot)
    // html2canvas 在 onclone 之前就会解析颜色；必须先把源节点的 computed color()
    // 写成 rgba，否则 color-mix 解析出的 color(srgb …) 会让它直接抛错/产出空白。
    sanitizeElementColors(exportRoot)
    return {
      element: exportRoot,
      cleanup: () => {
        if (exportRoot.parentElement === document.body) {
          document.body.removeChild(exportRoot)
        }
      },
    }
  }

  private sanitizeUnsupportedColorsOnClone(clonedDoc: Document) {
    clonedDoc.querySelectorAll('style').forEach((styleEl) => {
      const cssText = styleEl.textContent
      if (!cssText || !cssText.includes('oklch(')) return
      styleEl.textContent = cssText.replace(/oklch\([^)]*\)/g, '#3b82f6')
    })
    sanitizeElementColors(clonedDoc)
  }

  /**
   * 打印文档 (浏览器原生)
   */
  public async print(): Promise<void> {
    const originalTitle = document.title
    const docTitleInput = document.querySelector('.doc-title-input') as HTMLInputElement
    if (docTitleInput && docTitleInput.value) {
      document.title = docTitleInput.value
    }

    window.print()

    document.title = originalTitle
  }

  /**
   * 导出为 PDF 文件（html2canvas + jsPDF 分页）
   */
  public async exportToPdf(filename: string = 'document.pdf'): Promise<void> {
    const exportPayload = this.createPdfExportElement()
    if (!exportPayload) {
      alert('Could not find editor content to export.')
      return
    }

    const { element, cleanup } = exportPayload

    // Get title for filename
    const docTitleInput = document.querySelector('.doc-title-input') as HTMLInputElement
    let finalFilename = filename
    if (docTitleInput && docTitleInput.value) {
      finalFilename = docTitleInput.value.endsWith('.pdf')
        ? docTitleInput.value
        : `${docTitleInput.value}.pdf`
    }

    try {
      // 不走 html2pdf：其 UMD 入口在 Vite/ESM 下拿不到 external html2canvas，
      // 且 0.14 + jsPDF 4 会静默产出空白页。这里直接用 html2canvas + jsPDF 分页。
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ])
      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        onclone: (clonedDoc: Document) => {
          this.sanitizeUnsupportedColorsOnClone(clonedDoc)
          clonedDoc.querySelectorAll(Exporter.PDF_EXCLUDE_SELECTOR).forEach((el) => el.remove())
        },
      })
      if (!canvas.width || !canvas.height) {
        throw new Error('PDF canvas is empty')
      }

      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()
      const margin = 10
      const contentWidth = pageWidth - margin * 2
      const contentHeight = pageHeight - margin * 2
      // 每页截取原图的一段，避免整图缩放后字太小
      const sliceHeight = Math.max(1, Math.floor((canvas.width * contentHeight) / contentWidth))
      const pageCanvas = document.createElement('canvas')
      const pageContext = pageCanvas.getContext('2d')
      if (!pageContext) throw new Error('Cannot create PDF page canvas')

      let offset = 0
      let pageIndex = 0
      while (offset < canvas.height) {
        const height = Math.min(sliceHeight, canvas.height - offset)
        pageCanvas.width = canvas.width
        pageCanvas.height = height
        pageContext.fillStyle = '#ffffff'
        pageContext.fillRect(0, 0, canvas.width, height)
        pageContext.drawImage(canvas, 0, offset, canvas.width, height, 0, 0, canvas.width, height)

        if (pageIndex > 0) pdf.addPage()
        const imageData = pageCanvas.toDataURL('image/jpeg', 0.92)
        const renderHeight = (height * contentWidth) / canvas.width
        pdf.addImage(imageData, 'JPEG', margin, margin, contentWidth, renderHeight)
        offset += height
        pageIndex += 1
      }

      pdf.save(finalFilename)
    } catch (error) {
      console.error('PDF export failed:', error)
      alert('PDF 导出失败，已降级为浏览器打印。')
      await this.print()
    } finally {
      cleanup()
    }
  }

  /**
   * 导出为 DOCX
   */
  public async exportToDocx(filename: string = 'document.docx'): Promise<void> {
    try {
      const [{ DocxSerializer }, { Packer }] = await Promise.all([
        import('./DocxSerializer'),
        import('docx'),
      ])
      const serializer = new DocxSerializer(this.editor)
      const doc = await serializer.serialize()

      const blob = await Packer.toBlob(doc)

      // 如果没有指定后缀，自动添加
      const finalFilename = filename.endsWith('.docx') ? filename : `${filename}.docx`
      saveAs(blob, finalFilename)
    } catch (error) {
      console.error('DOCX export failed:', error)
      alert('导出 Word 文档失败，请查看控制台错误信息。')
    }
  }

  public async toMarkdownText(): Promise<string> {
    const html = this.editor.getHTML()
    const normalizedHtml = transformCalloutToMarkdownFriendlyHtml(html)

    const [{ default: TurndownService }, { gfm }] = await Promise.all([
      import('turndown'),
      import('turndown-plugin-gfm'),
    ])

    const turndownService = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
    })
    turndownService.use(gfm)

    return turndownService.turndown(normalizedHtml)
  }

  public async exportToMarkdown(filename: string = 'document.md'): Promise<void> {
    try {
      const markdown = await this.toMarkdownText()
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const finalFilename = filename.endsWith('.md') ? filename : `${filename}.md`
      saveAs(blob, finalFilename)
    } catch (error) {
      console.error('Markdown export failed:', error)
      alert('导出 Markdown 失败，请查看控制台错误信息。')
    }
  }
}
