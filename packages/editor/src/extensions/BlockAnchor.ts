import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'
import type { Node as ProseMirrorNode } from 'prosemirror-model'

const BLOCK_NODE_TYPES = [
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'table',
  'codeBlock',
  'callout',
  'image',
  'horizontalRule',
  'tableRow',
  'tableCell',
  'tableHeader',
  'columns',
  'column',
  'tocBlock',
]

/** 顶层块类型：以下节点在文档根部需要稳定 blockId */
const TOP_LEVEL_BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'table',
  'codeBlock',
  'callout',
  'image',
  'horizontalRule',
])

/** 嵌套可寻址块：列表项在知识库/CMS 中通常也是独立块，需要稳定 id */
const NESTED_BLOCK_TYPES = new Set(['listItem', 'taskItem'])

const ID_PLUGIN_KEY = new PluginKey('blockAnchorEnsureIds')

/** y-prosemirror 的远端事务会带 `y-sync$` / `y-sync$1` 元数据（多编辑器时后缀递增） */
function isRemoteSyncTransaction(transaction: {
  getMeta: (key: string) => unknown
  meta?: Record<string, unknown>
}): boolean {
  if (transaction.getMeta('y-sync$') !== undefined) return true
  const meta = transaction.meta
  if (!meta) return false
  return Object.keys(meta).some((key) => key.startsWith('y-sync$'))
}

export interface BlockAnchorOptions {
  /**
   * 顶层块 blockId 生成器。
   * - `null`：不自动补齐（默认，保持既有行为）；
   * - 函数：文档变化时给缺失/重复的顶层块补 id。
   */
  generateId: (() => string) | null
}

/**
 * 默认块 id：`b_` + ULID 风格 26 位字符（48-bit 时间 + 80-bit 随机）。
 *
 * - 128-bit 级随机，避免同一毫秒多客户端并发生成碰撞；
 * - 字典序按时间递增，便于日志与存储局部性；
 * - 总长 28，满足知识库 `block.id` 64 字符上限；
 * - 仍只是“客户端生成 id”，服务端必须按块 id 唯一性校验。
 */
const BLOCK_ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

function randomBlockIdChars(length: number): string {
  const bytes = new Uint8Array(length)
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes)
  } else {
    // 极端降级：无 Web Crypto 的环境仍保持可运行（不保证强随机）
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  let chars = ''
  for (let i = 0; i < length; i += 1) {
    chars += BLOCK_ID_ALPHABET[bytes[i] & 31]
  }
  return chars
}

/** 48-bit 时间戳编码为 10 位 Crockford Base32，保证字典序≈时间序 */
function encodeTimePart(timestamp: number): string {
  let time = Math.max(0, Math.floor(timestamp))
  let encoded = ''
  for (let i = 0; i < 10; i += 1) {
    encoded = BLOCK_ID_ALPHABET[time % 32] + encoded
    time = Math.floor(time / 32)
  }
  return encoded
}

export function generateBlockId(): string {
  return `b_${encodeTimePart(Date.now())}${randomBlockIdChars(16)}`
}

interface BlockIdFix {
  pos: number
  attrs: Record<string, unknown>
}

function collectBlockIdFixes(doc: ProseMirrorNode, generateId: () => string): BlockIdFix[] {
  const seen = new Set<string>()
  const fixes: BlockIdFix[] = []

  const register = (node: ProseMirrorNode, pos: number) => {
    const current = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : ''
    let next = current
    if (!next || seen.has(next)) {
      next = generateId()
      let guard = 0
      while (!next || seen.has(next)) {
        next = generateId()
        guard += 1
        if (guard > 100) break
      }
      fixes.push({ pos, attrs: { ...node.attrs, blockId: next } })
    }
    seen.add(next)
  }

  // 1) 顶层块（paragraph/heading/list/table/image…）
  doc.forEach((node, offset) => {
    if (!TOP_LEVEL_BLOCK_TYPES.has(node.type.name)) return
    register(node, offset)
  })

  // 2) 列表项（列表在知识库中会被摊平成逐项块，id 必须稳定且独立于下标）
  doc.descendants((node, pos) => {
    if (!NESTED_BLOCK_TYPES.has(node.type.name)) return
    register(node, pos)
  })

  return fixes
}

/**
 * 给可寻址块提供稳定标识，供锚点、评论、外部文档适配器使用。
 *
 * 覆盖范围：文档顶层块 + 列表项（`listItem`/`taskItem`）。
 * 开启 `generateId` 后会通过 `appendTransaction` 自动执行：
 * - 新建块缺少 `blockId` 时补齐；
 * - 拆分/粘贴导致 `blockId` 重复时，为后出现的块重新分配。
 */
export const BlockAnchor = Extension.create<BlockAnchorOptions>({
  name: 'blockAnchor',

  addOptions() {
    return {
      generateId: null,
    }
  },

  addGlobalAttributes() {
    return [
      {
        types: BLOCK_NODE_TYPES,
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) =>
              element.getAttribute('data-block-id') || element.getAttribute('id') || null,
            renderHTML: (attributes) => {
              const blockId = typeof attributes.blockId === 'string' ? attributes.blockId : ''
              if (!blockId) return {}
              return {
                id: blockId,
                'data-block-id': blockId,
              }
            },
          },
        },
      },
    ]
  },

  addCommands() {
    return {
      ensureBlockIds:
        () =>
        ({ state, dispatch }) => {
          if (!this.options.generateId) return false
          const fixes = collectBlockIdFixes(state.doc, this.options.generateId)
          if (!fixes.length) return false
          if (!dispatch) return true
          const tr = state.tr
          fixes.forEach((fix) => {
            tr.setNodeMarkup(fix.pos, undefined, fix.attrs)
          })
          dispatch(tr)
          return true
        },
      remapBlockIds:
        (mapping) =>
        ({ state, dispatch }) => {
          if (!mapping) return false
          const tr = state.tr
          let changed = false
          state.doc.descendants((node, pos) => {
            const current = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : ''
            if (!current) return
            const next = mapping[current]
            if (!next || next === current) return
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: next })
            changed = true
          })
          if (!changed) return false
          if (dispatch) dispatch(tr)
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    const generateId = this.options.generateId
    if (!generateId) return []

    return [
      new Plugin({
        key: ID_PLUGIN_KEY,
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null

          // 协同场景：远端事务（y-prosemirror y-sync$）已经在来源端分配过 id，
          // 接收端不能再生成新 id，否则不同客户端会对同一块给出不同结果，破坏收敛。
          const isRemoteTransaction = transactions.some((transaction) =>
            isRemoteSyncTransaction(
              transaction as unknown as {
                getMeta: (key: string) => unknown
                meta?: Record<string, unknown>
              },
            ),
          )
          if (isRemoteTransaction) return null

          const fixes = collectBlockIdFixes(newState.doc, generateId)
          if (!fixes.length) return null
          const tr = newState.tr
          fixes.forEach((fix) => {
            tr.setNodeMarkup(fix.pos, undefined, fix.attrs)
          })
          return tr
        },
      }),
    ]
  },
})

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockAnchor: {
      /** 为缺失/重复的可寻址块 blockId 补齐 */
      ensureBlockIds: () => ReturnType
      /** 按映射重写文档内所有 blockId（用于服务端分配 id 后的对齐） */
      remapBlockIds: (mapping: Record<string, string>) => ReturnType
    }
  }
}
