import type { JSONContent } from '@tiptap/core'
import {
  BLOCK_DOCUMENT_VERSION,
  type BlockDocument,
  type BlockLayoutAttrs,
  type BlockNode,
  type CalloutType,
  type DocumentDefaults,
  type DocumentMetadata,
  type ExportProfile,
  type ImageAlign,
  type InlineMark,
  type InlineNode,
  type ListAttrs,
  type ListStyle,
  type SimpleInlineMarkType,
  type TextAlign,
  type TextStyleAttrs,
} from './block-document'

/**
 * Editor(Tiptap JSON) ↔ BlockDocument v2 编解码。
 *
 * P1 阶段编辑器内部仍由 Tiptap 节点驱动；本文件是唯一的转换入口，
 * 供 EditorCore / 知识库 / DOCX 适配器共用，业务侧不再自行转块。
 * 转换中无法表达的样式（如 editor 尚未支持的段落段前/段后）会丢弃，
 * 后续在 schema 补齐后再扩展。
 */

export interface BlockDocumentCodecOptions {
  defaults?: DocumentDefaults
  exportProfile?: ExportProfile
  metadata?: DocumentMetadata
  /** 缺失 blockId 时的 id 生成器；默认使用路径生成稳定 id */
  generateId?: (path: string) => string
  /** 遇到当前 P0 契约不支持的节点/标记时回调 */
  onUnsupported?: (node: unknown, path: string) => void
}

const ALIGN_VALUES = new Set<TextAlign>(['left', 'center', 'right', 'justify'])
const IMAGE_ALIGNS = new Set<ImageAlign>(['left', 'center', 'right', 'full'])
const CALLOUT_TYPES = new Set<CalloutType>(['info', 'success', 'warning', 'danger'])
const LIST_STYLES = new Set<ListStyle>([
  'decimal',
  'lower-alpha',
  'upper-alpha',
  'lower-roman',
  'upper-roman',
])

const ID_BEARING_NODE_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'codeBlock',
  'callout',
  'image',
  'horizontalRule',
  'columns',
  'column',
  'tocBlock',
])

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

function rgbToHex(value: string): string | undefined {
  const match = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(
    value.trim(),
  )
  if (!match) return undefined
  const channels = match.slice(1, 4).map((part) => clampInt(Number(part), 0, 255))
  return `#${channels.map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

const NAMED_COLORS: Record<string, string> = {
  yellow: '#ffff00',
  green: '#00ff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  blue: '#0000ff',
  red: '#ff0000',
  orange: '#ffa500',
  black: '#000000',
  white: '#ffffff',
}

export function normalizeCanonicalColor(value: unknown): string | undefined {
  const input = asString(value)?.trim()
  if (!input) return undefined
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(input)) return input.toLowerCase()
  if (input.startsWith('rgb')) return rgbToHex(input)
  return NAMED_COLORS[input.toLowerCase()]
}

function parseFontSizeValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  const raw = asString(value)?.trim()
  if (!raw) return undefined
  const match = /^([\d.]+)\s*(px|pt|rem|em)?$/i.exec(raw)
  if (!match) return undefined
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return undefined
  const unit = (match[2] || 'px').toLowerCase()
  if (unit === 'pt') return Math.round(((amount * 96) / 72) * 100) / 100
  if (unit === 'rem' || unit === 'em') return Math.round(amount * 16 * 100) / 100
  return amount
}

function parseLineHeightValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  const raw = asString(value)?.trim()
  if (!raw) return undefined
  if (raw.endsWith('%')) {
    const amount = parseFloat(raw)
    return Number.isFinite(amount) && amount > 0 ? amount / 100 : undefined
  }
  if (raw.endsWith('px')) {
    const amount = parseFloat(raw)
    return Number.isFinite(amount) && amount > 0 ? Math.round((amount / 16) * 100) / 100 : undefined
  }
  const amount = Number(raw)
  return Number.isFinite(amount) && amount > 0 ? amount : undefined
}

const INDENT_PX_PER_LEVEL = 32

function indentationOf(attrs: Record<string, any>): BlockLayoutAttrs['indent'] | undefined {
  const raw = attrs.indent
  const indent: { left?: number; firstLine?: number } = {}
  if (isRecord(raw)) {
    const left = asNumber(raw.left)
    const firstLine = asNumber(raw.firstLine)
    if (left !== undefined) indent.left = Math.max(0, left)
    if (firstLine !== undefined) indent.firstLine = firstLine
  } else {
    const level = asNumber(raw)
    if (level && level > 0) indent.left = Math.round(level) * INDENT_PX_PER_LEVEL
  }
  const firstLine = asNumber(attrs.indentFirstLine)
  if (firstLine !== undefined) indent.firstLine = firstLine
  return Object.keys(indent).length ? indent : undefined
}

function layoutAttrsOf(attrs: Record<string, any>): BlockLayoutAttrs {
  const layout: BlockLayoutAttrs = {}
  const textAlign = attrs.textAlign
  if (typeof textAlign === 'string' && ALIGN_VALUES.has(textAlign as TextAlign)) {
    layout.textAlign = textAlign as TextAlign
  }
  const indent = indentationOf(attrs)
  if (indent) layout.indent = indent
  const lineHeight = parseLineHeightValue(attrs.lineHeight)
  if (lineHeight) layout.lineHeight = lineHeight
  const spaceBefore = asNumber(attrs.spaceBefore)
  if (spaceBefore !== undefined) layout.spaceBefore = Math.max(0, spaceBefore)
  const spaceAfter = asNumber(attrs.spaceAfter)
  if (spaceAfter !== undefined) layout.spaceAfter = Math.max(0, spaceAfter)
  return layout
}

function listAttrsOf(node: JSONContent): ListAttrs {
  const attrs = isRecord(node.attrs) ? node.attrs : {}
  const result: ListAttrs = layoutAttrsOf(attrs)
  if (node.type === 'orderedList') {
    const start = asNumber(attrs.start)
    if (start !== undefined && start >= 1) result.start = Math.floor(start)
    const style = attrs.listStyle ?? attrs.style
    if (typeof style === 'string' && LIST_STYLES.has(style as ListStyle)) {
      result.style = style as ListStyle
    }
  }
  return result
}

function markToCanonical(mark: JSONContent, path: string, options: BlockDocumentCodecOptions): InlineMark | null {
  const type = mark.type || ''
  if (['bold', 'italic', 'underline', 'strike', 'code', 'subscript', 'superscript'].includes(type)) {
    return { type: type as SimpleInlineMarkType }
  }
  if (type === 'textStyle') {
    const attrs = isRecord(mark.attrs) ? mark.attrs : {}
    const style: TextStyleAttrs = {}
    const color = normalizeCanonicalColor(attrs.color)
    if (color) style.color = color
    const backgroundColor = normalizeCanonicalColor(attrs.backgroundColor)
    if (backgroundColor) style.backgroundColor = backgroundColor
    const fontFamily = asString(attrs.fontFamily)
    if (fontFamily) style.fontFamily = fontFamily
    const fontSize = parseFontSizeValue(attrs.fontSize)
    if (fontSize) style.fontSize = fontSize
    if (Object.keys(style).length) return { type: 'textStyle', attrs: style }
    return null
  }
  if (type === 'highlight') {
    const attrs = isRecord(mark.attrs) ? mark.attrs : {}
    const color = normalizeCanonicalColor(attrs.color) || '#ffff00'
    return { type: 'highlight', attrs: { color } }
  }
  if (type === 'link') {
    const attrs = isRecord(mark.attrs) ? mark.attrs : {}
    const href = asString(attrs.href)
    if (!href) return null
    return {
      type: 'link',
      attrs: {
        href,
        ...(asString(attrs.target) ? { target: asString(attrs.target) } : {}),
        ...(asString(attrs.title) ? { title: asString(attrs.title) } : {}),
      },
    }
  }
  options.onUnsupported?.(mark, path)
  return null
}

function inlineContentOf(
  content: JSONContent[] | undefined,
  path: string,
  options: BlockDocumentCodecOptions,
): InlineNode[] {
  const nodes: InlineNode[] = []
  for (let index = 0; index < (content || []).length; index += 1) {
    const child = content![index]
    if (child.type === 'hardBreak') {
      nodes.push({ type: 'hardBreak' })
      continue
    }
    if (child.type === 'text') {
      const marks = (child.marks || [])
        .map((mark, markIndex) => markToCanonical(mark, `${path}.mark.${index}.${markIndex}`, options))
        .filter((mark): mark is InlineMark => Boolean(mark))
      nodes.push({ type: 'text', text: child.text || '', ...(marks.length ? { marks } : {}) })
      continue
    }
    options.onUnsupported?.(child, `${path}.${index}`)
  }
  return nodes
}

type EditorMark = { type: string; attrs?: Record<string, any> }

function markFromCanonical(mark: InlineMark): EditorMark | null {
  switch (mark.type) {
    case 'textStyle': {
      const attrs: Record<string, unknown> = {}
      if (mark.attrs.color) attrs.color = mark.attrs.color
      if (mark.attrs.backgroundColor) attrs.backgroundColor = mark.attrs.backgroundColor
      if (mark.attrs.fontFamily) attrs.fontFamily = mark.attrs.fontFamily
      if (mark.attrs.fontSize !== undefined) attrs.fontSize = `${mark.attrs.fontSize}px`
      return Object.keys(attrs).length ? { type: 'textStyle', attrs } : null
    }
    case 'highlight':
      return { type: 'highlight', attrs: { color: mark.attrs.color } }
    case 'link':
      return { type: 'link', attrs: { ...mark.attrs } }
    default:
      return { type: mark.type }
  }
}

function inlineContentFromCanonical(nodes: InlineNode[] | undefined): JSONContent[] {
  return (nodes || []).map<JSONContent>((node) => {
    if (node.type === 'hardBreak') return { type: 'hardBreak' }
    const marks = (node.marks || [])
      .map(markFromCanonical)
      .filter((mark): mark is EditorMark => Boolean(mark))
    return { type: 'text', text: node.text, ...(marks.length ? { marks } : {}) }
  })
}

function editorLayoutAttrs(layout: BlockLayoutAttrs | undefined): Record<string, unknown> {
  const attrs: Record<string, unknown> = {}
  if (!layout) return attrs
  if (layout.textAlign) attrs.textAlign = layout.textAlign
  if (layout.lineHeight !== undefined) attrs.lineHeight = String(layout.lineHeight)
  if (layout.indent) {
    const level = clampInt((layout.indent.left || 0) / INDENT_PX_PER_LEVEL, 0, 6)
    if (level > 0) attrs.indent = level
    if (layout.indent.firstLine !== undefined) attrs.indentFirstLine = layout.indent.firstLine
  }
  if (layout.spaceBefore !== undefined) attrs.spaceBefore = layout.spaceBefore
  if (layout.spaceAfter !== undefined) attrs.spaceAfter = layout.spaceAfter
  return attrs
}

function editorBlockId(id: string, nodeType: string): Record<string, unknown> {
  return ID_BEARING_NODE_TYPES.has(nodeType) ? { blockId: id } : {}
}

function fallbackId(path: string, options: BlockDocumentCodecOptions): string {
  if (options.generateId) return options.generateId(path)
  return `auto_${path.replace(/[.]+/g, '_')}`
}

function blockIdOf(node: JSONContent, path: string, options: BlockDocumentCodecOptions): string {
  const raw = isRecord(node.attrs) ? node.attrs.blockId : undefined
  return asString(raw) || fallbackId(path, options)
}

function canonicalBlocksOf(
  content: JSONContent[] | undefined,
  parentPath: string,
  options: BlockDocumentCodecOptions,
): BlockNode[] {
  const blocks: BlockNode[] = []
  const list = content || []
  for (let index = 0; index < list.length; index += 1) {
    const node = list[index]
    const path = `${parentPath}.${index}`
    const block = canonicalBlockOf(node, path, options)
    if (block) blocks.push(block)
  }
  return blocks
}

function canonicalBlockOf(
  node: JSONContent,
  path: string,
  options: BlockDocumentCodecOptions,
): BlockNode | null {
  const type = node.type || ''
  const rawAttrs = isRecord(node.attrs) ? node.attrs : {}
  const id = blockIdOf(node, path, options)

  switch (type) {
    case 'paragraph': {
      const attrs = layoutAttrsOf(rawAttrs)
      return {
        id,
        type: 'paragraph',
        ...(Object.keys(attrs).length ? { attrs } : {}),
        ...(node.content?.length ? { content: inlineContentOf(node.content, path, options) } : {}),
      }
    }
    case 'heading': {
      const level = clampInt(asNumber(rawAttrs.level) ?? 1, 1, 6) as 1 | 2 | 3 | 4 | 5 | 6
      return {
        id,
        type: 'heading',
        attrs: { ...layoutAttrsOf(rawAttrs), level },
        ...(node.content?.length ? { content: inlineContentOf(node.content, path, options) } : {}),
      }
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const itemType = type === 'taskList' ? 'taskItem' : 'listItem'
      const items = (node.content || []).map((item, itemIndex) => {
        const itemPath = `${path}.item.${itemIndex}`
        const itemAttrs = isRecord(item.attrs) ? item.attrs : {}
        const itemId = blockIdOf(item, itemPath, options)
        const content = canonicalBlocksOf(item.content, itemPath, options)
        if (itemType === 'taskItem') {
          return {
            id: itemId,
            type: 'taskItem' as const,
            attrs: { checked: Boolean(itemAttrs.checked) },
            content,
          }
        }
        return { id: itemId, type: 'listItem' as const, content }
      })
      return {
        id,
        type: type as 'bulletList' | 'orderedList' | 'taskList',
        ...(Object.keys(listAttrsOf(node)).length ? { attrs: listAttrsOf(node) } : {}),
        content: items as any,
      }
    }
    case 'blockquote':
      return {
        id,
        type: 'blockquote',
        ...(Object.keys(layoutAttrsOf(rawAttrs)).length ? { attrs: layoutAttrsOf(rawAttrs) } : {}),
        content: canonicalBlocksOf(node.content, path, options),
      }
    case 'codeBlock': {
      const text = (node.content || []).map((child) => child.text || '').join('')
      const language = asString(rawAttrs.language)
      return { id, type: 'codeBlock', ...(language ? { attrs: { language } } : {}), text }
    }
    case 'callout': {
      const calloutType = CALLOUT_TYPES.has(rawAttrs.calloutType as CalloutType)
        ? (rawAttrs.calloutType as CalloutType)
        : 'info'
      return {
        id,
        type: 'callout',
        attrs: { ...layoutAttrsOf(rawAttrs), calloutType },
        content: canonicalBlocksOf(node.content, path, options),
      }
    }
    case 'horizontalRule':
      return { id, type: 'horizontalRule' }
    case 'table': {
      const rows: any[] = []
      let headerRows = 0
      let stillHeader = true
      const columnWidths: number[] = []
      for (let rowIndex = 0; rowIndex < (node.content || []).length; rowIndex += 1) {
        const row = node.content![rowIndex]
        const rowPath = `${path}.row.${rowIndex}`
        const cells: any[] = []
        let rowAllHeaders = true
        for (let cellIndex = 0; cellIndex < (row.content || []).length; cellIndex += 1) {
          const cell = row.content![cellIndex]
          const cellPath = `${rowPath}.cell.${cellIndex}`
          const cellAttrs = isRecord(cell.attrs) ? cell.attrs : {}
          const colwidth = Array.isArray(cellAttrs.colwidth)
            ? (cellAttrs.colwidth as unknown[]).map(asNumber).filter((v): v is number => v !== undefined)
            : []
          if (rowIndex === 0 && colwidth.length) columnWidths.push(...colwidth)
          const canonicalCellAttrs: Record<string, unknown> = {}
          const colspan = asNumber(cellAttrs.colspan)
          const rowspan = asNumber(cellAttrs.rowspan)
          if (colspan && colspan > 1) canonicalCellAttrs.colspan = Math.floor(colspan)
          if (rowspan && rowspan > 1) canonicalCellAttrs.rowspan = Math.floor(rowspan)
          const backgroundColor = normalizeCanonicalColor(cellAttrs.backgroundColor)
          if (backgroundColor) canonicalCellAttrs.backgroundColor = backgroundColor
          if (typeof cellAttrs.verticalAlign === 'string') {
            canonicalCellAttrs.verticalAlign = cellAttrs.verticalAlign
          }
          if (typeof cellAttrs.textAlign === 'string' && ALIGN_VALUES.has(cellAttrs.textAlign as TextAlign)) {
            canonicalCellAttrs.textAlign = cellAttrs.textAlign
          }
          const isHeader = cell.type === 'tableHeader'
          if (!isHeader) rowAllHeaders = false
          cells.push({
            id: blockIdOf(cell, cellPath, options),
            type: isHeader ? 'tableHeader' : 'tableCell',
            ...(Object.keys(canonicalCellAttrs).length ? { attrs: canonicalCellAttrs } : {}),
            content: canonicalBlocksOf(cell.content, cellPath, options),
          })
        }
        if (stillHeader && rowAllHeaders && row.content?.length) headerRows += 1
        else stillHeader = false
        const rowAttrs = isRecord(row.attrs) ? row.attrs : {}
        const height = asNumber(rowAttrs.height ?? rowAttrs.rowHeight)
        rows.push({
          id: blockIdOf(row, rowPath, options),
          type: 'tableRow',
          ...(height ? { attrs: { height } } : {}),
          content: cells,
        })
      }
      const tableAttrs: Record<string, unknown> = {}
      if (columnWidths.length) tableAttrs.columnWidths = columnWidths
      if (headerRows > 0) tableAttrs.headerRows = headerRows
      const indent = indentationOf(rawAttrs)
      if (indent) tableAttrs.indent = indent
      return {
        id,
        type: 'table',
        ...(Object.keys(tableAttrs).length ? { attrs: tableAttrs } : {}),
        content: rows,
      }
    }
    case 'image': {
      const src = asString(rawAttrs.src) || ''
      let source: { fileId?: string; url?: string } = {}
      if (src.startsWith('kb-file:')) source = { fileId: src.slice('kb-file:'.length) }
      else if (src) source = { url: src }
      const fileIdAttr = asString(rawAttrs.fileId)
      if (fileIdAttr) source.fileId = fileIdAttr
      if (!source.fileId && !source.url) return null
      const attrs: Record<string, unknown> = { source }
      const alt = asString(rawAttrs.alt)
      if (alt) attrs.alt = alt
      const caption = asString(rawAttrs.caption)
      if (caption) attrs.caption = caption
      const width = asNumber(rawAttrs.width)
      if (width && width > 0) attrs.width = width
      const height = asNumber(rawAttrs.height)
      if (height && height > 0) attrs.height = height
      const align = IMAGE_ALIGNS.has(rawAttrs.align as ImageAlign)
        ? (rawAttrs.align as ImageAlign)
        : undefined
      if (align) attrs.align = align
      return { id, type: 'image', attrs: attrs as any }
    }
    case 'columns': {
      const columns = (node.content || []).map((column, columnIndex) => {
        const columnPath = `${path}.column.${columnIndex}`
        const columnAttrs = isRecord(column.attrs) ? column.attrs : {}
        const width = asNumber(columnAttrs.width)
        return {
          id: blockIdOf(column, columnPath, options),
          type: 'column' as const,
          ...(width !== undefined && width > 0 ? { attrs: { width } } : {}),
          content: canonicalBlocksOf(column.content, columnPath, options),
        }
      })
      const columnCount = asNumber(rawAttrs.columnCount) ?? columns.length
      return {
        id,
        type: 'columns',
        attrs: { columnCount: Math.max(1, Math.floor(columnCount)) },
        content: columns,
      }
    }
    case 'tocBlock': {
      const maxLevel = asNumber(rawAttrs.maxLevel)
      return {
        id,
        type: 'tocBlock',
        ...(maxLevel ? { attrs: { maxLevel: clampInt(maxLevel, 1, 6) as 1 | 2 | 3 | 4 | 5 | 6 } } : {}),
      }
    }
    default:
      options.onUnsupported?.(node, path)
      return null
  }
}

function canonicalImageSrc(source: { fileId?: string; url?: string }): string {
  if (source.fileId) return `kb-file:${source.fileId}`
  return source.url || ''
}

function editorBlocksOf(blocks: BlockNode[]): JSONContent[] {
  return blocks.map((block) => editorBlockOf(block))
}

function editorBlockOf(block: BlockNode): JSONContent {
  switch (block.type) {
    case 'paragraph':
      return {
        type: 'paragraph',
        attrs: { ...editorBlockId(block.id, 'paragraph'), ...editorLayoutAttrs(block.attrs) },
        ...(block.content?.length ? { content: inlineContentFromCanonical(block.content) } : {}),
      }
    case 'heading':
      return {
        type: 'heading',
        attrs: {
          ...editorBlockId(block.id, 'heading'),
          level: block.attrs.level,
          ...editorLayoutAttrs(block.attrs),
        },
        ...(block.content?.length ? { content: inlineContentFromCanonical(block.content) } : {}),
      }
    case 'bulletList':
      return {
        type: 'bulletList',
        attrs: { ...editorBlockId(block.id, 'bulletList'), ...editorLayoutAttrs(block.attrs) },
        content: block.content.map((item) => ({
          type: 'listItem',
          attrs: editorBlockId(item.id, 'listItem'),
          content: editorBlocksOf(item.content),
        })),
      }
    case 'orderedList':
      return {
        type: 'orderedList',
        attrs: {
          ...editorBlockId(block.id, 'orderedList'),
          ...editorLayoutAttrs(block.attrs),
          ...(block.attrs?.start !== undefined ? { start: block.attrs.start } : {}),
          ...(block.attrs?.style ? { listStyle: block.attrs.style } : {}),
        },
        content: block.content.map((item) => ({
          type: 'listItem',
          attrs: editorBlockId(item.id, 'listItem'),
          content: editorBlocksOf(item.content),
        })),
      }
    case 'taskList':
      return {
        type: 'taskList',
        attrs: { ...editorBlockId(block.id, 'taskList'), ...editorLayoutAttrs(block.attrs) },
        content: block.content.map((item) => ({
          type: 'taskItem',
          attrs: { ...editorBlockId(item.id, 'taskItem'), checked: Boolean(item.attrs.checked) },
          content: editorBlocksOf(item.content),
        })),
      }
    case 'blockquote':
      return {
        type: 'blockquote',
        attrs: { ...editorBlockId(block.id, 'blockquote'), ...editorLayoutAttrs(block.attrs) },
        content: editorBlocksOf(block.content),
      }
    case 'codeBlock':
      return {
        type: 'codeBlock',
        attrs: {
          ...editorBlockId(block.id, 'codeBlock'),
          ...(block.attrs?.language ? { language: block.attrs.language } : {}),
        },
        content: block.text ? [{ type: 'text', text: block.text }] : [],
      }
    case 'callout':
      return {
        type: 'callout',
        attrs: {
          ...editorBlockId(block.id, 'callout'),
          calloutType: block.attrs.calloutType,
          ...editorLayoutAttrs(block.attrs),
        },
        content: editorBlocksOf(block.content),
      }
    case 'horizontalRule':
      return { type: 'horizontalRule', attrs: editorBlockId(block.id, 'horizontalRule') }
    case 'table': {
      let columnCursor = 0
      const widths = block.attrs?.columnWidths || []
      const rows = block.content.map((row, rowIndex) => {
        columnCursor = 0
        return {
          type: 'tableRow',
          attrs: {
            ...editorBlockId(row.id, 'tableRow'),
            ...(row.attrs?.height ? { height: row.attrs.height } : {}),
          },
          content: row.content.map((cell) => {
            const colspan = cell.attrs?.colspan || 1
            const cellWidths = widths.slice(columnCursor, columnCursor + colspan)
            columnCursor += colspan
            const attrs: Record<string, unknown> = {
              ...editorBlockId(cell.id, cell.type),
              ...(colspan > 1 ? { colspan } : {}),
              ...(cell.attrs?.rowspan && cell.attrs.rowspan > 1
                ? { rowspan: cell.attrs.rowspan }
                : {}),
              ...(cellWidths.length ? { colwidth: cellWidths } : {}),
              ...(cell.attrs?.backgroundColor ? { backgroundColor: cell.attrs.backgroundColor } : {}),
              ...(cell.attrs?.verticalAlign ? { verticalAlign: cell.attrs.verticalAlign } : {}),
              ...(cell.attrs?.textAlign ? { textAlign: cell.attrs.textAlign } : {}),
            }
            return {
              type: rowIndex < (block.attrs?.headerRows || 0) ? 'tableHeader' : cell.type,
              attrs,
              content: editorBlocksOf(cell.content),
            }
          }),
        }
      })
      return {
        type: 'table',
        attrs: {
          ...editorBlockId(block.id, 'table'),
          ...editorLayoutAttrs({ indent: block.attrs?.indent }),
        },
        content: rows,
      }
    }
    case 'image':
      return {
        type: 'image',
        attrs: {
          ...editorBlockId(block.id, 'image'),
          src: canonicalImageSrc(block.attrs.source),
          ...(block.attrs.alt ? { alt: block.attrs.alt } : {}),
          ...(block.attrs.caption ? { caption: block.attrs.caption } : {}),
          ...(block.attrs.width ? { width: block.attrs.width } : {}),
          ...(block.attrs.height ? { height: block.attrs.height } : {}),
          align: block.attrs.align || 'center',
        },
      }
    case 'columns':
      return {
        type: 'columns',
        attrs: {
          ...editorBlockId(block.id, 'columns'),
          columnCount: block.attrs.columnCount,
        },
        content: block.content.map((column) => ({
          type: 'column',
          attrs: {
            ...editorBlockId(column.id, 'column'),
            ...(column.attrs?.width !== undefined ? { width: column.attrs.width } : {}),
          },
          content: editorBlocksOf(column.content),
        })),
      }
    case 'tocBlock':
      return {
        type: 'tocBlock',
        attrs: {
          ...editorBlockId(block.id, 'tocBlock'),
          ...(block.attrs?.maxLevel ? { maxLevel: block.attrs.maxLevel } : {}),
        },
      }
  }
}

export function editorJsonToBlockDocument(
  json: JSONContent,
  options: BlockDocumentCodecOptions = {},
): BlockDocument {
  const document: BlockDocument = {
    version: BLOCK_DOCUMENT_VERSION,
    blocks: canonicalBlocksOf(json.content, 'b', options),
  }
  if (options.defaults) document.defaults = options.defaults
  if (options.exportProfile) document.exportProfile = options.exportProfile
  if (options.metadata) document.metadata = options.metadata
  return document
}

export function blockDocumentToEditorJson(document: BlockDocument): JSONContent {
  return {
    type: 'doc',
    content: editorBlocksOf(document.blocks || []),
  }
}
