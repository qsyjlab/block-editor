# 使用文档：产物包接入

这一页专门说明编辑器的三种交付方式怎么使用：

- `npm 包模式`
- `本地 tgz 包模式`
- `lib bundle 模式`

如果你只是自己在仓库里开发，直接看 [快速开始](/usage/getting-started) 就够了。  
如果你要把编辑器交给另一个项目接入，这一页是最合适的。

## 1. npm 包模式

这是长期维护的推荐方式。打包后发布为标准 npm 包，业务项目通过版本号安装。

安装：

```bash
pnpm add @block-editor/editor
```

使用（推荐一步式挂载）：

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const editor = createBlockEditor({
  container: document.querySelector('#app')!,
  content: '<p>Hello</p>',
  i18n: 'zh-CN',
  editable: true,
})

// 卸载
editor.destroy()
```

需要自定义布局时，仍可手动组合底层 API：

```ts
import { EditorCore, EditorUIRenderer } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const core = new EditorCore({
  element: document.createElement('div'),
  i18n: 'zh-CN',
})

new EditorUIRenderer(core, document.querySelector('#app')!, {
  toolbarMode: 'top',
  theme: 'auto',
})
```

适合场景：

- 需要版本管理
- 需要类型提示
- 需要持续升级和回滚

## 2. 本地 tgz 包模式

这是不发 registry 的情况下，最适合内网/灰度的方式。  
本质上它还是 npm 包，只是把 `pack` 出来的 tarball 直接给业务方安装。

先产出：

```bash
pnpm --filter @block-editor/editor pack:release
```

再在业务项目里安装 tarball：

```bash
pnpm add ./artifacts/npm/block-editor-editor-0.0.2.tgz
```

使用方式和 npm 包完全一致：

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'
```

适合场景：

- 内部预发
- 不想走公网 registry
- 只想先验证一个版本

## 3. lib bundle 模式

这是直接拿构建产物接入的方式，适合：

- 某些项目不想依赖包管理器发布流程
- 需要快速把 bundle 丢到别的仓库
- 需要拿到 `ES` / `UMD` / `CSS` 三类产物

产物目录：

- `packages/editor/bundle/`
- 或发布汇总目录 `artifacts/lib/`

其中：

- `block-editor.es.js`：ES 模式入口
- `block-editor.umd.js`：浏览器直引入口
- `block-editor.css`：样式文件
- `types/`：类型目录

### 3.1 ESM 接入

```ts
import { EditorCore, EditorUIRenderer } from './block-editor.es.js'
import './block-editor.css'
```

### 3.2 浏览器 script 接入

```html
<link rel="stylesheet" href="./block-editor.css" />
<script src="./block-editor.umd.js"></script>
<script>
  const { EditorCore, EditorUIRenderer } = window.BlockEditor
</script>
```

适合场景：

- 纯静态页面
- 旧项目里临时接入
- 需要脱离 npm 依赖链路

## 4. 样式与隔离约定

发布产物的 CSS（npm 的 `style.css` 与 lib 的 `block-editor.css`）遵循：

1. 不包含 Tailwind Preflight，不会 reset 宿主全局样式；
2. 设计变量只作用于 `.be-editor-root` 与 `#be-ui-layer-root`；
3. 业务可以在编辑器根节点覆盖 `--primary-color`、`--paper-bg` 等变量做主题适配。

如果需要把编辑器嵌入已有设计系统、接入外部块模型或做只读展示，请看：

- [独立发布与外部文档接入](/usage/standalone-integration)

## 5. 发布清单

执行 `pnpm --filter @block-editor/editor pack:release` 后，会同时得到：

- `artifacts/npm/block-editor-editor-0.0.2.tgz`：给 npm / tarball 安装
- `artifacts/lib/`：给直拷贝或 CDN 分发
- `artifacts/manifest.json`：给 CI 或发布平台识别产物信息

## 6. 选型建议

1. 长期项目优先用 `npm 包模式`
2. 内网灰度或临时发版优先用 `tgz 模式`
3. 必须直接拷贝产物时再用 `lib bundle 模式`
