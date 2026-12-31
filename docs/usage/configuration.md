# 使用文档：核心配置

## EditorCore

`EditorCore` 负责编辑能力与扩展能力初始化，常用配置：

- `element`：编辑器 DOM。
- `content`：初始内容。
- `i18n`：语言配置（`zh-CN` / `en-US` 或词条对象）。
- `uiConfig`：操作栏配置。
- `collaboration`：协作配置（room/user/ws）。
- `editable`：是否可编辑，默认 `true`；运行期用 `core.setEditable()` 切换。
- `blockIds`：顶层块自动补齐 `blockId`（`true` 或自定义生成器），默认关闭。
- `resolveImageSrc`：图片展示地址解析，不写回文档。

## createBlockEditor（推荐）

`createBlockEditor` 在 `EditorCore + EditorUIRenderer` 上封装了生命周期、只读态、
外部文档编解码与资源地址刷新：

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const editor = createBlockEditor({
  container,
  document,
  codec,
  editable: true,
  ui: { theme: 'light', layout: { preset: 'default' } },
  resolveImageSrc: (src) => assetUrls.get(src) || src,
  onChange: ({ document }) => save(document),
})

editor.refreshImageSources()
editor.destroy()
```

完整契约见 [独立发布与外部文档接入](/usage/standalone-integration)。

## EditorUIRenderer

`EditorUIRenderer` 负责 UI 布局、模块挂载与主题：

- `toolbarMode`: `"top" | "inline"`
- `theme`: `"light" | "dark" | "auto"`
- `embedded`: `boolean`，嵌入宿主页面模式：去掉 `.editor-container` 的纸面背景/阴影/40px 内边距与宽度约束，滚动与正文列宽交给宿主（知识库文档页使用）
- `stickyToolbar`: `boolean`，工具栏在宿主滚动容器内吸顶（通常与 `embedded` 搭配；宿主给滚动容器加 `data-be-scroll-container="true"`）
- `commentPanelDefaultVisible`: `boolean`
- `readonly`: `boolean`，只读展示；运行期可用 `renderer.setReadonly()` 切换
- `layout`: 推荐单入口（`preset / builder / regions / modules / plugins`）
- `layoutBuilder`: 自定义布局构造函数
- `layoutSchema`: 模块区域与可见性配置
- `plugins`: 可插拔模块（当前支持 `outline` / `commentPanel`）

示例：

```ts
new EditorUIRenderer(core, container, {
  toolbarMode: 'top', // 旧字段依然兼容
  theme: 'dark',
  commentPanelDefaultVisible: true,
  layout: {
    preset: 'editor-outline-comment',
    regions: {
      outline: { width: 240 },
      comment: { width: 320 },
    },
  },
})
```

如果你要把评论/大纲外置到业务 UI，请看：

- `/usage/pluginized-modules`

常用外部 API（`EditorUIRenderer` 实例）：

- `getCommentPanelController()`：`open/close/toggle/setVisible/focusThread/createFromSelection`
- `getOutlineData()` / `onOutlineDataChange()`
- `getCommentThreads()` / `onCommentDataChange()`

## 嵌入模式（embedded）

宿主页面自己控制文档列宽、页面滚动和外边距时使用：

```ts
createBlockEditor({
  container,
  document,
  codec,
  ui: { embedded: true },
})
```

效果：

- `.editor-scroll-area` 的 `padding` 归零、`overflow: visible`、高度自适应；
- `.editor-container` 透明、无阴影、`padding: 0`、宽度 100%；
- `.ProseMirror` 宽度 100%、最小高度 160px（可用 `--be-embedded-min-height` 覆盖）、顶部留 12px（`--be-embedded-padding-top`）。

知识库的标题/元信息/大纲/页面滚动仍由业务页面负责。

### 吸顶工具栏与宿主滚动

宿主页面滚动时，需要显式开启 `stickyToolbar` 并标记滚动容器：

```html
<div class="doc-scroll" data-be-scroll-container="true">
  <div class="doc-inner">
    <div ref="editorHost" />
  </div>
</div>
```

```ts
createBlockEditor({
  container: editorHost,
  document,
  codec,
  ui: { embedded: true, stickyToolbar: true },
})
```

- `.toolbar` 在最近的祖先滚动容器内 `position: sticky; top: var(--be-sticky-toolbar-top, 0px)`；
- 查找替换面板会解析 `[data-be-scroll-container="true"]`（未标记时在 `embedded` 模式下自动向上找滚动祖先），打开时定位在工具栏下方，滚动时随工具栏保持可见；
- 查找/替换输入框在按 Enter 或点按钮时保持焦点，不再被编辑器抢走；
- 若宿主有固定顶栏，可用 `--be-sticky-toolbar-top` 调整吸顶偏移。

## 主题建议

推荐所有业务样式只使用主题 token，不直接硬编码颜色。  
如果你新增弹层，优先挂到 `overlayContainer`，避免暗黑模式变量失效。

## 弹层挂载约定（Overlay 分组）

编辑器内部已统一提供 `ui-layer-root` 分组容器（`tooltip/dropdown/modal/overlay`）。  
业务侧如果新增自定义弹层，建议同样复用 `resolveUILayerHost`，避免直接散落挂到 `body`。

## i18n fallback 约定

工具栏弹层（插入链接/插入图片/历史记录面板）在未显式传入词条时，统一使用 `en-US` 作为组件级 fallback。  
业务侧只要给 `EditorCore` 传 `i18n: "zh-CN" | "en-US" | Partial<EditorI18n>`，对话框会自动覆盖为业务语言。
