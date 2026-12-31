import { Extension } from '@tiptap/core'

const COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

function parseNumber(value: string | null | undefined): number | null {
  if (!value) return null
  const match = /^(-?[\d.]+)\s*(px)?$/i.exec(value.trim())
  if (!match) return null
  const amount = Number(match[1])
  return Number.isFinite(amount) ? amount : null
}

function parseColor(element: HTMLElement): string | null {
  const raw =
    element.style.backgroundColor ||
    element.getAttribute('data-background-color') ||
    ''
  if (!raw) return null
  const trimmed = raw.trim()
  if (COLOR_PATTERN.test(trimmed)) return trimmed.toLowerCase()
  return null
}

/**
 * BlockDocument v2 中编辑器需要直存的排版/表格属性：
 * 段前段后、首行缩进、有序列表样式、表格行高、单元格背景/垂直对齐/水平对齐。
 * 列在 BlockAnchor 之外单独维护，避免与 blockId 耦合。
 */
export const BlockStyleAttrs = Extension.create({
  name: 'blockStyleAttrs',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          spaceBefore: {
            default: null,
            parseHTML: (element) => parseNumber(element.style.marginTop),
            renderHTML: (attributes) => {
              const value = Number(attributes.spaceBefore)
              return Number.isFinite(value) && value > 0
                ? { style: `margin-top: ${value}px` }
                : {}
            },
          },
          spaceAfter: {
            default: null,
            parseHTML: (element) => parseNumber(element.style.marginBottom),
            renderHTML: (attributes) => {
              const value = Number(attributes.spaceAfter)
              return Number.isFinite(value) && value > 0
                ? { style: `margin-bottom: ${value}px` }
                : {}
            },
          },
          indentFirstLine: {
            default: null,
            parseHTML: (element) => parseNumber(element.style.textIndent),
            renderHTML: (attributes) => {
              const value = Number(attributes.indentFirstLine)
              return Number.isFinite(value) && value !== 0
                ? { style: `text-indent: ${value}px` }
                : {}
            },
          },
        },
      },
      {
        types: ['orderedList'],
        attributes: {
          listStyle: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-list-style') || null,
            renderHTML: (attributes) => {
              const value = attributes.listStyle
              if (!value) return {}
              return { 'data-list-style': value, style: `list-style-type: ${value}` }
            },
          },
        },
      },
      {
        types: ['tableRow'],
        attributes: {
          height: {
            default: null,
            parseHTML: (element) => parseNumber(element.style.height || element.getAttribute('height')),
            renderHTML: (attributes) => {
              const value = Number(attributes.height)
              return Number.isFinite(value) && value > 0 ? { style: `height: ${value}px` } : {}
            },
          },
        },
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          backgroundColor: {
            default: null,
            parseHTML: (element) => parseColor(element),
            renderHTML: (attributes) => {
              const value = typeof attributes.backgroundColor === 'string' ? attributes.backgroundColor : ''
              return value ? { style: `background-color: ${value}`, 'data-background-color': value } : {}
            },
          },
          verticalAlign: {
            default: null,
            parseHTML: (element) => element.style.verticalAlign || null,
            renderHTML: (attributes) => {
              const value = typeof attributes.verticalAlign === 'string' ? attributes.verticalAlign : ''
              return value ? { style: `vertical-align: ${value}` } : {}
            },
          },
          textAlign: {
            default: null,
            parseHTML: (element) => element.style.textAlign || null,
            renderHTML: (attributes) => {
              const value = typeof attributes.textAlign === 'string' ? attributes.textAlign : ''
              return value ? { style: `text-align: ${value}` } : {}
            },
          },
        },
      },
    ]
  },
})
