import type { Content, Editor, Extensions, JSONContent } from '@tiptap/core'
import { EditorCore } from '../core/EditorCore'
import type { BlockActionEvent, CollaborationOptions } from '../core/EditorCore'
import { EditorUIRenderer } from '../ui/EditorUIRenderer'
import type { EditorUIRendererOptions } from '../ui/EditorUIRenderer'
import type { EditorI18n } from '../i18n'
import type { EditorUIConfig } from '../ui/config/operation-bars'
import type { DocumentCodec } from './document-codec'
import type { BlockDocument } from '../document-model/block-document'
import { renderDocumentPreview as renderSchemaPreview } from './document-preview'

/** 编辑器文档变化的统一载荷；`document` 仅在配置了 codec 时存在 */
export interface BlockEditorChangeEvent<TDocument = unknown> {
  editor: Editor
  json: JSONContent
  document?: TDocument
}

/** 方向键/命令式聚焦位置 */
export type BlockEditorFocusPosition = 'start' | 'end' | number | boolean

export interface CreateBlockEditorOptions<TDocument = unknown> {
  /** 挂载容器；UI 模式下列表/工具栏会渲染在这里 */
  container: HTMLElement
  /** 初始 Tiptap 内容；与 `document` 二选一 */
  content?: Content
  /** 初始外部文档；必须同时提供 `codec` */
  document?: TDocument
  /** 外部文档编解码器；不传则按 Tiptap 原生内容工作 */
  codec?: DocumentCodec<TDocument>
  /** 是否可编辑，默认 true；只读时同时隐藏工具栏与块操作手柄 */
  editable?: boolean
  /** 是否给顶层块自动补齐稳定 blockId；默认 true */
  blockIds?: boolean | (() => string)
  /** 图片 src 展示解析器（例如把 fileId 解析成预签名 URL），不写回文档 */
  resolveImageSrc?: (src: string) => string
  i18n?: string | Partial<EditorI18n>
  uiConfig?: EditorUIConfig
  imageCaptionEnabled?: boolean
  /** 内置本地历史：false 关闭，或传 storageKey 按文档隔离 */
  versionHistory?: false | { enabled?: boolean; storageKey?: string }
  collaboration?: CollaborationOptions
  /** 宿主自定义 Tiptap 扩展（如附件节点）；内核不感知业务字段 */
  extensions?: Extensions
  /** 表级菜单宿主动作：同步块/分享/保存模板 */
  onBlockAction?: (event: BlockActionEvent) => void
  /**
   * UI 配置：
   * - `false`：只挂载编辑区（Headless 模式），不渲染工具栏/大纲/评论；
   * - 对象：透传给 `EditorUIRenderer`。
   */
  ui?: false | EditorUIRendererOptions
  onChange?: (event: BlockEditorChangeEvent<TDocument>) => void
  onSelectionChange?: (editor: Editor) => void
  onReady?: (instance: BlockEditorInstance<TDocument>) => void
  onError?: (error: unknown, phase: 'encode' | 'decode' | 'update') => void
}

export interface BlockEditorInstance<TDocument = unknown> {
  readonly core: EditorCore
  readonly renderer: EditorUIRenderer | null
  readonly editor: Editor
  readonly editable: boolean
  getJSON(): JSONContent
  getHTML(): string
  /** 当前内容的 BlockDocument v2 契约形态（知识库/导出适配器用） */
  getBlockDocument(): BlockDocument
  /** 用 BlockDocument v2 替换内容（不涉及业务 codec） */
  setBlockDocument(document: BlockDocument, options?: { emitUpdate?: boolean }): void
  /** 外部文档；未配置 codec 时返回 undefined */
  getDocument(): TDocument | undefined
  setContent(content: Content, options?: { emitUpdate?: boolean }): void
  /** 写入外部文档；未配置 codec 时抛错 */
  setDocument(document: TDocument, options?: { emitUpdate?: boolean }): void
  setEditable(editable: boolean): void
  /** 为缺失/重复的顶层 blockId 补齐；编辑过程中会自动执行 */
  ensureBlockIds(): void
  /** 重新按 resolveImageSrc 解析图片展示地址（异步资源地址就绪后调用） */
  refreshImageSources(): void
  /**
   * 用编辑器 schema 把外部文档只读渲染到目标容器（历史版本回显等）。
   * 不修改 live editor，不触发 onChange。
   */
  renderDocumentPreview(target: HTMLElement, document: TDocument): void
  /**
   * 按映射重写块 id（服务端分配 id 后对齐用）。
   * 不触发 `onChange`，避免一次保存后的 id 对齐再次产生脏标记。
   */
  remapBlockIds(mapping: Record<string, string>): void
  focus(position?: BlockEditorFocusPosition): void
  on(event: 'change', listener: (event: BlockEditorChangeEvent<TDocument>) => void): () => void
  on(event: 'selectionChange', listener: (editor: Editor) => void): () => void
  on(event: 'editableChange', listener: (editable: boolean) => void): () => void
  destroy(): void
}

function ensureCodec<TDocument>(
  codec: DocumentCodec<TDocument> | undefined,
  action: string,
): DocumentCodec<TDocument> {
  if (!codec) {
    throw new Error(`[BlockEditor] ${action} requires a DocumentCodec.`)
  }
  return codec
}

/**
 * 面向业务接入的一步式挂载入口。
 *
 * 相比手动组合 `EditorCore + EditorUIRenderer`，它额外负责：
 * - 外部文档编解码；
 * - 只读态与编辑态切换；
 * - 生命周期统一销毁；
 * - 初始内容不触发 `onChange`，程序化写入可控触发。
 */
export function createBlockEditor<TDocument = unknown>(
  options: CreateBlockEditorOptions<TDocument>,
): BlockEditorInstance<TDocument> {
  const { container, codec } = options
  if (options.document !== undefined) {
    ensureCodec(codec, 'Rendering an external document')
  }

  const initialContent =
    options.document !== undefined
      ? ensureCodec(codec, 'Rendering an external document').toEditor(options.document)
      : options.content

  const editable = options.editable ?? true
  const ui = options.ui === undefined ? {} : options.ui
  const editorElement = ui === false ? container : document.createElement('div')

  const core = new EditorCore({
    element: editorElement,
    content: initialContent,
    editable,
    blockIds: options.blockIds ?? true,
    resolveImageSrc: options.resolveImageSrc,
    i18n: options.i18n,
    uiConfig: options.uiConfig,
    imageCaptionEnabled: options.imageCaptionEnabled,
    versionHistory: options.versionHistory,
    collaboration: options.collaboration,
    extensions: options.extensions,
    onBlockAction: options.onBlockAction,
  })

  const renderer =
    ui === false
      ? null
      : new EditorUIRenderer(core, container, {
          ...ui,
          readonly: ui.readonly ?? !editable,
        })

  container.classList.add('be-editor-root')
  editorElement.classList.add('be-editor-content')

  const changeListeners = new Set<(event: BlockEditorChangeEvent<TDocument>) => void>()
  const selectionListeners = new Set<(editor: Editor) => void>()
  const editableListeners = new Set<(editable: boolean) => void>()

  let destroyed = false
  let suppressChange = false

  const reportError = (error: unknown, phase: 'encode' | 'decode' | 'update') => {
    if (options.onError) {
      options.onError(error, phase)
      return
    }
    console.error(`[BlockEditor] ${phase} failed`, error)
  }

  const emitChange = () => {
    if (suppressChange || destroyed) return
    const json = core.editor.getJSON()
    let document: TDocument | undefined
    if (codec) {
      try {
        document = codec.fromEditor(json)
      } catch (error) {
        reportError(error, 'decode')
      }
    }
    const event: BlockEditorChangeEvent<TDocument> = {
      editor: core.editor,
      json,
      document,
    }
    options.onChange?.(event)
    changeListeners.forEach((listener) => listener(event))
  }

  const handleUpdate = () => emitChange()
  const handleSelectionUpdate = (editor: Editor) => {
    if (destroyed) return
    options.onSelectionChange?.(editor)
    selectionListeners.forEach((listener) => listener(editor))
  }
  const handleEditableChange = (next: boolean) => {
    if (destroyed) return
    editableListeners.forEach((listener) => listener(next))
  }

  core.events.on('update', handleUpdate)
  core.events.on('selectionUpdate', handleSelectionUpdate)
  core.events.on('editableChange', handleEditableChange)

  const runSuppressed = (task: () => void) => {
    suppressChange = true
    try {
      task()
    } finally {
      suppressChange = false
    }
  }

  const instance: BlockEditorInstance<TDocument> = {
    core,
    renderer,
    editor: core.editor,
    get editable() {
      return core.editor.isEditable
    },
    getJSON: () => core.editor.getJSON(),
    getHTML: () => core.editor.getHTML(),
    getBlockDocument: () => core.getBlockDocument(),
    setBlockDocument: (document, setOptions = {}) => {
      runSuppressed(() => {
        core.setBlockDocument(document)
      })
      if (setOptions.emitUpdate) emitChange()
    },
    getDocument: () => {
      if (!codec) return undefined
      instance.ensureBlockIds()
      return codec.fromEditor(core.editor.getJSON())
    },
    setContent: (content, setOptions = {}) => {
      runSuppressed(() => {
        core.editor.commands.setContent(content, false)
      })
      if (setOptions.emitUpdate) emitChange()
    },
    setDocument: (document, setOptions = {}) => {
      const targetCodec = ensureCodec(codec, 'Writing an external document')
      let content: JSONContent | string
      try {
        content = targetCodec.toEditor(document)
      } catch (error) {
        reportError(error, 'encode')
        throw error
      }
      instance.setContent(content, setOptions)
    },
    setEditable: (next) => {
      core.setEditable(next)
      renderer?.setReadonly(!next)
    },
    ensureBlockIds: () => {
      const ensure = (core.editor.commands as Record<string, unknown>).ensureBlockIds
      if (typeof ensure !== 'function') return
      runSuppressed(() => {
        ;(ensure as () => boolean)()
      })
    },
    refreshImageSources: () => {
      const refresh = (core.editor.commands as Record<string, unknown>).refreshImageSources
      if (typeof refresh !== 'function') return
      ;(refresh as () => boolean)()
    },
    renderDocumentPreview: (target, document) => {
      const targetCodec = ensureCodec(codec, 'Rendering a document preview')
      let content: JSONContent | string
      try {
        content = targetCodec.toEditor(document)
      } catch (error) {
        reportError(error, 'encode')
        throw error
      }
      renderSchemaPreview(target, content, core.editor.schema, {
        resolveImageSrc: options.resolveImageSrc,
      })
    },
    remapBlockIds: (mapping) => {
      const remap = (core.editor.commands as Record<string, unknown>).remapBlockIds
      if (typeof remap !== 'function') return
      runSuppressed(() => {
        ;(remap as (value: Record<string, string>) => boolean)(mapping)
      })
    },
    focus: (position = 'end') => {
      core.editor.commands.focus(position)
    },
    on: (event: string, listener: (...args: any[]) => void) => {
      if (event === 'change') {
        const typed = listener as (value: BlockEditorChangeEvent<TDocument>) => void
        changeListeners.add(typed)
        return () => changeListeners.delete(typed)
      }
      if (event === 'selectionChange') {
        const typed = listener as (value: Editor) => void
        selectionListeners.add(typed)
        return () => selectionListeners.delete(typed)
      }
      if (event === 'editableChange') {
        const typed = listener as (value: boolean) => void
        editableListeners.add(typed)
        return () => editableListeners.delete(typed)
      }
      return () => undefined
    },
    destroy: () => {
      if (destroyed) return
      destroyed = true
      core.events.off('update', handleUpdate)
      core.events.off('selectionUpdate', handleSelectionUpdate)
      core.events.off('editableChange', handleEditableChange)
      changeListeners.clear()
      selectionListeners.clear()
      editableListeners.clear()
      renderer?.destroy()
      core.destroy()
    },
  }

  options.onReady?.(instance)
  return instance
}

/** 工厂函数类型别名，便于业务侧封装自己的挂载 Hooks */
export type BlockEditorFactory = typeof createBlockEditor

/** 兼容命名：部分宿主习惯用 createEditor 命名挂载函数 */
export const createEditor = createBlockEditor
