import type { JSONContent } from '@tiptap/core'

export type { Content, Editor, JSONContent } from '@tiptap/core'

/**
 * 外部文档模型与编辑器文档模型之间的双向编解码契约。
 *
 * 设计约束：
 * - 编辑器只认 Tiptap 的 `JSONContent`，业务方（知识库/CMS/工单…）的块模型不进入内核；
 * - 编解码必须是纯函数，不依赖编辑器实例，便于单测、服务端预渲染与离线迁移；
 * - 有损映射由调用方显式承担，内核不做 schema 特判。
 */
export interface DocumentCodec<TDocument> {
  /** 便于日志与调试的编解码名称 */
  name?: string
  /** 外部文档 -> 编辑器内容（Tiptap JSON 或 HTML） */
  toEditor(document: TDocument): JSONContent | string
  /** 编辑器内容 -> 外部文档 */
  fromEditor(document: JSONContent): TDocument
}

/**
 * 仅做类型收窄的工厂函数。
 *
 * 直接写对象字面量也可以；使用 `defineDocumentCodec` 可以在不显式标注泛型时
 * 获得 `TDocument` 的上下文推断。
 */
export function defineDocumentCodec<TDocument>(
  codec: DocumentCodec<TDocument>,
): DocumentCodec<TDocument> {
  return codec
}

/** 判断一个值是否是合法的 Tiptap 文档节点（最小校验，供编解码兜底使用） */
export function isEditorDocument(value: unknown): value is JSONContent {
  if (!value || typeof value !== 'object') return false
  const node = value as JSONContent
  return typeof node.type === 'string'
}
