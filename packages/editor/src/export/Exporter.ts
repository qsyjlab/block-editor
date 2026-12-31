import { Editor } from '@tiptap/core'
import { saveAs } from 'file-saver'
import { editorToMarkdown } from '../utils/serializer'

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
    '.be-multiselect-bar',
    '.be-block-multiselect-overlays',
    '.be-table-chrome',
    '.be-table-interaction',
    '.be-table-toolbar',
    '.be-table-handle',
    '.be-table-insert-control',
    '.be-table-trigger-layer',
    '.be-table-insert-picker',
    '.be-table-insert-dot',
    '.be-table-axis-zone',
    '.be-table-column-selection-bar',
    '.be-table-row-selection-bar',
    '.be-table-insert-indicator',
    '.be-table-insert-tooltip',
    '.tippy-box',
    '.tippy-popper',
    '.comment-panel',
    '.outline-sidebar',
    '.ProseMirror-gapcursor',
  ].join(',')

  /**
   * html2canvas（html2pdf 0.14 内置版本）的颜色解析器不支持 CSS Color 4 的现代颜色函数。
   * Chrome/Edge 会把 `color-mix(...)`/`oklch(...)` 的计算值序列化成 `color(srgb ...)`，
   * 一旦导出内容里出现这类计算值（例如任务列表勾选态的文字划线色），PDF 导出会直接抛
   * `Attempting to parse an unsupported color function "color"`。
   * 这里在交给 html2canvas 之前，把导出副本里这类颜色属性内联成安全色。
   */
  private static readonly MODERN_COLOR_FUNCTION = /(?:color|oklch|oklab|lab|lch)\(/i

  private static readonly COLOR_PROPERTIES = [
    'color',
    'background-color',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'border-block-start-color',
    'border-block-end-color',
    'outline-color',
    'text-decoration-color',
    'caret-color',
    'column-rule-color',
    'accent-color',
    'fill',
    'stroke',
    '-webkit-text-fill-color',
  ] as const

  private static readonly COLOR_FUNCTION_PROPERTIES = [
    'box-shadow',
    'text-shadow',
    'background-image',
  ] as const

  constructor(private editor: Editor) {}

  /**
   * 把浏览器计算值 `color(srgb r g b / a)` 转成 html2canvas 支持的 rgba()。
   * 转换失败返回 null，由调用方使用属性兜底色。
   */
  private static modernColorToLegacy(value: string): string | null {
    const match = value.match(
      /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i,
    )
    if (!match) return null
    const toChannel = (raw: string) => Math.min(255, Math.max(0, Math.round(Number(raw) * 255)))
    const alpha = match[4] == null ? 1 : Math.min(1, Math.max(0, Number(match[4])))
    return `rgba(${toChannel(match[1])}, ${toChannel(match[2])}, ${toChannel(match[3])}, ${alpha})`
  }

  private colorFallback(property: string): string {
    if (property === 'background-color') return '#ffffff'
    if (property === 'color' || property === '-webkit-text-fill-color') return '#111827'
    if (
      property === 'text-decoration-color' ||
      property === 'outline-color' ||
      property === 'caret-color'
    ) {
      return '#9ca3af'
    }
    if (property.includes('border') || property === 'column-rule-color') return '#e5e7eb'
    if (property === 'fill' || property === 'stroke') return '#111827'
    return '#9ca3af'
  }

  /** 把导出副本中 html2canvas 无法解析的现代颜色计算值内联成安全色。 */
  private sanitizeExportElementColors(root: HTMLElement): void {
    const elements: HTMLElement[] = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))]
    for (const element of elements) {
      const computed = window.getComputedStyle(element)
      for (const property of Exporter.COLOR_PROPERTIES) {
        const value = computed.getPropertyValue(property)
        if (!value || !Exporter.MODERN_COLOR_FUNCTION.test(value)) continue
        const legacy = Exporter.modernColorToLegacy(value)
        element.style.setProperty(property, legacy ?? this.colorFallback(property), 'important')
      }
      for (const property of Exporter.COLOR_FUNCTION_PROPERTIES) {
        const value = computed.getPropertyValue(property)
        if (!value || value === 'none' || !Exporter.MODERN_COLOR_FUNCTION.test(value)) continue
        element.style.setProperty(property, 'none', 'important')
      }
    }
  }

  private createPdfExportElement(): { element: HTMLElement; cleanup: () => void } | null {
    const editorContainer =
      (this.editor.view.dom.closest('.editor-container') as HTMLElement | null) ||
      (document.querySelector('.editor-container') as HTMLElement | null)

    if (!editorContainer) return null

    const proseMirror = this.editor.view.dom as HTMLElement
    // EXP-002 根因：html2pdf 0.14 会把源元素深克隆进自己的容器，并按「文档流高度」测量。
    // 源元素若自身是 absolute/fixed（或带 transform），克隆后脱离文档流，
    // html2pdf 容器高度塌缩为 0 → canvas 高度 0 → 导出整页空白。
    // 因此结构上分两层：
    //  - exportRoot：absolute + 负偏移，只负责对用户不可见；
    //  - paper：文档流内的普通块，是交给 html2pdf 渲染的真正源元素。
    // A4 210mm - 左右各 10mm 页边距 = 190mm；190mm ≈ 718px @96dpi。
    // html2pdf 会按 jsPDF 页面减掉 margin 后再放元素；paper 若用 794px(210mm)
    // 会超出可用宽度，左右各被裁掉约 10mm。
    const PDF_PAGE_CONTENT_WIDTH_PX = 718
    const exportRoot = document.createElement('div')
    exportRoot.className = 'be-pdf-export-root'
    Object.assign(exportRoot.style, {
      position: 'absolute',
      left: '-20000px',
      top: '0',
      width: `${PDF_PAGE_CONTENT_WIDTH_PX + 80}px`,
      pointerEvents: 'none',
      zIndex: '0',
    })

    const paper = document.createElement('div')
    paper.className = 'be-pdf-export-paper'
    Object.assign(paper.style, {
      width: `${PDF_PAGE_CONTENT_WIDTH_PX}px`,
      padding: '40px',
      boxSizing: 'border-box',
      background: '#fff',
      color: '#111827',
    })

    const titleInput = editorContainer.querySelector('.doc-title-input') as HTMLInputElement | null
    if (titleInput?.value?.trim()) {
      const titleEl = document.createElement('h1')
      titleEl.textContent = titleInput.value.trim()
      titleEl.style.margin = '0 0 24px'
      titleEl.style.fontSize = '32px'
      titleEl.style.lineHeight = '1.3'
      titleEl.style.color = '#111827'
      paper.appendChild(titleEl)
    }

    const contentClone = proseMirror.cloneNode(true) as HTMLElement
    contentClone.style.display = 'block'
    contentClone.style.width = '100%'
    contentClone.style.minHeight = '1px'
    contentClone.style.color = '#111827'
    contentClone.querySelectorAll(Exporter.PDF_EXCLUDE_SELECTOR).forEach((el) => el.remove())
    paper.appendChild(contentClone)
    exportRoot.appendChild(paper)

    document.body.appendChild(exportRoot)
    this.sanitizeExportElementColors(paper)
    return {
      element: paper,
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
   * 导出为 PDF 文件 (使用 html2pdf.js)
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

    const opt = {
      margin: [10, 10, 10, 10] as [number, number, number, number],
      filename: finalFilename,
      image: { type: 'jpeg' as const, quality: 0.98 },
      // 分页避免把段落/列表/表格行从中间切开；否则 html2pdf 按 canvas 高度切页，
      // 会把一行文字横向截断成上下两半。
      pagebreak: {
        mode: ['css', 'legacy'],
        avoid: [
          'p',
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
          'li',
          'blockquote',
          'pre',
          'figure',
          'tr',
          'img',
          '.be-callout',
          '.be-image-figure',
        ],
      },
      html2canvas: {
        scale: 2,
        useCORS: true,
        logging: false,
        letterRendering: true,
        onclone: (clonedDoc: Document) => {
          this.sanitizeUnsupportedColorsOnClone(clonedDoc)
          clonedDoc.querySelectorAll(Exporter.PDF_EXCLUDE_SELECTOR).forEach((el) => el.remove())
        },
        ignoreElements: (el: Element) => {
          if (!(el instanceof HTMLElement)) return false
          return el.matches(Exporter.PDF_EXCLUDE_SELECTOR)
        },
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' as const },
    }

    try {
      const mod = await import('html2pdf.js')
      const html2pdf = (mod as any).default || (mod as any)
      if (typeof html2pdf !== 'function') {
        throw new Error('html2pdf loader failed')
      }
      await html2pdf().set(opt).from(element).save()
    } catch (e) {
      console.error('PDF export failed:', e)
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
    // 统一走 utils/serializer 的规范化管线（表格/任务列表/Callout/缩进 → GFM 友好形状）
    return editorToMarkdown(this.editor)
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
