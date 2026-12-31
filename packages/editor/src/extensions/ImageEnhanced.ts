/**
 * ImageEnhanced — extends @tiptap/extension-image with:
 *   - alignment (left / center / right / full-width)
 *   - custom width/height via drag-resize handles
 *   - optional caption text below the image
 *
 * NodeView is rendered as:
 *   <figure class="be-image-figure" data-align="…">
 *     <div class="be-image-wrapper">
 *       <img />
 *       <div class="be-resize-handle be-resize-handle-br" />   ← bottom-right corner
 *     </div>
 *     <figcaption class="be-image-caption" contenteditable="true">…</figcaption>
 *   </figure>
 */

import Image from '@tiptap/extension-image'
import { mergeAttributes } from '@tiptap/core'
import { NodeSelection } from 'prosemirror-state'
import { resolveEditorI18n } from '../i18n'
import type { ImageEnhancedI18n } from '../i18n/types'
import { openImagePreviewFromImage } from '../ui/components/ImagePreviewModal'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    imageEnhanced: {
      setImageAlign: (align: ImageAlign) => ReturnType
      setImageSize: (width: number, height?: number) => ReturnType
      /** 重新按 resolveSrc 计算展示地址（异步拿到预签名地址后调用） */
      refreshImageSources: () => ReturnType
    }
  }
}

export type ImageAlign = 'left' | 'center' | 'right' | 'full'

const MIN_WIDTH = 60
const MAX_WIDTH = 1200
export interface ImageEnhancedOptions {
  HTMLAttributes: Record<string, any>
  i18n: ImageEnhancedI18n
  enableCaption: boolean
  /**
   * 展示用 src 解析器：文档里保留原始 src（如 fileId），渲染时替换为可访问地址。
   * 仅影响 NodeView 展示，不写回节点属性，因此保存/导出仍是原始值。
   */
  resolveSrc?: (src: string) => string
}

const DEFAULT_IMAGE_ENHANCED_I18N: ImageEnhancedI18n = resolveEditorI18n('en-US').imageEnhanced

export const ImageEnhanced = Image.extend<ImageEnhancedOptions>({
  name: 'image',

  addOptions() {
    return {
      ...this.parent?.(),
      i18n: DEFAULT_IMAGE_ENHANCED_I18N,
      enableCaption: false,
      resolveSrc: undefined,
    }
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      align: {
        default: 'center' as ImageAlign,
        parseHTML: (el) =>
          (el.closest('figure')?.getAttribute('data-align') as ImageAlign) || 'center',
        renderHTML: () => ({}), // handled by NodeView / figure wrapper
      },
      width: {
        default: null as number | null,
        parseHTML: (el) => {
          const w = el.getAttribute('width') || el.style.width
          return w ? parseInt(w) : null
        },
        renderHTML: (attrs) => (attrs.width ? { width: attrs.width } : {}),
      },
      height: {
        default: null as number | null,
        parseHTML: (el) => {
          const h = el.getAttribute('height') || el.style.height
          return h ? parseInt(h) : null
        },
        renderHTML: (attrs) => (attrs.height ? { height: attrs.height } : {}),
      },
      caption: {
        default: '' as string,
        parseHTML: (el) => el.closest('figure')?.querySelector('figcaption')?.textContent || '',
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'figure[data-image] img' }, { tag: 'img[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)]
  },

  addCommands() {
    const resolveSrc = this.options.resolveSrc

    return {
      ...this.parent?.(),
      refreshImageSources:
        () =>
        ({ editor }) => {
          const images = editor.view.dom.querySelectorAll<HTMLImageElement>(
            'img[data-be-image-preview="true"]',
          )
          images.forEach((img) => {
            const rawSrc = img.dataset.beRawSrc || ''
            const nextSrc = resolveSrc ? resolveSrc(rawSrc) : rawSrc
            if (nextSrc && img.src !== nextSrc) img.src = nextSrc
          })
          return true
        },
      setImageAlign:
        (align: ImageAlign) =>
        ({ commands, editor }) => {
          if (!editor.isActive('image')) return false
          return commands.updateAttributes('image', { align })
        },
      setImageSize:
        (width: number, height?: number) =>
        ({ commands, editor }) => {
          if (!editor.isActive('image')) return false
          return commands.updateAttributes('image', {
            width,
            height: height ?? null,
          })
        },
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const resolveSrc = this.options.resolveSrc
      const align: ImageAlign = node.attrs.align || 'center'
      const initWidth: number | null = node.attrs.width
      const initHeight: number | null = node.attrs.height
      const caption: string = node.attrs.caption || ''

      // --- figure ---
      const figure = document.createElement('figure')
      figure.className = 'be-image-figure'
      figure.setAttribute('data-image', 'true')
      figure.setAttribute('data-align', align)
      applyFigureAlign(figure, align)

      // --- wrapper (positions the resize handle) ---
      const wrapper = document.createElement('div')
      wrapper.className = 'be-image-wrapper'
      wrapper.style.cssText = 'position:relative;display:inline-block;max-width:100%;'

      // --- img ---
      const img = document.createElement('img')
      const rawSrc = node.attrs.src || ''
      img.dataset.beRawSrc = rawSrc
      img.src = this.options.resolveSrc ? this.options.resolveSrc(rawSrc) : rawSrc
      img.alt = node.attrs.alt || ''
      img.title = node.attrs.title || ''
      img.setAttribute('data-be-image-preview', 'true')
      img.setAttribute('draggable', 'false')
      img.style.cssText =
        'display:block;max-width:100%;height:auto;border-radius:4px;cursor:zoom-in;'
      if (initWidth) {
        img.style.width = `${initWidth}px`
        if (initHeight) img.style.height = `${initHeight}px`
      }
      img.addEventListener('dragstart', (event) => {
        event.preventDefault()
      })

      // --- resize handle (bottom-right corner) ---
      const handle = document.createElement('div')
      handle.className = 'be-resize-handle'
      handle.style.cssText = `
        position:absolute;bottom:4px;right:4px;
        width:12px;height:12px;
        border-right:2px solid color-mix(in srgb, var(--brand-solid-text) 90%, transparent);
        border-bottom:2px solid color-mix(in srgb, var(--brand-solid-text) 90%, transparent);
        cursor:nwse-resize;
        opacity:0;transition:opacity 0.15s;
        z-index:10;
      `

      wrapper.addEventListener('mouseenter', () => {
        handle.style.opacity = '1'
      })
      wrapper.addEventListener('mouseleave', () => {
        handle.style.opacity = '0'
      })

      // drag-resize logic
      let startX = 0,
        startW = 0,
        startH = 0

      const onMove = (e: MouseEvent) => {
        const dx = e.clientX - startX
        const newW = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startW + dx))
        // maintain aspect ratio
        const ratio = startH / startW
        const newH = Math.round(newW * ratio)
        img.style.width = `${newW}px`
        img.style.height = `${newH}px`
      }

      const applyImageAttrs = (patch: Record<string, unknown>) => {
        const { state, dispatch } = editor.view

        let basePos: number | null = null
        if (typeof getPos === 'function') {
          basePos = getPos()
        } else {
          try {
            basePos = editor.view.posAtDOM(img, 0)
          } catch {
            basePos = null
          }
        }

        if (typeof basePos === 'number') {
          const candidates = [basePos, basePos + 1, Math.max(0, basePos - 1)]
          const resolvedPos = candidates.find((pos) => {
            const nodeAtPos = state.doc.nodeAt(pos)
            return nodeAtPos?.type.name === 'image'
          })

          if (typeof resolvedPos === 'number') {
            const currentNode = state.doc.nodeAt(resolvedPos)
            if (currentNode) {
              dispatch(
                state.tr.setNodeMarkup(
                  resolvedPos,
                  undefined,
                  { ...currentNode.attrs, ...patch },
                  currentNode.marks,
                ),
              )
              return true
            }
          }
        }

        return editor.chain().focus().updateAttributes('image', patch).run()
      }

      const onUp = (e: MouseEvent) => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        const dx = e.clientX - startX
        const newW = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startW + dx))
        const ratio = startH / startW
        const newH = Math.round(newW * ratio)
        if (typeof getPos === 'function') {
          applyImageAttrs({ width: newW, height: newH })
        }
      }

      handle.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        startX = e.clientX
        startW = img.offsetWidth || initWidth || 300
        startH = img.offsetHeight || initHeight || 200
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
      })

      // --- alignment toolbar (appears on click) ---
      const { bar: alignBar, setActiveAlign } = buildAlignBar(
        this.options.i18n,
        (newAlign) => {
          figure.setAttribute('data-align', newAlign)
          applyFigureAlign(figure, newAlign)
          applyImageAttrs({ align: newAlign })
        },
        () => openImagePreviewFromImage(img, this.options.i18n),
        align,
      )
      const setControlsVisible = (visible: boolean) => {
        alignBar.style.display = visible ? 'flex' : 'none'
        figure.classList.toggle('be-image-controls-active', visible)
        wrapper.classList.toggle('be-image-controls-active', visible)
      }
      setControlsVisible(false)

      const selectCurrentImageNode = () => {
        const { state, dispatch } = editor.view
        const candidatePositions = new Set<number>()

        if (typeof getPos === 'function') {
          try {
            const pos = getPos()
            candidatePositions.add(pos)
            candidatePositions.add(pos + 1)
            candidatePositions.add(Math.max(0, pos - 1))
          } catch {
            // Fall back to DOM position lookup below.
          }
        }

        ;[figure, wrapper, img].forEach((dom) => {
          try {
            const pos = editor.view.posAtDOM(dom, 0)
            for (let offset = -3; offset <= 3; offset += 1) {
              candidatePositions.add(Math.max(0, pos + offset))
            }
          } catch {
            // Ignore DOM nodes that ProseMirror cannot map directly.
          }
        })

        const nodePos = Array.from(candidatePositions).find((pos) => {
          const nodeAtPos = state.doc.nodeAt(pos)
          return nodeAtPos?.type.name === 'image'
        })
        if (typeof nodePos !== 'number') return false
        dispatch(state.tr.setSelection(NodeSelection.create(state.doc, nodePos)).scrollIntoView())
        editor.commands.setInteractionMode?.('block-selection')
        editor.view.focus()
        document.getSelection()?.removeAllRanges()
        return true
      }

      const activateImageControls = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        const controlsVisible = alignBar.style.display !== 'none'
        const selected = selectCurrentImageNode()
        setControlsVisible(selected)
        if (controlsVisible) {
          openImagePreviewFromImage(img, this.options.i18n)
        }
      }

      figure.addEventListener('mousedown', activateImageControls)
      img.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
      })
      img.addEventListener('dblclick', (e) => {
        e.preventDefault()
        e.stopPropagation()
        setControlsVisible(true)
        openImagePreviewFromImage(img, this.options.i18n)
      })
      const onDocumentClick = (event: MouseEvent) => {
        if (!figure.contains(event.target as Node)) {
          setControlsVisible(false)
        }
      }
      document.addEventListener('click', onDocumentClick)

      // --- figcaption ---
      let figcaption: HTMLElement | null = null
      if (this.options.enableCaption) {
        const nextFigcaption = document.createElement('figcaption')
        nextFigcaption.className = 'be-image-caption'
        nextFigcaption.contentEditable = 'true'
        nextFigcaption.style.cssText =
          'display:block;text-align:center;font-size:13px;color:var(--text-muted);margin-top:6px;min-height:1em;outline:none;'
        nextFigcaption.textContent = caption
        nextFigcaption.setAttribute('data-placeholder', this.options.i18n.captionPlaceholder)
        nextFigcaption.addEventListener('mousedown', (event) => {
          event.stopPropagation()
          figure.classList.add('be-image-caption-editing')
          setControlsVisible(false)
        })
        nextFigcaption.addEventListener('focus', () => {
          figure.classList.add('be-image-caption-editing')
          setControlsVisible(false)
        })
        nextFigcaption.addEventListener('blur', () => {
          figure.classList.remove('be-image-caption-editing')
        })
        nextFigcaption.addEventListener('input', () => {
          applyImageAttrs({ caption: nextFigcaption.textContent || '' })
        })
        figcaption = nextFigcaption
      }

      // --- assemble ---
      wrapper.appendChild(alignBar)
      wrapper.appendChild(img)
      wrapper.appendChild(handle)
      figure.appendChild(wrapper)
      if (figcaption) {
        figure.appendChild(figcaption)
      }

      return {
        dom: figure,
        // 图片是 atom 节点，figure 内的 class/样式/caption 变化都属于 NodeView UI，
        // 不能让 ProseMirror 把它们当成内容 mutation 后重建整个 NodeView。
        ignoreMutation: () => true,
        update(updatedNode) {
          if (updatedNode.type.name !== 'image') return false
          const newAlign: ImageAlign = updatedNode.attrs.align || 'center'
          figure.setAttribute('data-align', newAlign)
          applyFigureAlign(figure, newAlign)
          setActiveAlign(newAlign)
          // 文档里保存的可能是 kb-file:<fileId> 等原始 src，展示时必须继续走 resolveSrc，
          // 否则一次 width/align 更新就会把 NodeView 的 img.src 改回原始值导致图片裂开。
          const rawSrc = updatedNode.attrs.src || ''
          img.dataset.beRawSrc = rawSrc
          const resolvedSrc = resolveSrc ? resolveSrc(rawSrc) : rawSrc
          if (resolvedSrc && img.getAttribute('src') !== resolvedSrc) {
            img.src = resolvedSrc
          }
          img.alt = updatedNode.attrs.alt || ''
          img.title = updatedNode.attrs.title || ''
          if (updatedNode.attrs.width) {
            img.style.width = `${updatedNode.attrs.width}px`
            img.style.height = updatedNode.attrs.height ? `${updatedNode.attrs.height}px` : 'auto'
          } else {
            img.style.width = ''
            img.style.height = ''
          }
          const nextCaption = updatedNode.attrs.caption || ''
          if (
            figcaption &&
            document.activeElement !== figcaption &&
            nextCaption &&
            figcaption.textContent !== nextCaption
          ) {
            figcaption.textContent = nextCaption
          }
          return true
        },
        stopEvent(event) {
          const target = event.target as Node
          // Keep image node interactions fully handled by NodeView.
          if (figcaption && figcaption.contains(target)) return true
          if (alignBar.contains(target)) return true
          if (handle.contains(target)) return true
          if (img.contains(target)) return true
          return false
        },
        destroy() {
          document.removeEventListener('click', onDocumentClick)
          document.removeEventListener('mousemove', onMove)
          document.removeEventListener('mouseup', onUp)
        },
      }
    }
  },
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function applyFigureAlign(figure: HTMLElement, align: ImageAlign) {
  figure.style.display = 'block'
  figure.style.margin =
    align === 'center' ? '8px auto' : align === 'right' ? '8px 0 8px auto' : '8px auto 8px 0'
  figure.style.width = align === 'full' ? '100%' : 'fit-content'
  if (align === 'full') {
    const img = figure.querySelector('img') as HTMLImageElement | null
    if (img) {
      img.style.width = '100%'
      img.style.height = 'auto'
    }
  }
}

function buildAlignBar(
  i18n: ImageEnhancedI18n,
  onAlign: (align: ImageAlign) => void,
  onPreview: () => void,
  initialAlign: ImageAlign,
): { bar: HTMLElement; setActiveAlign: (align: ImageAlign) => void } {
  const bar = document.createElement('div')
  bar.className = 'be-image-align-bar be-image-toolbar'

  const opts: { align: ImageAlign; icon: string; title: string }[] = [
    {
      align: 'left',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/></svg>',
      title: i18n.alignLeft,
    },
    {
      align: 'center',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="21" y1="6" x2="3" y2="6"/><line x1="19" y1="12" x2="5" y2="12"/><line x1="21" y1="18" x2="3" y2="18"/></svg>',
      title: i18n.alignCenter,
    },
    {
      align: 'right',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="9" y2="12"/><line x1="21" y1="18" x2="7" y2="18"/></svg>',
      title: i18n.alignRight,
    },
    {
      align: 'full',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/><polyline points="7 9 3 12 7 15"/><polyline points="17 9 21 12 17 15"/></svg>',
      title: i18n.alignFull,
    },
  ]

  const alignButtons = new Map<ImageAlign, HTMLButtonElement>()
  opts.forEach(({ align, icon, title }) => {
    const btn = document.createElement('button')
    btn.className = 'icon-btn be-image-align-btn'
    btn.type = 'button'
    btn.innerHTML = icon
    btn.dataset.tooltip = title
    btn.setAttribute('aria-label', title)
    btn.setAttribute('data-align', align)
    const applyAlign = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      onAlign(align)
      setActiveAlign(align)
    }
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('click', applyAlign)
    bar.appendChild(btn)
    alignButtons.set(align, btn)
  })

  const divider = document.createElement('span')
  divider.className = 'divider'
  bar.appendChild(divider)

  const previewBtn = document.createElement('button')
  previewBtn.className = 'icon-btn'
  previewBtn.type = 'button'
  previewBtn.setAttribute('aria-label', i18n.previewImage)
  previewBtn.dataset.tooltip = i18n.previewImage
  previewBtn.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-6 10-6 10 6 10 6-3 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="3"/></svg>'
  const openPreview = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onPreview()
  }
  previewBtn.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  previewBtn.addEventListener('click', openPreview)
  bar.appendChild(previewBtn)

  function setActiveAlign(align: ImageAlign) {
    alignButtons.forEach((button, key) => {
      button.classList.toggle('active', key === align)
      button.setAttribute('aria-pressed', key === align ? 'true' : 'false')
    })
  }

  setActiveAlign(initialAlign)
  return { bar, setActiveAlign }
}
