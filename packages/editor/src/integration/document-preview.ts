import type { JSONContent } from '@tiptap/core'
import { DOMSerializer, Node as PMNode, type Schema } from 'prosemirror-model'

export interface DocumentPreviewOptions {
  /** 图片展示地址解析（例如把 kb-file: 换成预签名 URL）；不写回文档 */
  resolveImageSrc?: (src: string) => string
}

function applyFigureAlign(figure: HTMLElement, align: string): void {
  figure.style.display = 'block'
  figure.style.margin =
    align === 'center' ? '8px auto' : align === 'right' ? '8px 0 8px auto' : '8px auto 8px 0'
  figure.style.width = align === 'full' ? '100%' : 'fit-content'
}

function renderImageNode(node: PMNode, options: DocumentPreviewOptions): HTMLElement {
  const attrs = node.attrs as {
    src?: string
    alt?: string
    title?: string
    caption?: string
    align?: string
    width?: number | null
    height?: number | null
  }
  const align = attrs.align || 'center'
  const figure = document.createElement('figure')
  figure.className = 'be-image-figure be-document-preview__image'
  figure.setAttribute('data-image', 'true')
  figure.setAttribute('data-align', align)
  applyFigureAlign(figure, align)

  const wrapper = document.createElement('div')
  wrapper.className = 'be-image-wrapper'
  wrapper.style.cssText = 'position:relative;display:inline-block;max-width:100%;'

  const rawSrc = attrs.src || ''
  const src = options.resolveImageSrc ? options.resolveImageSrc(rawSrc) : rawSrc
  if (src) {
    const img = document.createElement('img')
    img.src = src
    img.alt = attrs.alt || ''
    img.title = attrs.title || ''
    img.setAttribute('draggable', 'false')
    img.style.cssText = 'display:block;max-width:100%;height:auto;border-radius:4px;'
    if (attrs.width) {
      img.style.width = `${attrs.width}px`
      if (attrs.height) img.style.height = `${attrs.height}px`
    }
    if (align === 'full') {
      img.style.width = '100%'
      img.style.height = 'auto'
    }
    wrapper.appendChild(img)
  } else {
    const placeholder = document.createElement('div')
    placeholder.className = 'be-document-preview__image-placeholder'
    placeholder.textContent = attrs.alt || attrs.caption || '图片'
    wrapper.appendChild(placeholder)
  }
  figure.appendChild(wrapper)

  const caption = attrs.caption || ''
  if (caption) {
    const figcaption = document.createElement('figcaption')
    figcaption.className = 'be-image-caption'
    figcaption.textContent = caption
    figure.appendChild(figcaption)
  }
  return figure
}

/**
 * 用编辑器 schema 把内容只读渲染到宿主容器（历史版本回显等）。
 *
 * 不创建/不修改 live editor：按顶层节点逐个序列化，图片按 ImageEnhanced 的
 * figure 结构输出（不挂编辑控件），其它节点复用编辑器 schema 的 toDOM。
 */
export function renderDocumentPreview(
  target: HTMLElement,
  content: JSONContent | string,
  schema: Schema,
  options: DocumentPreviewOptions = {},
): void {
  const preview = document.createElement('div')
  preview.className = 'ProseMirror be-document-preview'

  if (typeof content === 'string') {
    preview.innerHTML = content
    if (options.resolveImageSrc) {
      preview.querySelectorAll<HTMLImageElement>('img[src]').forEach((img) => {
        const next = options.resolveImageSrc?.(img.getAttribute('src') || '')
        if (next) img.src = next
      })
    }
    target.replaceChildren(preview)
    return
  }

  let doc: PMNode
  try {
    doc = PMNode.fromJSON(schema, content)
  } catch {
    target.replaceChildren()
    return
  }
  const serializer = DOMSerializer.fromSchema(schema)
  const fragment = document.createDocumentFragment()
  doc.forEach((node) => {
    if (node.type.name === 'image') {
      fragment.appendChild(renderImageNode(node, options))
      return
    }
    fragment.appendChild(serializer.serializeNode(node))
  })
  preview.appendChild(fragment)
  target.replaceChildren(preview)
}
