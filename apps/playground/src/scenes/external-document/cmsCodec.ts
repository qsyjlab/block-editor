import { defineDocumentCodec } from '@block-editor/editor'
import type { JSONContent } from '@block-editor/editor'

/**
 * 一个与编辑器内核无关的“扁平块文档”示例模型。
 *
 * 它模拟知识库 / CMS 常见的块存储格式：
 * - 只保存块级结构，不保存内联 marks（加粗、颜色等）；
 * - 每个块有稳定 id；
 * - 正文以纯文本为主，图片/表格等结构化块单独建模。
 *
 * 真实业务侧（如 auth-zero 知识库）应把这样的 codec 放在自己的应用内，
 * 而不是加进编辑器内核。
 */
export type CmsBlockType =
  | 'paragraph'
  | 'heading'
  | 'quote'
  | 'code'
  | 'divider'
  | 'bulleted_list'
  | 'numbered_list'
  | 'image'
  | 'table'

export interface CmsBlock {
  id: string
  type: CmsBlockType
  text?: string
  level?: 1 | 2 | 3
  language?: string
  src?: string
  alt?: string
  rows?: string[][]
}

export interface CmsDocument {
  version: 1
  blocks: CmsBlock[]
}

let idSeed = 0

function createCmsId(): string {
  idSeed += 1
  return `cms_${Date.now().toString(36)}${idSeed.toString(36)}`
}

function blockIdOf(node: JSONContent, fallback: string): string {
  const id = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : ''
  return id || fallback
}

/** 提取节点内联纯文本；hardBreak 还原成换行 */
function textOf(node: JSONContent | null | undefined): string {
  if (!node) return ''
  let text = ''
  const walk = (current: JSONContent) => {
    if (typeof current.text === 'string') text += current.text
    if (current.type === 'hardBreak') text += '\n'
    for (const child of current.content || []) walk(child)
  }
  walk(node)
  return text
}

function inlineContent(text: string): JSONContent[] | undefined {
  if (!text) return undefined
  const content: JSONContent[] = []
  text.split('\n').forEach((line, index) => {
    if (index > 0) content.push({ type: 'hardBreak' })
    if (line) content.push({ type: 'text', text: line })
  })
  return content.length ? content : undefined
}

function paragraph(text: string): JSONContent {
  return { type: 'paragraph', content: inlineContent(text) }
}

function listItem(block: CmsBlock): JSONContent {
  return {
    type: 'listItem',
    attrs: { blockId: block.id },
    content: [paragraph(block.text || '')],
  }
}

function tableToEditor(rows: string[][]): JSONContent {
  const safeRows = rows.length ? rows : [['']]
  return {
    type: 'table',
    content: safeRows.map((row, rowIndex) => ({
      type: 'tableRow',
      content: row.map((cell) => ({
        type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
        content: [paragraph(cell)],
      })),
    })),
  }
}

function blockToEditor(block: CmsBlock): JSONContent {
  switch (block.type) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: block.level || 1, blockId: block.id },
        content: inlineContent(block.text || ''),
      }
    case 'quote':
      return {
        type: 'blockquote',
        attrs: { blockId: block.id },
        content: [paragraph(block.text || '')],
      }
    case 'code':
      return {
        type: 'codeBlock',
        attrs: { language: block.language || 'text', blockId: block.id },
        content: block.text ? [{ type: 'text', text: block.text }] : undefined,
      }
    case 'divider':
      return { type: 'horizontalRule', attrs: { blockId: block.id } }
    case 'image':
      return {
        type: 'image',
        attrs: {
          src: block.src || '',
          alt: block.alt || '',
          caption: block.text || '',
          blockId: block.id,
        },
      }
    case 'table':
      return { ...tableToEditor(block.rows || []), attrs: { blockId: block.id } }
    default:
      return {
        type: 'paragraph',
        attrs: { blockId: block.id },
        content: inlineContent(block.text || ''),
      }
  }
}

export const cmsDocumentCodec = defineDocumentCodec<CmsDocument>({
  name: 'cms-flat-blocks',
  toEditor(document) {
    const blocks = document.blocks || []
    const content: JSONContent[] = []
    let index = 0

    while (index < blocks.length) {
      const block = blocks[index]
      const listType =
        block.type === 'bulleted_list'
          ? 'bulletList'
          : block.type === 'numbered_list'
            ? 'orderedList'
            : null

      if (listType) {
        const items: JSONContent[] = []
        while (index < blocks.length && blocks[index].type === block.type) {
          items.push(listItem(blocks[index]))
          index += 1
        }
        content.push({ type: listType, content: items })
        continue
      }

      content.push(blockToEditor(block))
      index += 1
    }

    return { type: 'doc', content }
  },
  fromEditor(document) {
    const blocks: CmsBlock[] = []

    for (const node of document.content || []) {
      const id = blockIdOf(node, createCmsId())
      switch (node.type) {
        case 'heading': {
          const level = Number(node.attrs?.level || 1)
          blocks.push({
            id,
            type: 'heading',
            level: Math.min(3, Math.max(1, level)) as 1 | 2 | 3,
            text: textOf(node),
          })
          break
        }
        case 'blockquote':
          blocks.push({ id, type: 'quote', text: textOf(node) })
          break
        case 'codeBlock':
          blocks.push({
            id,
            type: 'code',
            language: String(node.attrs?.language || 'text'),
            text: textOf(node),
          })
          break
        case 'horizontalRule':
          blocks.push({ id, type: 'divider' })
          break
        case 'image':
          blocks.push({
            id,
            type: 'image',
            src: String(node.attrs?.src || ''),
            alt: String(node.attrs?.alt || ''),
            text: String(node.attrs?.caption || ''),
          })
          break
        case 'table': {
          const rows = (node.content || []).map((row) =>
            (row.content || []).map((cell) => textOf(cell)),
          )
          blocks.push({ id, type: 'table', rows })
          break
        }
        case 'bulletList':
        case 'orderedList': {
          const type = node.type === 'bulletList' ? 'bulleted_list' : 'numbered_list'
          ;(node.content || []).forEach((item, itemIndex) => {
            blocks.push({
              id: blockIdOf(item, `${id}_item${itemIndex}`),
              type,
              text: textOf(item),
            })
          })
          break
        }
        case 'taskList': {
          ;(node.content || []).forEach((item, itemIndex) => {
            const checked = Boolean(item.attrs?.checked)
            blocks.push({
              id: blockIdOf(item, `${id}_item${itemIndex}`),
              type: 'bulleted_list',
              text: `${checked ? '[x]' : '[ ]'} ${textOf(item)}`,
            })
          })
          break
        }
        default:
          blocks.push({ id, type: 'paragraph', text: textOf(node) })
      }
    }

    return { version: 1, blocks }
  },
})

export function createSampleCmsDocument(): CmsDocument {
  return {
    version: 1,
    blocks: [
      { id: 'b_demo_1', type: 'heading', level: 1, text: '接口知识库示例' },
      {
        id: 'b_demo_2',
        type: 'paragraph',
        text: '这份文档由外部块模型载入，编辑器内修改后会实时映射回右侧 JSON。',
      },
      { id: 'b_demo_3', type: 'heading', level: 2, text: '请求参数' },
      { id: 'b_demo_4', type: 'bulleted_list', text: 'userId：用户唯一标识' },
      { id: 'b_demo_5', type: 'bulleted_list', text: 'pageNo：页码，从 1 开始' },
      { id: 'b_demo_6', type: 'numbered_list', text: '校验签名' },
      { id: 'b_demo_7', type: 'numbered_list', text: '查询借据列表' },
      {
        id: 'b_demo_8',
        type: 'code',
        language: 'json',
        text: '{\n  "userId": "u_1001",\n  "pageNo": 1\n}',
      },
      { id: 'b_demo_9', type: 'quote', text: '注意：金额单位为分，展示时需要除以 100。' },
      {
        id: 'b_demo_10',
        type: 'table',
        rows: [
          ['字段', '类型', '说明'],
          ['userId', 'string', '用户标识'],
          ['pageNo', 'number', '页码'],
        ],
      },
      {
        id: 'b_demo_11',
        type: 'image',
        src: 'file_demo_cover',
        alt: '接口文档配图',
        text: '图：fileId 由宿主解析成可访问地址，JSON 中仍保留原始值。',
      },
      { id: 'b_demo_12', type: 'divider' },
    ],
  }
}

/** 大数据冒烟 fixture：覆盖长文档滚动、表格、列表、代码、图片等真实排版 */
export function createLargeCmsDocument(): CmsDocument {
  const blocks: CmsBlock[] = []
  let seq = 0
  const push = (block: Omit<CmsBlock, 'id'>) => {
    seq += 1
    blocks.push({ id: `b_large_${seq}`, ...block } as CmsBlock)
  }

  push({ type: 'heading', level: 1, text: '大数据可用性冒烟文档' })
  push({
    type: 'paragraph',
    text: '这份文档用于验证长文档滚动、表格单元格 handle、列表重排、只读切换和外部文档编解码在真实数据量下的稳定性。',
  })

  for (let section = 1; section <= 24; section += 1) {
    push({ type: 'heading', level: 2, text: `第 ${section} 节 · 业务场景 ${section}` })
    push({
      type: 'paragraph',
      text: `这是第 ${section} 节的说明段落。为了模拟真实知识库内容，这一段会写得比较长，包含接口约束、异常处理、权限边界和验收口径，用来触发多行换行与滚动。`,
    })
    push({ type: 'bulleted_list', text: `场景 ${section} 参数 A：需要校验用户、租户与数据权限。` })
    push({
      type: 'bulleted_list',
      text: `场景 ${section} 参数 B：分页、排序和字段裁剪要保持一致。`,
    })
    push({ type: 'bulleted_list', text: `场景 ${section} 参数 C：失败时返回可读的业务错误码。` })
    push({ type: 'numbered_list', text: `先查询场景 ${section} 的配置。` })
    push({ type: 'numbered_list', text: `再执行场景 ${section} 的校验。` })

    if (section % 3 === 0) {
      push({
        type: 'code',
        language: 'json',
        text: `{\n  "scene": ${section},\n  "userId": "u_1001",\n  "enabled": true\n}`,
      })
    }

    if (section % 4 === 0) {
      push({
        type: 'table',
        rows: [
          ['字段', '类型', '必填', '说明', '示例'],
          ...Array.from({ length: 10 }, (_, rowIndex) => [
            `field_${section}_${rowIndex + 1}`,
            rowIndex % 2 === 0 ? 'string' : 'number',
            rowIndex % 3 === 0 ? '是' : '否',
            `场景 ${section} 的字段说明，会换行显示以模拟真实单元格高度。`,
            `value_${section}_${rowIndex + 1}`,
          ]),
        ],
      })
    }

    if (section % 6 === 0) {
      push({
        type: 'quote',
        text: `注意：场景 ${section} 涉及资金字段时，单位统一为分。`,
      })
    }

    if (section % 8 === 0) {
      push({ type: 'divider' })
    }
  }

  // tail list for long-distance reorder/deletion
  for (let index = 1; index <= 30; index += 1) {
    push({ type: 'bulleted_list', text: `尾部列表项 ${index}` })
  }

  return { version: 1, blocks }
}
