# 接入方对接：auth-zero 知识库（knowledge-manager）

> 来源：auth-zero 知识库侧（`/Users/qsyj/software/project/my-project/auth-zero`）
> 目的：把 `@block-editor/editor` 接入知识库文档中心，替换 MVP 块编辑器
> 状态：**auth-zero 侧已接入完成**（2026-12-02）。编辑器侧 `dist/` 中的 `integration/` 已按本契约接入知识库，codec 往返与保存/索引链路验收通过；剩余待办见 §4（附件自定义节点、正式产物）。

## 1. 接入方式（auth-zero 侧已采用）

> 版本说明：下面是接入时的 0.0.1 本地 tgz 状态；编辑器侧后续已发布 0.0.2（见 §7.2），
> auth-zero 侧替换 vendor 包后移除临时 `pnpm.overrides` 即可。

- 交付形态：**本地 tgz 包模式**（`pnpm pack` 产物），auth-zero 侧 vendored 到
  `micro-apps/knowledge-manager/vendor/block-editor-editor-0.0.1.tgz`，依赖写为
  `"@block-editor/editor": "file:vendor/block-editor-editor-0.0.1.tgz"`。
  等编辑器正式发布到 registry 后替换为版本号依赖。
- 使用 API：`createBlockEditor` + `defineDocumentCodec`，不直接用 `EditorCore/EditorUIRenderer`。
- CSS：`import '@block-editor/editor/style.css'`。

## 2. 外部文档模型（知识库 block schema v1）

知识库正文现存于 PostgreSQL `kb_node.content`（JSONB），结构：

```json
{ "version": 1, "blocks": [{ "id": "b_xxx", "type": "heading", "level": 1, "text": "..." }] }
```

块类型与字段：

| type            | 字段                                | 编辑器映射（TipTap JSON）                                       |
| --------------- | ----------------------------------- | --------------------------------------------------------------- |
| `heading`       | `level`(1-3), `text`                | `heading`（attrs.level）                                        |
| `paragraph`     | `text`                              | `paragraph`                                                     |
| `bulleted_list` | `text`                              | `bulletList > listItem > paragraph`（连续同类型合并为一个列表） |
| `numbered_list` | `text`                              | `orderedList > listItem > paragraph`（同上）                    |
| `code`          | `language`, `text`                  | `codeBlock`（attrs.language）                                   |
| `quote`         | `text`                              | `blockquote > paragraph`                                        |
| `divider`       | —                                   | `horizontalRule`                                                |
| `table`         | `rows: string[][]`（第一行表头）    | `table > tableRow > tableHeader/tableCell > paragraph`          |
| `image`         | `fileId?`, `url?`, `caption?`       | `image`（attrs.src/caption）                                    |
| `attachment`    | `fileId?`, `fileName?`, `fileSize?` | **不进入编辑器**（见 §4）                                       |

- 每个顶层块使用 `blockId` 保持稳定 id，与知识库 `block.id` 一一对应。
- 列表块的 id 落在 `listItem.attrs.blockId`（参考 `apps/playground/src/scenes/external-document/cmsCodec.ts` 的做法）。
- 图片：文档内 `src` 存 `kb-file:<fileId>`（内部协议），通过 `resolveImageSrc` 在展示时换成预签名 URL，**不把限时 URL 写回文档**；外部 URL 原样保留。

## 3. 知识库侧需要的编辑器能力

| 能力                                   | 现状    | 备注                                    |
| -------------------------------------- | ------- | --------------------------------------- |
| `createBlockEditor` 一步式挂载         | ✅ 已有 | dist 中可用                             |
| `DocumentCodec<TDocument>` 双向编解码  | ✅ 已有 | 知识库 codec 放在业务侧                 |
| `blockIds` 自动补齐                    | ✅      | 需要与知识库 id 统一（`b_` 前缀可接受） |
| `editable` / `setEditable` 只读切换    | ✅      | 无编辑权限时只读                        |
| `resolveImageSrc`                      | ✅      | 用于 `kb-file:` → 预签名 URL            |
| 中文 i18n / light 主题                 | ✅      |                                         |
| 表格、代码块、标题、列表、引用、分割线 | ✅      |                                         |
| 自定义块（附件）                       | ❌ 暂无 | 知识库侧暂把附件放在编辑器外，见 §4     |

## 4. 待编辑器侧确认/支持（联动请求）

1. **附件/文件类自定义块**：知识库 `attachment` 块带 `fileId/fileName/fileSize`，需要编辑器能渲染只读附件卡片（点击预览原件）。
   - 期望：提供扩展点，例如 `createBlockEditor({ extensions?: Extensions })` 或内置一个 `fileAttachment` 节点；
   - 在此之前，知识库侧把附件块渲染在编辑器下方，不参与编辑，避免数据丢失。
2. **稳定的发布产物**：`artifacts/npm/` 里现有 tgz 是 2026-06-02 的旧包（不含 `integration/`），当前 dist 已是新代码。请确认是否重新 `pack:release`，以及版本号是否升到 `0.0.2`；auth-zero 侧先用当前 dist 打的本地包，等正式包出来再替换。
3. **块类型裁剪**：知识库只需要上表 10 类，不需要任务列表/评论/协作等；确认可通过 `uiConfig`/插件关闭，避免工具栏出现知识库用不到的能力（或知识库侧自己收敛 UI）。

## 5. 验收（知识库侧）

- 10 类块 codec 往返（`kb blocks → editor JSON → kb blocks`）字段不丢失（附件除外，见 §4）。
- 插入/删除/转换块后保存，`kb_node.content` 结构合法，服务端 `content_text` 派生与切片正常。
- 只读用户看不到工具栏，不能编辑。
- 图片块经 `resolveImageSrc` 正常显示（预签名 URL 不落库）。

## 6. 联动发现（auth-zero 侧实测，2026-12-02）

### 6.1 阻塞：tiptap 依赖版本错配（需要编辑器侧修复）

`packages/editor/package.json` 中以下包声明为 `^3.18.0`，但 `@tiptap/core` / `starter-kit` 是 `^2.27.2`：

- `@tiptap/extension-color`
- `@tiptap/extension-font-family`
- `@tiptap/extension-subscript`
- `@tiptap/extension-superscript`
- `@tiptap/extension-text-align`
- `@tiptap/extension-text-style`
- `@tiptap/extension-underline`

实测：安装后解析到 `@tiptap/extension-text-align@3.35.1` + `@tiptap/core@2.27.3`，
v3 扩展在模块顶层 `import { isValidCSSStyleValue } from '@tiptap/core'`，v2 core 没有该导出，
auth-zero 侧 Vite 8（rolldown）直接构建失败：`[MISSING_EXPORT] "isValidCSSStyleValue" is not exported by "@tiptap/core"`。

auth-zero 侧临时规避（写在业务侧 `package.json`）：

```json
"pnpm": {
  "overrides": {
    "@tiptap/extension-color": "2.27.2",
    "@tiptap/extension-font-family": "2.27.2",
    "@tiptap/extension-subscript": "2.27.2",
    "@tiptap/extension-superscript": "2.27.2",
    "@tiptap/extension-text-align": "2.27.2",
    "@tiptap/extension-text-style": "2.27.2",
    "@tiptap/extension-underline": "2.27.2"
  }
}
```

建议编辑器侧修复 package.json（上述 7 个包统一改成 `^2.27.2`，或整体升级 core 到 3.x 并同步全部扩展），
否则所有 npm 包模式的消费方都会踩同一个坑。

### 6.2 非阻塞：dist 是 tsc 产物，Node ESM 直接运行不兼容

`dist/*.js` 的相对导入不带 `.js` 扩展名（如 `./core/EditorCore`），Node ESM 直接 import 会 `ERR_MODULE_NOT_FOUND`。
浏览器/打包器（Vite）不受影响；若业务侧要在 Node 里跑单测，需要经 Vite 管道内联，或改 tsc 配置输出带扩展名 / 用 bundle 产物。

### 6.3 已确认可用

- `pnpm pack` 出的 tgz（含 `dist/integration/`）可直接 `file:` 安装；
- `createBlockEditor` + `DocumentCodec` 在知识库 10 类块 schema 上往返通过（auth-zero 侧 10 个单测）；
- `resolveImageSrc` + `kb-file:<fileId>` 协议满足“不把预签名 URL 写回文档”。

## 7. 编辑器侧处理结果（2026-12-02）

针对第 4、6 节的联动请求，编辑器侧已处理：

### 7.1 依赖版本错配（§6.1，已修复）

- `packages/editor/package.json` 中以下包统一为 `^2.27.2`：
  `extension-color`、`extension-font-family`、`extension-subscript`、`extension-superscript`、
  `extension-text-align`、`extension-text-style`、`extension-underline`。
- 新增直接依赖 `@tiptap/core@2.27.2`、`@tiptap/pm@2.27.2`，避免消费方自动解析到 v3。
- 根 `package.json` 增加 `pnpm.overrides` 锁定 `@tiptap/core` / `@tiptap/pm` 为 `2.27.2`，
  防止 monorepo 内再次被 v3 扩展带偏。
- 当前安装结果：`@tiptap/core`、`@tiptap/pm` 与上述 7 个扩展均为 `2.27.2`。

### 7.2 稳定发布产物（§4.2，已处理）

- 版本号已升到 `0.0.2`。
- 已执行 `pnpm --filter @block-editor/editor pack:release`，新产物：
  - `artifacts/npm/block-editor-editor-0.0.2.tgz`
  - `artifacts/lib/*`（CSS 已改为无 Preflight）
- auth-zero 侧可把 vendor 文件替换为 `block-editor-editor-0.0.2.tgz`；
  同时移除 §6.1 里的临时 `pnpm.overrides` 后重新安装验证。

### 7.3 自定义块扩展点（§4.1，已提供）

- `createBlockEditor` / `EditorCore` 新增 `extensions?: Extensions`，宿主可注入 `fileAttachment` 节点，
  内核不出现知识库字段。
- 用法示例见 `docs/usage/standalone-integration.md` 的「3.3 自定义块（附件、引用卡片等）」。
- 附件块从此可以进入编辑器正文，参与拖动/排序，并随 codec 往返，不再需要放在编辑器外。

### 7.4 能力裁剪（§4.3，部分提供）

- 工具栏：`uiConfig.toolbar.hiddenCommands` / `preset`。
- 模块：`layout.modules.{outline,commentPanel,...}.enabled = false`。
- 协作：`collaboration.enabled = false`（默认关闭）；接入 ws 时可用 `collaboration.providerOptions.params = { ticket }` 传短期鉴权参数（y-websocket 会拼到 URL 查询串）。
- 仍需注意：快捷键（如 Mod+B）目前没有统一 disable 列表；若知识库 schema 不存 marks，
  建议在宿主侧明确「接受降级」或后续补 schema，而不是在编辑器内核里做知识库特判。

### 7.5 Node ESM 兼容（§6.2，保持现状）

- `dist` 仍为 tsc 产物，相对导入不带 `.js` 扩展名，面向 Vite/浏览器打包器；
- 若 auth-zero 需要在 Node 单测里直接 import，请继续走 Vite 管道，或后续单独提供 bundle 入口。

### 7.6 块 id 归属（针对“飞书是后台生成”的讨论）

- 当前知识库 schema v1 的契约是**客户端生成**：`Block.java` 注释与 `BlockDocumentValidator`
  都是“缺省 id 由服务端补，已有 id 校验唯一后保留”，并没有服务端统一分配。
- 飞书模式确实是服务端分配 id，但那需要保存接口返回 `idMap`、客户端做临时 id → 正式 id 对齐，
  并同步迁移评论锚点/历史版本/协同广播；只改 `generateBlockId` 解决不了。
- 编辑器侧已做两件事：
  1. 默认生成器升级为 `b_` + ULID 风格 26 位（48-bit 时间 + 80-bit 随机，共 28 字符），
     并同时给列表项分配稳定 id；
  2. 提供 `editor.remapBlockIds(map)`，仅用于导入/迁移/非协同初始化；协同保存后不要回填 id。
- **协同场景结论**：Yjs 本地优先架构下应继续“创建端生成 + 服务端唯一性校验”，
  不要用保存后 `idMap` 回填；否则并发客户端会围绕临时 id 产生评论/引用/历史的二次同步问题。
- 编辑器已对 `y-sync$` 远端事务跳过 id 修复，避免多端对同一块重复分配、破坏收敛。
- 若未来必须后端发号，应改为“写入前租约/预分配”，而不是只改 `generateBlockId` 或保存后 remap。

### 7.7 ProseMirror 多版本修复（0.0.2 必带）

- 现象：列表项末尾回车后控制台报 `DecorationGroup.locals` / `DecorationGroup.eq`，
  编辑器 DOM 与模型不同步。
- 根因：`@tiptap/pm` 与扩展直接 import 的 `prosemirror-view/model` 解析到两个版本
  （1.44.0 vs 1.41.6），`Decoration` 的 `instanceof` 失效。
- 修复：`packages/editor/package.json` 锁定 `prosemirror-model@1.25.13`、
  `prosemirror-state@1.4.4`、`prosemirror-view@1.44.0`、`prosemirror-tables@1.8.5`，
  与 `@tiptap/pm@2.27.2` 实际依赖一致；根 overrides 同步锁定。
- auth-zero 侧请用 0.0.2 包重新安装；若还有其它 Tiptap 依赖，建议在
  `pnpm.overrides` 里保持同一组 ProseMirror 版本并执行 `pnpm dedupe`。

### 7.8 0.0.2 第三轮 standalone 冒烟（2026-06-03）

产物：`artifacts/npm/block-editor-editor-0.0.2.tgz`（11:56 包；12:06 最终包仅增加“下拉菜单内部滚动不触发 handle 重锚”的保护）。

环境：knowledge-manager standalone（Vite 5313）+ localStorage mock（`kb:doc-mock=1`）+ base mock（5399），auth-zero 源码未改。

| #   | 项目                           | 结果 | 实测                                                               |
| --- | ------------------------------ | ---- | ------------------------------------------------------------------ |
| 1   | 代码块首帧保存（含 `ts` 别名） | PASS | 静置 28.1s，`contentVersion=1`，`typescript/json/java/ts` 原样保留 |
| 2   | 单元格 handle 滚动             | PASS | 222 块 / 20 张 10 行表格，滚动 ±200px 后 centerError 0px           |
| 3   | 主 handle 滚动 / 容器 resize   | PASS | 滚动 +300px topOffset 1px；宽度 1440→1000 后 leftOffset 保持 -60px |
| 4   | 表格菜单                       | PASS | 7 项全部可点，无热区拦截；标题行 TH→TD，在下方添加插入空段落       |
| 5   | 图片工具条 / NodeView          | PASS | 对齐切换正常；NodeView created/removed 0 次（修复前单击 553 次）   |
| 6   | 5s 保存 / 刷新 / 只读          | PASS | version 1→2 仅 +1；刷新保持 2；只读不可输入、无 handle             |
| 7   | 控制台 / 保存状态              | PASS | 无 JS 错误，`已保存`                                               |

遗留产品语义：表格菜单“在下方添加”当前插入的是表格后的空段落，不是表格行；是否改文案或行为需产品确认。

### 7.9 G11 决策：有损降级 + 显式隐藏（2026-06-03）

结论：知识库 v2 不扩展 marks/任务列表/Callout/附件节点 schema；接入层采用**有损降级 + UI 显式隐藏**，避免“编辑器能输入、保存后丢失”的静默数据损坏。

| 能力                      | 知识库 schema      | 接入策略                                                      | UI                                      |
| ------------------------- | ------------------ | ------------------------------------------------------------- | --------------------------------------- |
| 加粗/斜体/删除线/行内代码 | 不支持独立 marks   | codec 转纯文本或保留可读标记                                  | 隐藏对应 toolbar/selection toolbar 命令 |
| 任务列表                  | 仅普通列表         | 转普通 bullet，勾选状态写成 `[x]`/`[ ]` 文本                  | 隐藏任务列表命令                        |
| Callout                   | 无 Callout 节点    | 降级为 blockquote，首行 `[!TYPE]` 保留语义                    | 隐藏 Callout 插入入口                   |
| 附件块                    | 当前 schema 无附件 | 继续在编辑器外渲染（现有方案）；如需正文内附件，必须扩 schema | 不注入附件 Node                         |

接入示例（隐藏不支持的格式命令）：

```ts
createBlockEditor({
  container,
  document,
  codec: knowledgeCodec,
  ui: {
    toolbar: {
      hiddenCommands: [
        'toggleBold',
        'toggleItalic',
        'toggleStrike',
        'toggleCode',
        'toggleTaskList',
      ],
    },
    selectionToolbar: {
      hiddenCommands: ['toggleBold', 'toggleItalic', 'toggleStrike', 'toggleCode'],
    },
  },
})
```

> 知识库真实文档的附件继续走现有外部附件区；在 schema 未扩展前不要把附件 Node 放进正文，否则保存会被 codec 丢弃。

G11 状态：决策已定；auth-zero 侧按此配置落地后即可关闭。

### 7.10 图片点击空白 / 保存报 `image.url 过长`（2026-06-03）

本地真实联调中复现并修复：

1. **图片空白、点不了**：`RichBlockEditor` 的 `imageUrls` 是异步预签名地址，但原实现只在首次文档变更时重挂内容，初始图片 URL 到达后没有刷新 `img.src`，图片节点 `src` 为空（浏览器回落成页面 URL），自然点不到。改为 `watch(imageUrls)` 时调用 `editor.refreshImageSources()`，只刷新图片展示地址，不重挂文档。
2. **保存失败**：知识库后端 `BlockDocumentValidator` 限制 `image.url ≤ 1024`；从 Word/Markdown 粘入的图片是 data URL 或 blob URL，超过上限直接 `第 N 个块 image.url 过长`。知识库侧保存前增加图片上传：
   - data/blob URL → 统一文件服务 `/file/upload` → 得到 `fileId`；
   - 正文块只持久化 `fileId`，清空超长 `url`；
   - 上传结果按 URL 缓存，避免每次自动保存重复上传。
3. **依赖版本**：本地 knowledge-manager 之前仍引用 `block-editor-editor-0.0.1.tgz`，缺少 0.0.2 的图片 NodeView `ignoreMutation` 修复；升级到 `0.0.2` 后点击图片不再重建 NodeView（实测 0 次）。

接入要求：

- 图片节点只存 `fileId` 或短 URL；data URL / 预签名 URL 不得写回正文；
- `imageUrls` 更新后必须调用 `refreshImageSources()`；
- 升级编辑器包后重启 knowledge-manager dev server，避免 Vite 预打包缓存仍用旧包。

### 7.11 Markdown/TXT 导入列表清洗（2026-06-03）

现象：从 Word/Markdown 导入的列表出现“空圆点”，并且每个编号项都显示 `1.`。

根因：

- 后端 `TextDocumentParser` 会把每个列表行拆成独立的 `bulleted_list` / `numbered_list` 块，空行列表项也会生成空块；
- 前端 codec 只合并**连续同类型**列表块，被普通段落或空列表块隔开后，每个编号列表都从 1 开始；
- 空列表块被原样渲染成空圆点。

本地 knowledge-manager 修复：

1. `toEditor` 过滤空列表项，不再生成空 `li`；
2. 编号列表在被单个段落隔开时继续编号（如“客户/客户经理”是上一步说明），遇到两个连续段落/标题/图片/表格/代码/引用/分割线时重置为 1；
3. 保留列表项各自 `blockId`，不影响保存回写。

修复后同一段导入内容从“空圆点 + 1./1./1.”变为连续编号、无空行列表。

> 后端解析器仍会把空列表项写进块数组；编辑器打开/保存后会被前端过滤。要彻底减少索引噪声，建议后续在 `TextDocumentParser` 跳过空列表项并重新导入。

### 7.12 DOCX 导入样式：块级对齐/粗体与标题识别（2026-06-03）

原 DOCX 导入只输出 paragraph，正文保留但标题、居中、加粗全部丢失；与粘贴/导出后的观感差异大。

本地 knowledge-manager/后端已扩展 **块级样式**（不引入行内富文本）：

- `Block` 新增 `align`（left/center/right/justify）与 `bold`/`italic`/`underline`；
- `DocxDocumentParser`：
  - 先清理 NBSP/零宽字符，跳过空段落；
  - 居中 + 加粗 + 字号 ≥ 18 的段落 → heading 1，并保留 center；
  - `一、二、三……` 或黑体段落 → heading 2；
  - 右对齐签名段落保留 `align=right`；
  - 整段加粗/斜体/下划线写入块级 marks；
- 前端 `knowledgeCodec` 把 `align` 映射到 `textAlign`，`bold/italic/underline` 映射到 text marks，保存时再还原为块级字段。

已知边界：混合行内格式（同一段内只有几个词加粗）仍会降级为整段统一格式；需要完整保留时应扩展 `runs/marks` schema。

> 已导入的旧文档不会自动回填样式，需要**重新导入原件**；新导入文档生效。

### 7.13 文档树行样式（2026-06-03）

现象：树行 hover/选中区域只覆盖文字宽度，右侧“更多”按钮紧跟标题，而不是对齐到行尾；筛选/展开后行宽不一致。

根因：`DocTree.vue` 的 `.doc-tree__row` 是 flex item，但未设置 `width: 100%`，宽度由内容撑开；父级 `.el-tree-node__content` 虽然是全宽，背景/操作区却按行宽计算。

修复：

```css
.doc-tree__row {
  width: 100%;
  box-sizing: border-box;
}
```

效果：hover/选中背景覆盖整行，“更多”按钮固定在行尾，标题超长时省略号在可用宽度内生效；层级缩进不变。

### 7.14 表格插入尺寸选择器（2026-06-03）

现象：工具栏/斜杠命令插入表格固定 3×3、无表头、没有飞书式尺寸选择。

修复：

- 新增飞书风格 `openTableInsertPicker`：光标附近弹出 8×10 网格，hover 实时显示 `列 × 行`，点击后按所选尺寸插入；
- 默认第一行 `tableHeader`，并在表格后自动补一个空段落；
- 工具栏“插入表格”、斜杠命令、block handle 插入菜单统一走该选择器；
- block handle 插入时替换当前空块，避免表格嵌在空段落里。

验证：H4.18 选择 3×4 后，表格 4 行、首行 3 个表头；e2e 59/59。

### 7.15 表格行/列插入：点不到加号、光标乱飞（2026-06-03）

现象：表格边缘的 + 按钮看起来在，却点不到；即使插入成功，光标会跳到首格。

根因：

1. 插入按钮挂在 `pointer-events: none` 的 overlay 层里，按钮自身没有恢复 `pointer-events: auto`，点击穿透到编辑器，表现为"点不到 + 光标乱动"；
2. 轴热区覆盖边界后，插入点触发优先级判断过早返回，必须精准命中 6px 圆点；
3. 插入逻辑先把选区强制设到“整行/整列第一格”再执行命令，导致光标跳首格。

修复：

- `.be-table-insert-control { pointer-events: auto; }`；圆点增加 14px 命中热区；
- 指针移向 + 按钮时保持 affordance 存活；轴热区靠近网格线时优先显示插入点；
- 插入时先记录原选区，在临时 state 上执行 addRow/addColumn，再把原选区映射回新文档；不再跳到首格。

验证：H4.19 行插入、H4.20 列插入，行/列数 +1 且选区单元格文本保持不变；e2e 61/61。

### 7.16 表格 chrome 降噪：飞书式“只在边缘出现”（2026-06-03）

原表格 hover 时会在所有行列边界绘制灰色圆点和蓝色轴条，即使不操作也一直存在，视觉噪声大且让 + 按钮/行列热区互相遮挡。

本轮先做交互降噪（保留现有 overlay 架构）：

- 隐藏所有边界圆点，插入行/列统一由边缘 hover 出现的 + 按钮承担；
- 行列轴热区默认透明，仅 hover/选中时高亮；
- - 按钮自身 `pointer-events: auto`，并保持按钮附近 affordance 存活；
- 插入行/列后保留原选区，不再跳首格；
- 保留表格块 handle 与单元格 handle 的优先级逻辑。

验证：H4.19/H4.20；表格 hover 视觉只出现当前边缘的加号和插入线，不再满表圆点/蓝条。

> 2026-12-03 更新：表格边缘 chrome 已全量重写为 `.be-table-chrome*` 单一实现（`table-interaction` 扩展），旧的 `.be-table-insert-control / .be-table-insert-dot / .be-table-axis-zone / .be-table-trigger-layer` 已从代码与样式中删除；以上小节仅作历史排障记录，新实现见 `docs/developer/table-interaction-rewrite.md`。

> 后续如果继续追求飞书完整交互，建议把表格 chrome 抽成独立 `TableInteractionController` 状态机（hover/axis/insert/selection 四态），而不是继续在 `block-handle.ts` 里叠逻辑。

### 7.17 表格视觉对齐飞书（2026-06-03）

参考飞书文档里的表格：

- 单元格 padding 8px、列宽约 100px、行高约 41px；
- 表头默认不铺底色；
- 1px 浅灰网格线，外框更轻；
- 不存在常驻的行列圆点/蓝色轴条，操作控件只在 hover 边缘出现。

本地样式调整：

```css
.ProseMirror td,
.ProseMirror th {
  min-width: 100px;
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--border-color) 78%, var(--paper-bg));
}
.ProseMirror th {
  background: transparent;
}
```

同时隐藏常驻插入圆点、轴热区默认透明，只保留边缘 + 按钮。

### 7.18 表格首列点击被整块框选拦截（2026-06-03）

`BlockMultiSelect` 的框选起始带覆盖正文左侧 56px。表格变窄后（单列 100px），首列表格单元格正好落在起始带内，点击首列会被当成 marquee 框选，编辑器失去焦点、光标跳到文首。

修复：`handleMouseDown` 遇到 `target.closest('table')` 直接返回，表格内容优先进入单元格编辑。H2.3/H2.21 重新通过。

### 7.19 表格完全按飞书视觉参数落地（2026-06-03）

参考飞书文档 `table` 的 computed style：

| 项           | 飞书实测                                                          | 本地实现      |
| ------------ | ----------------------------------------------------------------- | ------------- |
| 列宽         | 100px                                                             | 100px         |
| 行高         | 41px                                                              | 41px          |
| cell padding | 8px                                                               | 8px           |
| 字号 / 行高  | 12px / 21.6px                                                     | 12px / 21.6px |
| 边框         | 上/右/下 1px `#dee0e3`，左 0                                      | 同            |
| 外框         | 无                                                                | 无            |
| 表头底色     | 透明                                                              | 透明          |
| 布局         | table-layout: fixed; border-collapse: separate; border-spacing: 0 | 同            |

深色主题单独覆盖边框色 `#3a3d42`。表格宽度不再强制 100%，按 100px × 列数展开。

### 7.20 本地 dev 仍显示旧表格/旧 dots 的原因（2026-06-03）

本轮多次更新 `@block-editor/editor` 后，本地页面仍可能看到旧版表格圆点/旧样式。原因是 knowledge-manager 的 Vite 预打包缓存（`.output/.vite` / `node_modules/.vite`）仍引用旧包，即使 `pnpm install --force` 更新了 node_modules。

处理：

```bash
rm -rf micro-apps/knowledge-manager/.output/.vite \
       micro-apps/knowledge-manager/node_modules/.vite
# 重启 knowledge-manager dev
```

重启后表格 CSS/交互才会真正使用新包。排查时先确认页面加载的 `@block-editor/editor/dist/style.css` 中已有最新规则（例如 `.be-table-chrome__band { display: none }`）。
