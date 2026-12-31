# DOCX 导入 / 导出 / 复制样式一致性计划

最后更新：2026-12-15
状态：规划中（未实施）

## 0. 结论先行

现状不是单个 bug，而是**文档模型与适配层分层不足**：

- 编辑器、知识库后端、复制链路各自有一套 DOCX/HTML 处理；
- Tiptap block schema 只保存编辑器支持的少量样式，Word 的段落样式、字符样式、主题字体、编号定义、表格属性等没有统一落点；
- 导入用 `mammoth` / POI 做“语义降级”，导出用 `docx` 库重新拼装，复制直接输出浏览器 HTML；
- 三条链路没有共享的“规范化样式模型”，所以同一份 DOCX：
  - 编辑器中看到的样式；
  - 知识库导入后保存的块；
  - 复制到飞书/Word 的 HTML；
  - 再导出的 DOCX；

结果必然不一致。

建议按“统一 canonical 文档模型 + 三个适配器”重构，而不是继续给 mammoth/docx 打补丁。

## 1. 当前实际链路

### 1.1 编辑器 DOCX 导入

文件：`packages/editor/src/import/DocxImporter.ts`

```text
.docx
→ mammoth.convertToHtml(styleMap)
→ postProcessHtml（仅 margin-left 转 data-indent、Callout div 包裹）
→ editor.commands.setContent(html)
```

已有能力：

- Heading 1–6、Title/Subtitle；
- 加粗/斜体/下划线/删除线；
- Callout（按 Word 段落样式名映射）；
- `margin-left` → 缩进级别；
- 图片转 base64。

缺失/降级：

- Word 直接格式：字号、字体、颜色、高亮、行距、段前段后、首行缩进；
- 段落对齐；
- 复杂编号/多级列表重启；
- 表格列宽、合并、表头、边框、单元格底纹；
- 图片尺寸/对齐/环绕、表格内图片；
- 页眉页脚、分页符、脚注尾注、目录域、批注；
- 中文样式的 eastAsia 字体、主题字体、样式继承。

### 1.2 知识库后端 DOCX 导入

文件（auth-zero）：

```text
spring-oauth2-sso/server/server-knowledge/.../ingest/parser/DocxDocumentParser.java
```

```text
.docx
→ Apache POI XWPFDocument
→ 段落级 Block（heading/paragraph/bulleted）
→ 表格按纯文本二维数组
```

已有能力：

- 标题样式名 + 中文小标题/黑体/居中大字号推断；
- 全段 run 全是粗体/斜体/下划线时写 block 级样式；
- 段落对齐；
- 表格纯文本。

缺失/降级：

- 行内混合样式（一段内只有部分文字加粗/颜色/字号）全部丢失；
- 列表层级、编号样式、起始编号丢失；
- 表格合并/宽度/样式丢失；
- 图片、链接、Callout、代码块完全没有；
- 和编辑器 mammoth 导入结果不同。

> 同一个 .docx 从“编辑器导入”和“知识库导入”得到两份不同文档，是当前不一致的主要来源之一。

### 1.3 编辑器 DOCX 导出

文件：

```text
packages/editor/src/export/Exporter.ts
packages/editor/src/export/DocxSerializer.ts
```

```text
editor.getJSON()
→ DocxSerializer 手写递归
→ docx Document
→ Packer.toBlob
→ 下载
```

已有能力：

- 标题/段落/列表/引用/代码块/Callout/分割线；
- 基础 inline marks：粗/斜/下划线/删除线/上下标/颜色/字号/字体/高亮/链接；
- 段落对齐、行高、缩进；
- 表格基础结构、合并 span、表头底纹；
- 图片嵌入。

明显不足：

- 默认样式硬编码：`Microsoft YaHei`、A4、1 英寸边距、标题字号固定；
- 列表只写 `bullet` / `numbering.reference`，没有真正的 `numbering.xml` 定义，多级编号/重启不可靠；
- 表格宽度统一 100%，列宽按单元格数平均，忽略 colSpan/rowSpan 的真实网格；
- 图片固定 400×300、固定 png，不读真实尺寸/格式；
- 引用块被压成一个段落；
- 代码块只取第一段文本；
- 无页眉页脚、分页符、页码、目录域、脚注；
- 没有样式 ID/样式继承，全部是直接格式，Word 里改主题/样式不会联动。

### 1.4 知识库 DOCX 导出（另一套）

文件（auth-zero）：

```text
micro-apps/knowledge-manager/src/utils/docx/generate/*
```

```text
richText HTML
→ 只用 querySelectorAll('p,h1,h2,h3,h4,h6')
→ 拼 Paragraph/TextRun
→ docx
```

不足：

- 列表、表格、图片、代码块、Callout 都不处理；
- 每个 richText 前插 `pageBreakBefore`；
- 只认部分 inline CSS，字体大小按 pt 近似；
- 与编辑器 `DocxSerializer` 是两套逻辑，同样内容导出结果不同。

### 1.5 复制链路

文件：

```text
packages/editor/src/extensions/ClipboardMarkdown.ts
packages/editor/src/utils/clipboardText.ts
```

- `text/html`：ProseMirror `DOMSerializer` 默认输出，样式依赖编辑器 DOM/CSS 与 Tiptap mark 的 `renderHTML`；
- `text/plain`：`serializeClipboardText` 走简化 Markdown；
- 没有 canonical style map，复制到飞书/Word 后样式由目标软件重新解释。

## 2. 差距矩阵

| 能力             | 编辑器导入 | 知识库导入 | 编辑器导出 | 知识库导出 | 复制 HTML   |
| ---------------- | ---------- | ---------- | ---------- | ---------- | ----------- |
| 标题层级         | 部分       | 部分+推断  | 部分       | 部分       | 部分        |
| 粗/斜/下划线     | 全段或简单 | 全段       | 支持       | 支持       | 依赖 DOM    |
| 字号/字体/颜色   | 丢失       | 丢失       | 支持部分   | 支持部分   | inline 部分 |
| 高亮/底纹        | 丢失       | 丢失       | 支持部分   | 部分       | 部分        |
| 段落对齐         | 丢失       | 支持       | 支持       | 支持       | 依赖 DOM    |
| 行距/段距        | 丢失       | 丢失       | 部分       | 部分       | 部分        |
| 首行缩进         | 丢失       | 丢失       | 部分       | 部分       | 依赖 CSS    |
| 多级编号         | 部分       | 丢失       | 弱         | 丢失       | 部分        |
| 表格列宽/合并    | 丢失       | 丢失       | 近似       | 丢失       | 依赖 DOM    |
| 图片尺寸/对齐    | 丢失       | 丢失       | 固定       | 丢失       | 依赖 DOM    |
| 页眉页脚/分页    | 丢失       | 丢失       | 不支持     | 不支持     | 无          |
| 脚注/批注/目录域 | 丢失       | 丢失       | 不支持     | 不支持     | 无          |

## 3. 目标设计

### 3.1 一份 canonical 文档模型

所有导入/导出/复制统一经过：

```text
DOCX / HTML / Markdown / 复制
        ↓
Canonical Document Model (JSON)
        ↓
Tiptap JSON / DOCX / HTML / Markdown
```

建议模型分四层：

1. **Document**：页面尺寸、页边距、默认字体/字号、主题、页眉页脚；
2. **Block**：段落/标题/列表/表格/图片/代码/Callout/引用/分割线；
3. **BlockStyle**：对齐、缩进、行距、段前段后、编号定义、表格属性；
4. **InlineRun[]**：文本 + 字符样式（粗/斜/下划线/删除线/颜色/字体/字号/高亮/上下标/链接）。

样式不要存任意 CSS 字符串，统一 token + 值：

```json
{
  "align": "center",
  "indent": { "left": 24, "firstLine": 12 },
  "spacing": { "before": 6, "after": 6, "line": 1.5 },
  "runs": [{ "text": "标题", "bold": true, "fontFamily": "Microsoft YaHei", "fontSize": 18 }]
}
```

### 3.2 三个适配器共享模型

- `docx-adapter`：OOXML → canonical；
- `html-adapter`：canonical ↔ 编辑器 HTML；
- `clipboard-adapter`：canonical → 富文本 HTML / Markdown。

编辑器只认识 canonical/Tiptap JSON，不再直接吃 mammoth HTML 或直接手拼 DOCX。

### 3.3 DOCX 导入策略

建议分两步，不一步到位重写：

**阶段 A（结构保真）**

- 保留 mammoth 负责段落/列表/表格/图片结构；
- 增量读取 OOXML：
  - `word/styles.xml`：样式继承、默认字体、主题字体；
  - `word/document.xml`：`pPr`/`rPr` 的对齐、缩进、间距、颜色、字号、字体、高亮、分页；
  - `word/numbering.xml`：多级编号和重启；
  - 表格 `tblGrid`/`gridSpan`/`vMerge`/单元格宽度。
- 输出 canonical，再映射到 Tiptap schema。

**阶段 B（高保真，推荐终态）**

- 用 `fflate/jszip + fast-xml-parser` 直接解析 OOXML；
- 完整处理样式继承、主题、编号、表格网格、图片关系和锚点；
- mammoth 仅作为无法直接解析时的降级路径。

## 4. 编辑器 schema 需要补的字段

当前不足的根因之一是 schema 装不下 Word 样式。需要补：

- inline：`fontFamily`、`fontSize`、`color`、`backgroundColor`、`bold`、`italic`、`underline`、`strike`、`highlight`、`sub/sup`；
- block：`align`、`lineHeight`、`indentLeft`、`indentFirstLine`、`spaceBefore`、`spaceAfter`；
- list：`level`、`listId`、`numbering style`、`start`；
- table：`colWidths[]`、`rowHeights[]`、`headerRows`、`cell background`、`border`、`verticalAlign`；
- image：`width/height`、`align`、`wrap`；
- document：页面大小/边距/默认字体。

这些字段同时作为 HTML render、copy serializer、DOCX export 的单一来源。

## 5. DOCX 导出重构

建议替换现有 `DocxSerializer` 的手写节点递归：

1. 从 canonical 读取；
2. 生成 **样式定义（styles.xml）** 而不是全部直接格式：
   - `Normal`、`Heading1-6`、`ListParagraph`、`Code`、`Quote`、`Callout`；
   - 每个 block 引用样式 ID，run 只写差异项；
3. 生成真正的 `numbering.xml`（多级列表、重启、项目符号）；
4. 表格使用真实 `tblGrid` + `gridSpan` + `vMerge`；
5. 图片读取真实尺寸/格式/MIME；
6. 页面设置、页眉页脚、分页符；
7. 支持 `docx` 库能力不足时的 OOXML 后处理（zip 层替换 XML）。

验收标准：

- Word 打开不修复兼容性提示；
- 标题使用 Word 内置 Heading 样式，导航窗格可识别；
- 列表在 Word 中可继续编号；
- 表格列宽/合并与编辑器一致；
- 同一 canonical 内容导出后再导入，结构 diff 为空（允许 Word 未支持的视觉降级）。

## 6. 复制链路统一

- 复制 HTML 不再依赖 DOM 当前 CSS，而是从 canonical 生成 inline-style HTML；
- 生成规则与 DOCX 导出一致：
  - 标题 → `<h1>`…`<h6>` + 明确 font-size/font-weight/margin；
  - 段落 → `<p>` + text-align/line-height/indent；
  - 列表 → 完整 `<ul>/<ol>` 嵌套；
  - 表格 → `<table>` + `colgroup/col` 宽度 + cell span；
  - 图片 → 固定 width/height；
  - 行内 → `<strong>/<em>/<u>/<s>/<span style>`;
- `text/plain` 继续走 Markdown；
- 增加“复制到飞书/Word 后重新粘贴回来”的 round-trip e2e。

## 7. 知识库侧收口

知识库当前有 Java POI 导入和 TS HTML→DOCX 导出两条独立链路。建议：

1. 短期：用同一套 canonical 字段和测试 fixture 对齐；
   - Java 解析器补 run 级样式、列表、表格网格；
   - TS 导出改为调用共享 serializer（或 editor 导出的同一实现）。
2. 长期：DOCX 解析/导出只保留一份实现：
   - 前端/Node 共享 TS 实现；或
   - 后端提供 canonical JSON，前端只负责渲染/导出。

不能继续保留“编辑器导入一套、知识库导入另一套、两个导出再各一套”。

## 8. 分阶段执行计划

### Phase 0：定义契约与样本（P0）

- 定义支持矩阵：P0 必须保真、P1 可降级、P2 不支持；
- 收集 10–20 份真实 DOCX fixture：
  - 标题/正文样式；
  - 混合行内格式；
  - 多级列表/重启；
  - 合并单元格表格；
  - 图片尺寸；
  - 页眉页脚/分页；
  - 中文主题字体。
- 建立 canonical JSON snapshot 测试；
- 建立导入→导出→再导入 round-trip 测试。

### Phase 1：canonical 模型 + schema 扩展（P0）

- 新增文档模型类型与校验；
- Tiptap schema/mark attrs 补齐；
- HTML render 与复制 serializer 共用；
- 先覆盖当前已支持能力的统一，不引入新解析器。

### Phase 2：DOCX 导入统一（P0）

- 先修 Java KB 解析器：run 级样式、列表、表格；
- 再扩展浏览器 mammoth + OOXML enrichment；
- 同一 fixture 在编辑器导入 / KB 导入输出 diff 比较。

### Phase 3：DOCX 导出统一（P0）

- 重写 `DocxSerializer`；
- 知识库 HTML→DOCX 改为复用同一 serializer；
- 补 numbering.xml、table grid、image size。

### Phase 4：复制样式统一（P1）

- canonical → clipboard HTML；
- 增加飞书/Word 粘贴 round-trip 用例。

### Phase 5：高保真 OOXML（P1/P2）

- 直接 OOXML 解析；
- 页眉页脚、分页、批注/脚注、目录域、图片环绕等按优先级逐步支持。

## 9. 测试矩阵

自动化：

- 每个 fixture 的 canonical snapshot；
- import → editor JSON → export → re-import 结构 diff；
- 每类样式单测；
- fixture DOCX 导出后用 `docx` 重新解析校验结构；
- e2e：知识库导入、编辑器导出、复制 HTML snapshot。

手工：

- Word 打开导出的 DOCX：标题导航、列表编号、表格宽度、中文换行、图片比例；
- 复制到飞书文档：标题/列表/表格/代码块/图片；
- 复制到 Word：段落间距/字体回退；
- 同一 DOCX 从编辑器导入与知识库导入对比。

## 10. 风险

- 完全高保真 OOXML 是长期工程，必须先定支持矩阵，避免无限扩张；
- Word 的主题字体/东亚字体回退依赖机器字体，跨平台无法 100% 像素一致；
- 现有历史文档保存的是旧块模型，schema 升级需要迁移/兼容读；
- 两套导入器（TS/Java）短期仍可能漂移，必须共享 fixture 和 canonical diff 门禁；
- 导出全量改为样式 ID 后，旧文档再导出需要回归。

## 11. 建议优先级

1. **先统一 canonical 模型和测试样本**，否则每修一个格式都会引入另一个链路的偏差；
2. **先修知识库导入/导出**，因为它当前与编辑器差异最大；
3. **再重写编辑器 DOCX serializer**；
4. **最后处理高保真 OOXML**（页眉页脚、批注、目录域等）。

一句话：当前问题不是“mammoth 不好用”，而是缺少统一的文档样式模型和单一适配层。先建模型，再换解析器/导出器，才能让导入、复制、导出真正一致。

---

## 12. 契约评审：是否符合块编辑与飞书模型（2026-12-16）

结论：**方向对，但上一版契约写成“Word 风格文档模型”，需要收口为“块树 + 行内 run + 导出 profile”三分离**，否则会与块编辑器形成两套 source of truth，也不符合飞书文档的 block/run 模型。

### 12.1 块编辑器的实际定义

当前编辑器本身是块树：

- 顶层块：段落、标题、列表、引用、代码块、表格、图片、Callout、分栏、分割线等；
- 表格单元格里可以继续放块；
- 列表是容器 + listItem + 块内容，不是扁平字符串；
- 行内格式是 text 节点上的 marks（run 级）；
- 样式最终通过 HTML/CSS attrs 渲染；
- 知识库侧 `KnowledgeBlock` 目前是**扁平块列表**：表格是 `rows: string[][]`，列表被拆成多个 `bulleted_list` 块，粗/斜/下划線存在 block 级字段，只有整块样式，没有 run。

因此 canonical 模型必须：

1. 以**块树**为唯一内容模型，与 Tiptap JSON 同构（或直接版本化 Tiptap JSON）；
2. 表格 cell 是块容器，不是字符串；
3. 列表是结构化容器，支持层级/编号；
4. 行内格式统一落在 run 上；
5. 不再保留 block 级 `bold/italic/underline` 作为正式字段（旧知识库字段只做兼容读，导入时提升为 run）。

### 12.2 三层分离

```text
DocumentContentModel（块树 + 行内 run + 结构属性）
        ↑ 编辑/存储/复制/导入导出共享
PresentationTokens（字号/字体/颜色/对齐/行距等规范化值）
        ↑ 只存编辑器与飞书支持的样式子集
ExportProfile（页面大小、页边距、页眉页脚、分页策略）
        ↑ 只用于 DOCX/PDF 导出，不进入块内容
```

上一版计划把“页面尺寸、页眉页脚、默认字体”混入 canonical 文档模型，这是 Word 的 section 概念，不是块编辑器的内容概念，应移到 `ExportProfile`。导入 DOCX 时可把页面信息存进文档级 meta 供导出复用，但不能成为块节点字段。

### 12.3 飞书文档是否这样对齐

从飞书文档的公开行为看，飞书采用的是：

- **块（block）**：标题、正文、列表、代码、引用、表格、图片、Callout 等；
- **块属性**：对齐、缩进、行距、列表层级、表格属性等；
- **行内元素（inline element）**：文本 + 粗/斜/下划线/删除线/颜色/高亮/字号/字体/链接等；
- 表格单元格内容本身也是块；
- DOCX/HTML/Markdown 只是输入输出适配层，不是飞书内部文档模型。

飞书并没有把 Word 的 `pStyle`、`rStyle`、主题字体继承、`numbering.xml` 原样当作文档模型保存。导入时它会做**规范化与降级**：

- Word 段落/字符样式 → 飞书可表达的块类型 + 行内属性；
- Word 编号定义 → 飞书列表结构；
- Word 表格网格/合并 → 飞书表格结构；
- Word 主题字体/未支持字体 → 回退字体；
- 页眉页脚、分栏、批注、域等 → 按能力映射或忽略。

所以“飞书对齐的样式”应定义为：

1. 块类型与结构语义对齐飞书；
2. 行内/块样式只使用飞书编辑器支持并规范化的 token；
3. 导入时解析 Word 样式继承后**归一化**为这些 token，而不是长期保存 Word 样式 ID；
4. 导出时再映射到 Word 内置样式/直接格式；
5. 复制 HTML 从同一块树生成 inline-style，不依赖当前 DOM/CSS。

### 12.4 对上一版计划的修订

| 上一版                                              | 修订后                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------- |
| canonical 是独立 Document 模型，含页面设置/页眉页脚 | canonical 是版本化块树；页面/页眉页脚放 `ExportProfile`                         |
| BlockStyle 可存任意段落样式                         | 只存块级规范化 attrs；字符样式统一进 `InlineRun`                                |
| 表格 rows 结构未区分单元格内容                      | 单元格内容 = 块数组；列宽/合并/表头作为 table attrs                             |
| 列表可按扁平项存储                                  | `list` 容器 + `listItem` + 块内容 + 编号属性                                    |
| Word 样式引用是长期字段                             | Word style ID 只作导入解析上下文/可选 source hint，不进入长期 canonical         |
| “保真”等于和 DOCX 结构完全一致                      | 保真是“对飞书/编辑器支持子集保真”；不支持的 Word 特性显式降级并在导入报告中列出 |
| 知识库 block schema 可直接复用                      | 需要 `KnowledgeBlock v2` 或文档级 canonical 存储；旧扁平 schema 做兼容迁移      |

### 12.5 必须先解决的存量问题

当前知识库 `KnowledgeBlock` 直接制约契约：

- 表格 `string[][]` 无法保存单元格内多段/图片/行内格式；
- 列表拆成多个平级块，无法保存嵌套和编号重启；
- block 级 `bold/italic/underline` 无法表达“半段加粗”；
- 编辑器侧 `KnowledgeBlock ↔ Tiptap` 编解码已经在做有损转换。

因此方案顺序要调整为：

1. **先定 `BlockDocumentV2` canonical 契约与迁移规则**；
2. 知识库存储/API 支持 v2（或至少支持 rich table/run/list 结构）；
3. 编辑器与知识库统一读写同一模型；
4. 再统一 DOCX 导入/导出/复制适配器；
5. 最后补 OOXML 高保真细节。

否则只在适配器层对齐样式，知识库落库时仍会被扁平 schema 截断，问题会反复出现。

---

## 13. 无迁移约束后的简化方案（2026-12-16）

既然尚未真正发布，不再保留旧 `KnowledgeBlock` 兼容、旧 codec、旧导入结果和旧文档迁移。直接按块编辑 + 飞书模型定义 v2，一次到位。

### 13.1 唯一内容模型

推荐直接以**编辑器块树**作为 canonical，不再另造一套语义模型再编译到 Tiptap：

```ts
interface BlockDocument {
  version: 2
  blocks: BlockNode[]
  /** 文档级展示默认值，可选 */
  defaults?: DocumentDefaults
  /** 导出布局，与内容解耦 */
  exportProfile?: ExportProfile
}

interface BlockNode {
  id: string
  type: BlockType
  attrs?: BlockAttrs
  content?: Array<BlockNode | InlineRun>
}
```

原则：

- `blocks` / `content` 即 Tiptap 节点结构，编辑、存储、复制、导入、导出共用；
- 知识库 API 直接存这个 JSON，不再转 `KnowledgeBlock` 扁平结构；
- 旧 `KnowledgeBlock`、`knowledge-codec.ts` 的兼容转换逻辑直接删除；
- 页眉页脚、页面尺寸等只存在于 `exportProfile`，不参与内容比较。

### 13.2 支持的块类型（P0 基线）

```text
paragraph
heading                      level 1-6
bulletList / orderedList / taskList
blockquote
codeBlock                    language
callout                      calloutType
table                        列宽/表头/单元格块内容
image                        fileId, caption, width, height, align
horizontalRule
columns                      （按飞书/编辑器已有能力定）
tocBlock                     （只作为动态块，导出降级）
```

P1 再扩展：附件块、分栏、目录、批注引用等。

- 表格单元格内容必须是 `BlockNode[]`，不能是字符串；
- 列表必须是 `list → listItem → blocks`，不能是扁平块。

### 13.3 行内与块级样式分工

**行内（InlineRun / text marks）**：

```text
bold italic underline strike code
link
color backgroundColor
fontFamily fontSize
highlight
subscript superscript
```

**块级（BlockAttrs）**：

```text
align
indentLeft / indentFirstLine
lineHeight
spaceBefore / spaceAfter
level（heading）
language（code）
calloutType
table: colWidths, headerRows, rowHeights, cellBackground, verticalAlign, colspan/rowspan
image: width, height, align, caption
```

规则：

- 不再存在 block 级 `bold/italic/underline`；
- 整块加粗在数据上就是“整块一个 run 带 bold”；
- 样式只保存规范化 token/数值，不保存 Word 样式 ID、不保存任意 CSS 字符串；
- 单位约定：编辑器/存储用 `px` 与无单位行高（如 `1.5`）；DOCX 适配器负责 px ↔ pt/twip 换算。

### 13.4 导入解析与规范化

DOCX 导入允许解析 Word 的：

- `pStyle` / `rStyle` 继承；
- 主题字体、eastAsia 字体；
- `spacing`、`ind`、`jc`；
- `numbering.xml`；
- `tblGrid` / `gridSpan` / `vMerge` / `shd`；
- 图片尺寸、关系、锚点；
- `sectPr`（页面信息只写入 `exportProfile`）。

但解析完成后必须**归一化**到 13.2/13.3 的 token 白名单；不支持的 Word 特性记录到导入报告，不进入内容模型。

### 13.5 导出

DOCX 导出只接收 `BlockDocument`：

1. 从 `exportProfile` 读取页面/页边距/页眉页脚；
2. 用 Word 内置样式定义（Normal、Heading1-6、ListParagraph、Quote、Code 等）；
3. 生成真实 `numbering.xml` 和表格 `tblGrid`；
4. 图片读取真实尺寸/格式；
5. copy HTML 从同一块树生成，不读 DOM。

### 13.6 实施顺序（无迁移版）

| 阶段 | 内容                                              | 产出                                    |
| ---- | ------------------------------------------------- | --------------------------------------- |
| P0   | `BlockDocumentV2` 类型 + 支持矩阵 + fixture       | 契约文档、JSON Schema、样本 DOCX        |
| P1   | 编辑器 schema 对齐 v2；删除旧 KB codec/扁平块映射 | 编辑器直接读写 v2 JSON                  |
| P2   | 知识库存储/API/Java 解析器改为 v2                 | 导入、保存、编辑、版本历史使用同一 JSON |
| P3   | 统一 DOCX 导入器（TS，编辑器/知识库共用）         | 同一 DOCX 得到同一 canonical            |
| P4   | 统一 DOCX 导出器（编辑器/知识库共用）             | 同一 canonical 导出一致                 |
| P5   | 复制 HTML / Markdown 统一 + round-trip 测试       | 复制、导出、导入结构一致                |

因为不需要迁移，P1/P2 可以直接删旧模型和旧 codec，不做双读、不做 fallback、不加 legacy flag。

### 13.7 需要产品确认的样式范围

P0 建议只承诺飞书编辑器实际支持的样式：

- 标题/正文/引用/列表/代码/表格/图片/Callout/分割线；
- 粗体、斜体、下划线、删除线、行内代码、链接、上下标；
- 字体、字号、文字颜色、高亮、对齐、行距、缩进、段前段后；
- 列表层级/编号、表格列宽/合并/表头/单元格底色、图片宽高/对齐。

以下 Word 特性明确记为 P1/P2 或降级：

- 页眉页脚、分页符、页码、目录域；
- 批注、脚注尾注、修订；
- 分栏、文本框、艺术字、SmartArt、图表；
- 复杂主题字体继承、Word 样式集联动。

---

## 14. P0 产物（2026-12-17）

P0 契约已产出：

- 类型：`packages/editor/src/document-model/block-document.ts`
- JSON Schema：`packages/editor/document-model/block-document.schema.json`
- 样例：`packages/editor/document-model/examples/sample-block-document.json`
- 说明与删除清单：`docs/developer/block-document-v2-contract.md`

下一步进入 P1：编辑器节点/mark attrs 对齐 `BlockDocument`，并删除知识库 `knowledge-codec` 与扁平块模型。
