# 使用文档：导出 / 复制四链路矩阵

本页记录同一份文档在四条链路上的实际行为，用于判断“编辑器里看起来对”和“导出/复制出去仍然对”是否一致。

- 复现样本：`/scenes/large-doc`（221 个外部块，6 张表、150 个列表项、代码块/引用/分割线）
- 回归用例：`apps/playground/tests/e2e/regression.spec.ts` 的 `H4.6` / `H4.7` / `H4.8`
- 覆盖范围：编辑器显示、复制、Markdown 导出、PDF 导出

## 1. 行为矩阵

| 内容类型 | 编辑器显示    | 复制 `text/html`          | 复制 `text/plain` | Markdown 导出     | PDF 导出                         |
| -------- | ------------- | ------------------------- | ----------------- | ----------------- | -------------------------------- | --- | -------------------- |
| 标题     | H1–H3         | 保留 `h1/h2/h3`           | `# / ## / ###`    | ATX 标题          | 图片化页面，标题可见             |
| 段落     | 正常换行      | `<p>`                     | 纯文本            | 纯文本            | 可见                             |
| 无序列表 | 圆点          | `<ul><li>`                | `- item`          | `- item`          | 可见                             |
| 有序列表 | 数字          | `<ol><li>`                | `1. item`         | `1. item`         | 可见                             |
| 任务列表 | 复选框        | `<ul data-type=taskList>` | `- [x] item`      | `- [ ] / [x]`     | 可见                             |
| 引用     | 左侧引用线    | `<blockquote>`            | `> text`          | `> text`          | 可见                             |
| Callout  | 提示块        | `<div data-callout-type>` | `> [!INFO]` 文本  | `> [!INFO]`       | 可见                             |
| 代码块   | 高亮 + 语言栏 | `<pre><code>`             | ```lang 围栏代码  | ```lang 围栏代码  | 可见；语言/复制栏已从 PDF 排除   |
| 表格     | 原生表格      | `<table><thead>...`       | GFM 表格（`       | `）               | GFM 表格（`                      | `） | 图片化表格，页面可见 |
| 图片     | 图片节点      | `<img>`                   | `![alt](src)`     | `![alt](src)`     | 可见（依赖图片可被 canvas 读取） |
| 分割线   | 横线          | `<hr>`                    | `---`             | `---`             | 可见                             |
| 缩进段落 | 左侧缩进      | `data-indent`             | `[indent:n]` 前缀 | `[indent:n]` 前缀 | 可见                             |

## 2. 当前实现

### 2.1 复制

`EditorCore` 通过 `editorProps.clipboardTextSerializer` 提供同步的 Markdown 风格纯文本：

- 标题 → `#`；
- 列表 → `-` / `1.` / `- [x]`；
- 表格 → `| cell |` + 分隔行；
- 代码块 → 围栏代码；
- 引用 → `>`；
- 图片 → `![alt](src)`。

`text/html` 仍由 ProseMirror 默认序列化，保留完整 DOM 结构与块 id，供飞书/语雀等富文本粘贴使用。

### 2.2 Markdown 导出

`Exporter.toMarkdownText()` 使用 Turndown + `turndown-plugin-gfm`。导出前会：

1. 把 Tiptap 表格首行（全 `th`）提升为 `<thead>`，并移除 `colgroup`；
2. 把单元格里的 `<p>` 拍平成单行，避免单元格内换行拆坏 GFM 表格；
3. 保留 Callout 的 `[!TYPE]` 与缩进 `[indent:n]` 文本约定。

### 2.3 PDF 导出

PDF 使用 `html2canvas` + `jsPDF` 分页，不再走 `html2pdf.js`：

- 先把 `color-mix()` 计算出的 `color(srgb …)` 转成 `rgba()`，否则 html2canvas 1.x 会抛错或导出空白；
- 按 A4 内容高度切图，多页导出；
- 排除工具栏、表格热区、block handle、代码块语言栏、图片对齐/缩放手柄；
- 失败时提示并降级为浏览器打印。

## 3. 已知边界

1. **PDF 是图片型 PDF**：文字不可选中/检索；若需要可选择文本，需要另接服务端排版或打印管线。
2. **PDF 图片跨域**：远程图片需要 CORS 允许，否则 canvas 会被污染或图片缺失。
3. **合并单元格**：GFM 表格不支持 `colspan/rowspan`，Markdown 会降级为普通单元格。
4. **无表头表格**：首行不是全 `th` 时，Markdown 会保留为 HTML 表格（这是 GFM 的能力边界）。
5. **外部应用验收**：飞书/语雀/普通 Markdown 编辑器的粘贴结果需要人工执行，见下一节。

## 4. 手工验收步骤

1. 打开 `/scenes/large-doc`，全选复制；
2. 粘贴到飞书文档：检查标题、无序/有序列表、表格是否仍为可编辑结构；
3. 粘贴到语雀：检查表格是否保留行列、代码块语言是否可读；
4. 粘贴到 Typora/VS Code Markdown 预览：检查 `text/plain` 是否输出 GFM 表格与列表；
5. 点击导出 Markdown，再用编辑器导入该 `.md`，确认表格仍为表格、标题仍为标题；
6. 点击导出 PDF，确认页数 > 1、无空白页、无工具栏/块手柄、代码块不显示语言栏。

## 5. 自动化回归

```bash
pnpm --filter block-editor-playground exec vitest run --config vitest.e2e.config.ts -t "H4.6|H4.7|H4.8|H4.9"
```

- `H4.6`：Markdown 表格输出 GFM，导出后重新导入仍是表格；
- `H4.7`：PDF 非空、页数 > 3、包含正文；
- `H4.8`：复制事件同时包含 `text/html` 与 `text/plain`，纯文本含 GFM 表格与列表。
