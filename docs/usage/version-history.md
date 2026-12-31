# 使用文档：历史版本浏览能力（外部数据源）

> 面向“服务端历史版本”或“自定义存储”的接入方。
> 编辑器只提供能力与默认 UI，不持有历史数据；列表、权限、恢复接口由宿主注入。

## 1. 能力分层

```text
宿主 Adapter（REST / 本地快照 / 其他存储）
        │ list / load / current / create / restore
        ▼
VersionHistoryController（纯状态机，不依赖 EditorCore / DOM）
        │ state + actions
        ├──▶ VersionHistoryView（默认 UI：列表 + 预览/对比 + footer）
        └──▶ 宿主自定义 renderer（Vue / React / 原生 DOM 均可）
```

- `VersionHistorySource`：宿主实现的数据源；
- `VersionHistoryController`：分页、选中、详情、diff、恢复/创建状态，异步竞态由内部 token 处理；
- `VersionHistoryView`：默认渲染器，可整体替换或用 slots 局部替换；
- `createLocalVersionHistorySource`：把编辑器内置本地快照适配成 source，可选。

## 2. 最小接入

```ts
import {
  VersionHistoryController,
  VersionHistoryView,
  type VersionHistorySource,
} from '@block-editor/editor'
import '@block-editor/editor/style.css'

interface Doc {
  blocks: Array<{ id: string; text: string }>
}

const source: VersionHistorySource<Doc> = {
  async list({ page, pageSize }) {
    const response = await fetch(`/api/docs/1/versions?page=${page}&size=${pageSize}`)
    const data = await response.json()
    return {
      items: data.items.map((item: any) => ({
        id: String(item.versionNo),
        versionNo: item.versionNo,
        label: item.label,
        source: item.source, // AUTO / MANUAL / RESTORE / IMPORT / COLLAB
        authorName: item.createdByName,
        createdAt: item.createdAt,
        charCount: item.charCount,
      })),
      total: data.total,
    }
  },
  async load(entry) {
    const response = await fetch(`/api/docs/1/versions/${entry.versionNo}`)
    return (await response.json()).content
  },
  async current() {
    return currentDocument
  },
  async restore(entry) {
    await fetch(`/api/docs/1/versions/${entry.versionNo}/restore`, { method: 'POST' })
  },
  async create(label) {
    await fetch('/api/docs/1/versions', {
      method: 'POST',
      body: JSON.stringify({ label }),
    })
  },
}

const controller = new VersionHistoryController<Doc>({
  source,
  canRestore: () => canEdit,
  canCreate: () => canEdit,
  diff: (version, current) => diffBlocks(version, current),
  onRestored: async () => {
    await reloadDocument()
    closeDrawer()
  },
  onCreated: () => toast('已保存版本'),
})

const view = new VersionHistoryView<Doc>({
  container: drawerBodyElement,
  controller,
  showHeader: false, // 抽屉自己的标题栏
  renderPreview: (host, content) => renderDocPreview(host, content),
  promptCreateLabel: async () => {
    const value = await prompt('版本名称')
    return value === null ? null : value
  },
  confirmRestore: async (entry) => confirm(`恢复版本 V${entry.versionNo}？`),
})

await controller.load(1)
// 关闭时
view.destroy()
controller.destroy()
```

## 3. versionHistory 只读接口

- `state`: `status / entries / total / page / hasMore / loadingMore / selectedId / content / contentStatus / mode / diffRows / diffCounts / restoring / creating / error`
- `load(page?)`：加载并默认选中第一条；
- `loadMore()`：追加下一页；
- `select(entryId, { force? })`：读取版本内容；
- `setMode('preview' | 'diff')`：切换到对比，按需加载 `source.current()`；
- `create(label?)` / `restore()`：调用 source，成功后重新加载并默认选中最新一条；
- `subscribe(listener)`：立即回调一次，返回取消函数；
- `destroy()`：取消在途结果，之后不再通知。

权限：

- `canCreate` / `canRestore` 支持布尔或函数，宿主可动态判断；
- `supportsCreate` / `supportsRestore` 表示 source 是否提供对应方法；
- `canDiff` 需要同时提供 `diff` 和 `source.current()`。

## 4. 默认 View 的可替换点

- `renderPreview(host, content)`：版本正文只读渲染，由宿主决定；
  - 用编辑器 schema 只读渲染：`instance.renderDocumentPreview(host, document)`（codec → Tiptap JSON → schema 序列化；图片输出为 figure + 图注，不挂编辑控件；HTML 字符串也支持）；
  - 或使用业务自己的块渲染器；
- `promptCreateLabel()`：手动存版本的命名提示，返回 `null` 取消；
- `confirmRestore(entry)`：恢复前确认；
- `slots.header / listItem / preview / diff / empty / footerExtra`：局部替换；
- 完全不用默认 View：直接订阅 `controller`，用 Vue/React/原生渲染。

## 5. 关闭内置本地历史 / 隔离 storageKey

服务端历史场景建议关闭编辑器内置本地快照，避免同一 pathname 下多文档串数据：

```ts
createBlockEditor({
  container,
  document,
  codec,
  versionHistory: { enabled: false },
})
```

如果是单机多文档，也可以按文档 id 隔离：

```ts
createBlockEditor({
  versionHistory: { storageKey: `kb-doc-${docId}` },
})
```

> 0.0.7 起，默认工具栏的“版本历史”入口已移除（本地历史面板问题较多，暂时下线）。`versionHistory` 本地快照能力与 `VersionHistoryController` / `VersionHistoryView` 外部历史能力仍保留；宿主如需历史 UI，请使用 `version-history` 文档中的外部 source 接入方式。`hiddenItems: ['version-history']` 仍可保留作兼容，但不再是必需项。

## 6. 编辑器 schema 只读预览

```ts
const instance = createBlockEditor({ container, document, codec, resolveImageSrc })

// 任意时刻把某个外部文档渲染到宿主容器；不写回 live editor，不触发 onChange
instance.renderDocumentPreview(previewHost, versionDocument)
```

实现位置：`packages/editor/src/integration/document-preview.ts`。顶层节点逐个按编辑器 schema 序列化；`image` 节点按 ImageEnhanced 的 figure 结构输出（`resolveImageSrc` 解析地址、图注、对齐），不包含 resize/align 控件。未提供 codec 时 `renderDocumentPreview` 会抛错；schema 无法解析的 JSON 会清空目标容器。

## 7. 本地快照作为 source

```ts
import { createLocalVersionHistorySource } from '@block-editor/editor'

const source = createLocalVersionHistorySource(instance.core.versionHistory)
```

`list` 按快照倒序分页，`load` 返回快照 JSONContent，`current` 返回当前正文，`create/restore` 直接操作本地 manager。

## 8. 验证

```bash
pnpm --filter @block-editor/editor exec vitest run src/version-history
pnpm --filter @block-editor/editor exec tsc --noEmit
```

覆盖点：分页/空态/错误、选中竞态、diff 截断与计数、恢复/创建权限与失败、槽位与自定义渲染、destroy 清理、本地 source 映射。
