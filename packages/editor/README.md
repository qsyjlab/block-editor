# @block-editor/editor

企业文档编辑器核心包。

## 交付形态

### 1. npm 包模式

适合长期依赖管理、版本升级与类型提示：

```bash
pnpm add @block-editor/editor
```

样式需要单独引入：

```ts
import '@block-editor/editor/dist/style.css'
```

### 2. lib bundle 模式

适合需要直接分发构建产物的场景。执行：

```bash
pnpm --filter @block-editor/editor build:lib
```

产物输出到：

- `packages/editor/bundle/block-editor.es.js`
- `packages/editor/bundle/block-editor.umd.js`
- `packages/editor/bundle/block-editor.css`

### 3. 发布前产物汇总

执行：

```bash
pnpm --filter @block-editor/editor pack:release
```

会生成：

- `artifacts/lib/*`
- `artifacts/npm/*.tgz`
- `artifacts/manifest.json`

## 独立接入

推荐用 `createBlockEditor` 一步挂载：

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const editor = createBlockEditor({
  container: document.querySelector('#app')!,
  content: '<p>Hello</p>',
  editable: true,
  ui: { layout: { preset: 'default' } },
})

editor.setEditable(false) // 只读
editor.destroy()
```

外部业务文档（知识库块、CMS 块）通过 `DocumentCodec` 双向映射，编辑器内核不包含业务字段：

```ts
import { createBlockEditor, defineDocumentCodec } from '@block-editor/editor'

const codec = defineDocumentCodec<MyDocument>({
  toEditor: (doc) => ({ type: 'doc', content: [] }),
  fromEditor: (json) => ({ version: 1, blocks: [] }),
})

const editor = createBlockEditor({ container, document, codec })
editor.getDocument()
```

表级菜单的“同步块/分享/保存为模板”通过 `onBlockAction` 交给宿主：

```ts
createBlockEditor({
  container,
  document,
  codec,
  onBlockAction: ({ action, blockId, node }) => {
    // action: 'sync' | 'share' | 'saveAsTemplate'
  },
})
```

## 样式隔离

- 发布 CSS 不包含 Tailwind Preflight，不会 reset 宿主全局样式；
- 设计变量只作用于 `.be-editor-root` 与 `#be-ui-layer-root`，可在根节点覆盖主题变量；
- npm 包引入 `@block-editor/editor/style.css`，lib 模式引入 `block-editor.css`。

更多说明见仓库文档 `docs/usage/standalone-integration.md`。
