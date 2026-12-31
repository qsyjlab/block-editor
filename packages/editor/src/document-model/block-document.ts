/**
 * BlockDocument v2 —— 块编辑器 / 知识库 / DOCX / 剪贴板共用的唯一内容契约。
 *
 * 约定：
 * 1. 文档是块树；表格单元格、列表项、引用、Callout、分栏内都是块。
 * 2. 行内样式只存在于 InlineMark；不存在 block 级 bold/italic/underline。
 * 3. 样式使用规范化 token/数值，不保存 Word 样式 ID、不保存任意 CSS 字符串。
 * 4. 页面尺寸、页边距、页眉页脚等排版信息只放在 exportProfile，不属于内容模型。
 * 5. 长度单位统一为 CSS px；行高为无单位倍数；颜色为 #RRGGBB。
 */

export const BLOCK_DOCUMENT_VERSION = 2 as const

export type BlockDocumentVersion = typeof BLOCK_DOCUMENT_VERSION
export type TextAlign = 'left' | 'center' | 'right' | 'justify'
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6
export type ImageAlign = 'left' | 'center' | 'right' | 'full'
export type CalloutType = 'info' | 'success' | 'warning' | 'danger'
export type VerticalAlign = 'top' | 'middle' | 'bottom'
export type ListStyle =
  | 'decimal'
  | 'lower-alpha'
  | 'upper-alpha'
  | 'lower-roman'
  | 'upper-roman'

/** 块级排版属性：适用于段落、标题、列表、引用、Callout 等 */
export interface BlockLayoutAttrs {
  textAlign?: TextAlign
  /** 缩进，单位 px */
  indent?: {
    left?: number
    firstLine?: number
  }
  /** 行高倍数，例如 1.5 */
  lineHeight?: number
  /** 段前/段后，单位 px */
  spaceBefore?: number
  spaceAfter?: number
}

export interface BlockBase<TType extends string> {
  id: string
  type: TType
}

/* -------------------------------------------------------------------------- */
/* 行内内容                                                                   */
/* -------------------------------------------------------------------------- */

export type SimpleInlineMarkType =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'subscript'
  | 'superscript'

export interface TextStyleAttrs {
  color?: string
  backgroundColor?: string
  fontFamily?: string
  /** px */
  fontSize?: number
}

export type InlineMark =
  | { type: SimpleInlineMarkType }
  | { type: 'textStyle'; attrs: TextStyleAttrs }
  | { type: 'highlight'; attrs: { color: string } }
  | { type: 'link'; attrs: { href: string; target?: string; title?: string } }

export interface InlineTextRun {
  type: 'text'
  text: string
  marks?: InlineMark[]
}

export interface InlineHardBreak {
  type: 'hardBreak'
}

export type InlineNode = InlineTextRun | InlineHardBreak

/* -------------------------------------------------------------------------- */
/* 列表                                                                       */
/* -------------------------------------------------------------------------- */

export interface ListAttrs extends BlockLayoutAttrs {
  /** orderedList 起始编号，默认 1 */
  start?: number
  /** orderedList 编号样式，默认 decimal */
  style?: ListStyle
}

export interface ListItemNode extends BlockBase<'listItem'> {
  content: BlockNode[]
}

export interface TaskItemNode extends BlockBase<'taskItem'> {
  attrs: { checked: boolean }
  content: BlockNode[]
}

export interface BulletListNode extends BlockBase<'bulletList'> {
  attrs?: ListAttrs
  content: ListItemNode[]
}

export interface OrderedListNode extends BlockBase<'orderedList'> {
  attrs?: ListAttrs
  content: ListItemNode[]
}

export interface TaskListNode extends BlockBase<'taskList'> {
  attrs?: ListAttrs
  content: TaskItemNode[]
}

/* -------------------------------------------------------------------------- */
/* 文本块                                                                     */
/* -------------------------------------------------------------------------- */

export interface ParagraphNode extends BlockBase<'paragraph'> {
  attrs?: BlockLayoutAttrs
  content?: InlineNode[]
}

export interface HeadingNode extends BlockBase<'heading'> {
  attrs: BlockLayoutAttrs & { level: HeadingLevel }
  content?: InlineNode[]
}

export interface BlockquoteNode extends BlockBase<'blockquote'> {
  attrs?: BlockLayoutAttrs
  content: BlockNode[]
}

export interface CodeBlockNode extends BlockBase<'codeBlock'> {
  attrs?: { language?: string }
  /** 代码原文；保留换行 */
  text: string
}

export interface CalloutNode extends BlockBase<'callout'> {
  attrs: BlockLayoutAttrs & { calloutType: CalloutType }
  content: BlockNode[]
}

export interface HorizontalRuleNode extends BlockBase<'horizontalRule'> {
  attrs?: Record<string, never>
}

/* -------------------------------------------------------------------------- */
/* 表格                                                                       */
/* -------------------------------------------------------------------------- */

export interface TableCellAttrs {
  colspan?: number
  rowspan?: number
  /** px */
  width?: number
  /** #RRGGBB */
  backgroundColor?: string
  verticalAlign?: VerticalAlign
  textAlign?: TextAlign
}

export interface TableCellNode extends BlockBase<'tableCell'> {
  attrs?: TableCellAttrs
  content: BlockNode[]
}

export interface TableHeaderNode extends BlockBase<'tableHeader'> {
  attrs?: TableCellAttrs
  content: BlockNode[]
}

export interface TableRowNode extends BlockBase<'tableRow'> {
  attrs?: { height?: number }
  content: Array<TableCellNode | TableHeaderNode>
}

export interface TableNode extends BlockBase<'table'> {
  attrs?: {
    /** 每列宽度，单位 px；长度应等于表格网格列数 */
    columnWidths?: number[]
    /** 前 N 行作为表头（语义 + 导出用），默认 0 */
    headerRows?: number
    indent?: BlockLayoutAttrs['indent']
  }
  content: TableRowNode[]
}

/* -------------------------------------------------------------------------- */
/* 图片                                                                       */
/* -------------------------------------------------------------------------- */

export interface ImageSource {
  /** 知识库文件 ID；与 url 至少提供一个 */
  fileId?: string
  url?: string
}

export interface ImageNode extends BlockBase<'image'> {
  attrs: {
    source: ImageSource
    alt?: string
    caption?: string
    /** 展示宽度，单位 px；省略表示按原始比例自适应 */
    width?: number
    /** 展示高度，单位 px */
    height?: number
    align?: ImageAlign
  }
}

/* -------------------------------------------------------------------------- */
/* 布局辅助块                                                                 */
/* -------------------------------------------------------------------------- */

export interface ColumnNode extends BlockBase<'column'> {
  attrs?: {
    /** 栏宽百分比（0-100）；省略表示均分 */
    width?: number
  }
  content: BlockNode[]
}

export interface ColumnsNode extends BlockBase<'columns'> {
  attrs: {
    columnCount: number
  }
  content: ColumnNode[]
}

/** 目录块是动态视图；导出时按标题降级为纯文本列表 */
export interface TocBlockNode extends BlockBase<'tocBlock'> {
  attrs?: { maxLevel?: HeadingLevel }
}

/* -------------------------------------------------------------------------- */
/* 块联合                                                                     */
/* -------------------------------------------------------------------------- */

export type BlockNode =
  | ParagraphNode
  | HeadingNode
  | BulletListNode
  | OrderedListNode
  | TaskListNode
  | BlockquoteNode
  | CodeBlockNode
  | CalloutNode
  | TableNode
  | ImageNode
  | HorizontalRuleNode
  | ColumnsNode
  | TocBlockNode

export type BlockType = BlockNode['type']

/* -------------------------------------------------------------------------- */
/* 文档级配置（不进入内容语义）                                               */
/* -------------------------------------------------------------------------- */

export interface DocumentDefaults {
  fontFamily?: string
  /** px */
  fontSize?: number
  /** 倍数 */
  lineHeight?: number
  textColor?: string
  backgroundColor?: string
}

export interface ExportProfile {
  page?: {
    /** a4 / letter / custom；custom 时必须给 width/height */
    size?: 'a4' | 'letter' | 'custom'
    /** px */
    width?: number
    /** px */
    height?: number
    orientation?: 'portrait' | 'landscape'
    /** px */
    margin?: {
      top?: number
      right?: number
      bottom?: number
      left?: number
    }
  }
  /** 页眉纯文本/内联内容；P0 仅支持纯文本 */
  header?: string
  /** 页脚纯文本；P0 仅支持纯文本 */
  footer?: string
  /** 是否在页脚显示页码；默认 false */
  pageNumber?: boolean
}

export interface DocumentMetadata {
  title?: string
  createdAt?: string
  updatedAt?: string
  /** 导入来源信息，仅用于审计，不参与排版 */
  source?: {
    format: 'docx' | 'markdown' | 'html' | 'feishu' | 'editor'
    fileName?: string
  }
}

export interface BlockDocument {
  version: BlockDocumentVersion
  blocks: BlockNode[]
  defaults?: DocumentDefaults
  exportProfile?: ExportProfile
  metadata?: DocumentMetadata
}

/** 仅包含块内容的存储/传输形态（页面配置可单独存） */
export type BlockDocumentContent = Pick<BlockDocument, 'version' | 'blocks'>
