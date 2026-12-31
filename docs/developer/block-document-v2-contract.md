# BlockDocument v2 内容契约

最后更新：2026-12-17
状态：P0 契约草案（已产出类型 / JSON Schema / 样例；尚未接入运行时）

## 1. 目标与不变量

`BlockDocument v2` 是编辑器、知识库、DOCX 导入导出、复制链路共用的**唯一内容模型**。

不变量：

1. 文档是一棵**块树**，不是扁平块数组；表格单元格、列表项、引用、Callout、分栏里都可以继续放块。
2. 行内样式只存在于 `InlineMark`；不存在 block 级 `bold/italic/underline`。
3. 样式使用规范化 token/数值，不保存 Word 样式 ID、不保存任意 CSS 字符串。
4. 页面大小、页边距、页眉页脚、页码只存在于 `exportProfile`，不属于内容语义。
5. 内容与导出版本独立：`version` 管内容结构，`exportProfile` 不参与内容比较。
6. 本契约不保留 v1 `KnowledgeBlock` 兼容；尚未发布，直接替换。

## 2. P0 交付物

| 交付物                 | 路径                                                                 |
| ---------------------- | -------------------------------------------------------------------- |
| TypeScript 类型        | `packages/editor/src/document-model/block-document.ts`               |
| JSON Schema（2020-12） | `packages/editor/document-model/block-document.schema.json`          |
| 契约样例               | `packages/editor/document-model/examples/sample-block-document.json` |
| 计划与背景             | `docs/developer/docx-import-export-plan.md` §13                      |

包导出：

```ts
import type { BlockDocument, BlockNode, InlineMark } from '@block-editor/editor'
import { BLOCK_DOCUMENT_VERSION } from '@block-editor/editor'
```

JSON Schema：

```ts
import schema from '@block-editor/editor/document-model/schema.json'
```

## 3. 单位与取值约定

| 项                                           | 约定                                                              |
| -------------------------------------------- | ----------------------------------------------------------------- |
| 长度（缩进、段距、图片宽高、列宽、表格列宽） | CSS px                                                            |
| 字号                                         | px                                                                |
| 行高                                         | 无单位倍数（如 `1.5`）                                            |
| 颜色                                         | `#RRGGBB` / `#RGB` / `#RRGGBBAA`                                  |
| 百分比（分栏宽度）                           | 0–100                                                             |
| 对齐                                         | `left / center / right / justify`                                 |
| 列表编号样式                                 | `decimal / lower-alpha / upper-alpha / lower-roman / upper-roman` |
| 日期                                         | ISO 8601 字符串                                                   |

DOCX 导出时统一换算：

```text
px → pt：pt = px * 72 / 96
pt → twip：twip = pt * 20
Word 字号 half-point：halfPoint = round(pt * 2)
```

## 4. 块类型（P0）

| type             | attrs                                             | content        | 说明                |
| ---------------- | ------------------------------------------------- | -------------- | ------------------- |
| `paragraph`      | `BlockLayoutAttrs`                                | `InlineNode[]` | 正文段落            |
| `heading`        | `BlockLayoutAttrs & { level: 1-6 }`               | `InlineNode[]` | 标题                |
| `bulletList`     | `ListAttrs`                                       | `listItem[]`   | 无序列表            |
| `orderedList`    | `ListAttrs`（`start/style`）                      | `listItem[]`   | 有序列表            |
| `taskList`       | `ListAttrs`                                       | `taskItem[]`   | 任务列表            |
| `blockquote`     | `BlockLayoutAttrs`                                | `BlockNode[]`  | 引用                |
| `codeBlock`      | `{ language? }`                                   | `text: string` | 代码原文            |
| `callout`        | `BlockLayoutAttrs & { calloutType }`              | `BlockNode[]`  | 信息/成功/警告/危险 |
| `table`          | `columnWidths / headerRows / indent`              | `tableRow[]`   | 表格                |
| `image`          | `source / width / height / align / caption / alt` | 无             | 图片                |
| `horizontalRule` | 无                                                | 无             | 分割线              |
| `columns`        | `{ columnCount }`                                 | `column[]`     | 分栏                |
| `tocBlock`       | `{ maxLevel? }`                                   | 无             | 目录动态块          |

辅助节点：

- `listItem`：`content: BlockNode[]`；
- `taskItem`：`attrs.checked` + `content: BlockNode[]`；
- `column`：`attrs.width` + `content: BlockNode[]`；
- `tableRow`：`attrs.height?` + `tableCell | tableHeader[]`；
- `tableCell / tableHeader`：`colspan / rowspan / width / backgroundColor / verticalAlign / textAlign` + `content: BlockNode[]`。

### 4.1 BlockLayoutAttrs

```ts
interface BlockLayoutAttrs {
  textAlign?: 'left' | 'center' | 'right' | 'justify'
  indent?: { left?: number; firstLine?: number } // px
  lineHeight?: number // 倍数
  spaceBefore?: number // px
  spaceAfter?: number // px
}
```

### 4.2 列表

```text
bulletList → listItem → BlockNode[]
orderedList → listItem → BlockNode[]
taskList → taskItem → BlockNode[]
```

- 嵌套列表是 `listItem.content` 里的另一个列表块；
- `orderedList.attrs.start`、`style` 保存编号起点与样式；
- 不允许把列表拆成多个平级块表达层级。

### 4.3 表格

```text
table
  tableRow[]
    tableCell | tableHeader
      BlockNode[]
```

- 单元格内容必须是块数组，不能退化为字符串；
- `table.attrs.columnWidths` 是网格列宽（px）；
- `headerRows` 声明前 N 行为表头；
- `colspan / rowspan` 在 cell 上表达；
- 单元格背景色、垂直对齐属于 cell attrs，不写 CSS。

### 4.4 图片

```ts
interface ImageNode {
  type: 'image'
  attrs: {
    source: { fileId?: string; url?: string } // 至少一个
    alt?: string
    caption?: string
    width?: number // px
    height?: number // px
    align?: 'left' | 'center' | 'right' | 'full'
  }
}
```

- 知识库用 `fileId`，预览地址放 `url`，不再把预签名地址写回内容；
- 尺寸/对齐是样式属性，不再是固定 400×300 或 DOM CSS。

## 5. 行内模型

```text
InlineNode = InlineTextRun | hardBreak
InlineTextRun = { type: 'text', text, marks?: InlineMark[] }
```

`InlineMark` 白名单：

```text
bold italic underline strike code subscript superscript
textStyle: color / backgroundColor / fontFamily / fontSize(px)
highlight:  color
link:       href / target / title
```

与飞书编辑器对齐：

- 不使用 Word `rStyle` / 主题字体继承作为长期字段；
- 样式解析在导入阶段完成，写入上述 token；
- 整段加粗 = 整段文本的 run 上带 `bold`，不是块属性；
- `backgroundColor` 表示字符底纹/背景，`highlight` 表示高亮标记，两者语义分开。

## 6. 文档级配置

```ts
interface BlockDocument {
  version: 2
  blocks: BlockNode[]
  defaults?: DocumentDefaults
  exportProfile?: ExportProfile
  metadata?: DocumentMetadata
}
```

- `defaults`：文档默认字体/字号/行高/文字色/底色，仅作为渲染缺省；
- `exportProfile`：A4/Letter/自定义、方向、页边距、页眉/页脚文本、页码开关；
- `metadata`：标题、时间、导入来源（docx/markdown/html/feishu/editor），仅审计用。

页面设置不得进入块节点，也不参与内容 diff。

## 7. 与飞书模型的对齐

| 飞书模型                                         | BlockDocument v2                  |
| ------------------------------------------------ | --------------------------------- |
| 块（标题/正文/列表/引用/代码/表格/图片/Callout） | 同名块节点                        |
| 块属性（对齐/缩进/行距/表格属性）                | `BlockLayoutAttrs` + 各块 attrs   |
| 行内元素 + 文本样式                              | `InlineTextRun.marks`             |
| 表格单元格内块                                   | `tableCell.content: BlockNode[]`  |
| 列表层级/编号                                    | 嵌套 listItem + ListAttrs         |
| 复制 HTML                                        | 从 canonical 生成，不依赖 DOM/CSS |

Word 的 `pStyle/rStyle`、主题字体、`numbering.xml`、页眉页脚等只在导入解析阶段存在；解析结果归一化到本契约，不支持的 Word 特性进入导入报告。

## 8. 校验规则

JSON Schema 约束：

- 根节点 `version` 必须为 2；
- 所有块必须有稳定 `id`；
- inline mark 只能使用白名单；
- 文本块 content 只能是 `InlineNode`；容器块 content 必须是 `BlockNode`；
- 表格 cell content 必须是 `BlockNode[]`；
- 颜色、字号、行高、缩进等必须满足数值范围；
- image source 至少包含 `fileId` 或 `url`；
- 未知字段一律 `additionalProperties: false` 拒绝。

后续接入时应补充：

- 运行时校验器（AJV 或手写 guard）；
- `columnCount === columns.length`、表格网格列数与 `columnWidths` 一致等跨字段校验；
- 导入报告结构（不支持特性的降级说明）。

## 9. 改造与删除清单

### 9.1 block-editor（本仓）

替换：

- `packages/editor/src/import/DocxImporter.ts`：mammoth 降级路径 → canonical 解析器；
- `packages/editor/src/export/DocxSerializer.ts`：JSON 手写 → canonical → DOCX（样式 ID + numbering + tblGrid）；
- `packages/editor/src/export/Exporter.ts`：接线新 serializer；
- `packages/editor/src/extensions/ClipboardMarkdown.ts` + `utils/clipboardText.ts`：HTML 从 canonical 生成 inline-style，Markdown 保持；
- `packages/editor/src/core/EditorCore.ts`：节点/mark attrs 对齐 canonical；
- `packages/editor/src/integration/document-codec.ts`：知识库不再走 codec；保留给其他外部宿主作为显式适配器。

新增：

- `src/document-model/`（本次已建：类型、schema、样例）；
- `src/import/docx/`（P3）；
- `src/export/docx/`（P4）；
- `src/clipboard/`（P5）。

### 9.2 knowledge-manager（auth-zero）

直接删除/替换：

- `src/views/knowledge/editor/knowledge-codec.ts`
- `src/views/knowledge/editor/__tests__/knowledge-codec.spec.ts`
- `src/model/knowledge/index.ts` 中的 `KnowledgeBlock*` 扁平块定义
- `src/composables/use-knowledge-doc-editor.ts` 的块归一化/编解码逻辑
- `src/utils/docx/generate/*`（HTML→DOCX 导出）
- `src/components/docx-preview/*` 如仅服务旧导出/预览，按保留需求评估

替换为：

- 直接存取 `BlockDocument`（由 `@block-editor/editor` 导出）；
- 图片 `source.fileId` 映射；
- 导出调用共享 DOCX serializer；
- 导入由共享 DOCX importer 或后端 canonical parser 产出。

### 9.3 后端（auth-zero spring-knowledge）

替换/简化：

- `block/Block.java` → canonical JSON 存储或镜像 DTO；
- `block/BlockFactory.java`、`block/BlockDocumentValidator.java` → 改为校验 BlockDocument v2；
- `block/BlockDocument.java`、`BlockSection.java`、`BlockType.java`、`BlockTextExtractor.java` → 按 v2 重构/保留文本抽取；
- `ingest/parser/DocxDocumentParser.java` → 输出 canonical 块树（或交给共享 TS parser）；
- `KnowledgeNodeServiceImpl` 的保存/读取/导入映射。

## 10. 实施顺序与验收

| 阶段 | 内容                                     | 验收                                           |
| ---- | ---------------------------------------- | ---------------------------------------------- |
| P0   | 契约类型 / JSON Schema / 样例 / 删除清单 | 本文档 + 类型编译 + schema/sample 校验         |
| P1   | 编辑器 schema 对齐 v2，删除知识库 codec  | 编辑器读写 canonical，单测/e2e 绿              |
| P2   | 知识库 API/存储/Java 解析器改 v2         | 同一文档在编辑器与知识库读写一致               |
| P3   | 统一 DOCX 导入                           | 同一 fixture 在编辑器/知识库得到同一 canonical |
| P4   | 统一 DOCX 导出                           | 同一 canonical 在编辑器/知识库导出结构一致     |
| P5   | 复制 HTML/Markdown 统一                  | 复制到飞书/Word/编辑器 round-trip 通过         |

P1/P2 无迁移代码、无 dual-read、无 legacy flag。

## 11. P0 待确认项

1. 颜色是否统一只允许 `#RRGGBB`（当前 schema 允许 3/6/8 位方便兼容）；
2. 标题层级是否保持 1–6（飞书大纲常见 1–6）；
3. 有序列表编号样式 P0 是否保留 `lower-alpha/upper-alpha/roman`，或先只做 `decimal`；
4. `columns` / `tocBlock` 是否进入 P0 存储（本次已列入类型；若产品暂不支持可标 reserved）；
5. 页眉页脚 P0 只存纯文本是否足够。

---

## 12. P1 进展（2026-12-17）

### 已完成（P1a：编辑器侧契约桥接）

- 新增 `packages/editor/src/document-model/codec.ts`：
  - `editorJsonToBlockDocument(json, options)`；
  - `blockDocumentToEditorJson(document)`；
  - 覆盖 P0 块类型、行内 marks、列表/表格嵌套、图片 `kb-file:`、分栏、目录、Callout。
- `EditorCore` 新增：
  - `getBlockDocument(): BlockDocument`；
  - `setBlockDocument(document: BlockDocument): void`；
  - 通过 `blockDocumentMeta` 保存 `defaults / exportProfile / metadata`，`getBlockDocument` 时带回。
- `BlockEditorInstance` 新增：
  - `getBlockDocument()`；
  - `setBlockDocument(document, { emitUpdate? })`。
- `BlockAnchor` 的 `blockId` 扩展到表格行/单元格/表头、分栏/栏、TOC，便于 canonical ID 往返。
- 单测：`block-document-codec.spec.ts` 覆盖 canonical ↔ editor 往返及默认属性/颜色/图片/回退处理。

### 仍在 P1 的未完成项

1. **Tiptap schema 还缺少以下 canonical 字段**，编解码目前只能丢弃：
   - 段落/标题 `spaceBefore / spaceAfter`；
   - 缩进 `firstLine`；
   - 表格行高、单元格 `backgroundColor / verticalAlign / textAlign`；
   - 有序列表 `style`（alpha/roman）。
     需要新增/扩展 Tiptap 扩展属性后再在 codec 中双向映射。
2. **知识库侧仍是扁平 `KnowledgeBlock`**：
   - `knowledge-codec.ts` 未删除；
   - `rich-block-editor.vue`、`use-knowledge-doc-editor.ts`、模板/mock/大纲工具仍依赖旧模型；
   - 后端 `Block` schema 仍是扁平块 + `rows: string[][]`。
3. **知识库切换顺序**（下一步 P1b）：
   - 删除 `knowledge-codec.ts` 与旧测试；
   - `use-knowledge-doc-editor` 改用 `getBlockDocument()/setBlockDocument()`；
   - `rich-block-editor` 直接传递 `BlockDocument`；
   - 大纲/字数/纯文本统计改为遍历 canonical 块树；
   - mock/模板改为 canonical 样例；
   - 同步后端存储/API 与校验器。
