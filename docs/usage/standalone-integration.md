# 使用文档：独立发布与外部文档接入

本页面向「把编辑器作为独立包接入另一个业务系统」的场景，例如：

- 知识库文档中心（auth-zero `knowledge-manager`）
- CMS 文章正文
- 工单/合同等结构化文档

核心原则：**业务文档模型不进编辑器内核**。  
编辑器只负责 Tiptap 文档与 UI，业务模型通过 `DocumentCodec` 在宿主侧完成双向映射。

## 1. 交付形态

三种方式都可独立使用，详见 [产物包接入](/usage/release-artifacts)：

```bash
# npm / tgz
pnpm add @block-editor/editor

# 本地打包
pnpm --filter @block-editor/editor pack:release
```

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'
```

### 1.1 样式隔离

从 `0.0.2` 起，发布产物做了两处隔离：

1. **不包含 Tailwind Preflight**：不会重置宿主应用的 `margin/padding/box-sizing/字体`。
2. **设计变量只作用于编辑器根节点**：`.be-editor-root` 与 `#be-ui-layer-root`，
   不再写全局 `:root`。

因此：

- 宿主可以在 `.be-editor-root` 上覆盖 `--primary-color`、`--paper-bg` 等变量做品牌适配；
- 不会反过来污染宿主的同名变量；
- 弹层（tooltip/dropdown/modal）统一挂在 `#be-ui-layer-root`，同样继承编辑器主题变量。

> 注意：`dev` 脚本为了 Playground 方便仍使用带 Preflight 的 `tailwind.css`，  
> 发布构建使用 `library.css`，两者行为不同，验收请以发布产物为准。

## 2. 一步式挂载：`createBlockEditor`

手动组合 `EditorCore + EditorUIRenderer` 仍然可用，但业务接入推荐 `createBlockEditor`：

```ts
import { createBlockEditor } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const editor = createBlockEditor({
  container: document.querySelector('#editor')!,
  content: '<p>Hello</p>',
  editable: true,
  i18n: 'zh-CN',
  ui: {
    theme: 'light',
    layout: { preset: 'default' },
  },
  onChange: ({ json }) => {
    console.log('editor json', json)
  },
})

// 卸载
editor.destroy()
```

常用参数：

| 参数                 | 说明                                                     |
| -------------------- | -------------------------------------------------------- |
| `container`          | 编辑器挂载容器；UI 模式会清空容器内部                    |
| `content`            | Tiptap JSON / HTML 初始内容                              |
| `document` + `codec` | 外部文档模式，见下一节                                   |
| `editable`           | 是否可编辑，运行期用 `setEditable()` 切换                |
| `blockIds`           | 顶层块自动补齐稳定 `blockId`，默认 `true`                |
| `resolveImageSrc`    | 图片展示地址解析（例如 fileId → 预签名 URL），不写回文档 |
| `ui`                 | `false` 为 Headless；对象透传 `EditorUIRendererOptions`  |
| `onChange`           | 文档变化，带 `json` 与 `document`（配置 codec 时）       |
| `onBlockAction`      | 表级菜单宿主动作：`sync` / `share` / `saveAsTemplate`    |
| `onError`            | 编解码失败时上报，避免打断输入                           |

### 2.1 表级菜单宿主动作

表格左侧 handle 的五组菜单里，“同步块 / 分享 / 保存为模板”属于宿主能力，编辑器只负责发出事件：

```ts
const editor = createBlockEditor({
  container,
  content,
  onBlockAction: ({ action, blockId, node }) => {
    if (action === 'sync') {
      // 创建/绑定同步块
    } else if (action === 'saveAsTemplate') {
      // 把 node（table JSON）保存到模板服务
    } else if (action === 'share') {
      // 自定义分享面板
    }
  },
})
```

未提供 `onBlockAction` 时：

- `sync`：降级为复制块链接；
- `saveAsTemplate`：降级为把表格 JSON 复制到剪贴板；
- `share`：优先 Web Share API，失败降级复制块链接。

“缩进”是编辑器展示态属性（`table.attrs.indent`，0–4），会写入 DOM `data-indent` 与 `margin-left`；知识库 codec 目前不持久化该属性，刷新后回到 0。

实例 API：

```ts
editor.getJSON() // Tiptap JSON
editor.getHTML()
editor.getDocument() // 外部文档（需 codec）
editor.setContent(content)
editor.setDocument(doc) // 外部文档写入
editor.setEditable(false) // 只读
editor.ensureBlockIds()
editor.refreshImageSources()
editor.focus('end')
editor.destroy()

const off = editor.on('change', ({ json, document }) => {})
const offSelection = editor.on('selectionChange', (tiptapEditor) => {})
```

### 2.1 只读态

`editable: false` 会同时：

- 关闭 ProseMirror 编辑能力；
- 隐藏顶部工具栏；
- 关闭 block handle / 表格热区 / 图片尺寸与对齐控件。

宿主权限变化时直接调用：

```ts
editor.setEditable(canEdit)
```

## 3. 外部文档编解码：`DocumentCodec`

```ts
import { defineDocumentCodec } from '@block-editor/editor'
import type { JSONContent } from '@block-editor/editor'

interface KnowledgeDocument {
  version: 1
  blocks: KnowledgeBlock[]
}

const codec = defineDocumentCodec<KnowledgeDocument>({
  name: 'knowledge-blocks-v1',
  toEditor(document) {
    return {
      type: 'doc',
      content: document.blocks.map(blockToEditorNode),
    }
  },
  fromEditor(document: JSONContent) {
    return {
      version: 1,
      blocks: (document.content || []).map(editorNodeToBlock),
    }
  },
})
```

约束：

- `toEditor` 必须返回 Tiptap 文档（`{ type: 'doc', content: [...] }`）或 HTML 字符串；
- `fromEditor` 必须是同步纯函数，不依赖编辑器实例；
- 编码/解码错误应尽量在 codec 内兜底，`createBlockEditor` 会捕获并通过 `onError` 上报，不会中断输入。

### 3.1 知识库块模型映射示例

auth-zero 知识库 v2 的 `blocks` schema 是「扁平块 + 纯文本」，属于有损映射：
Tiptap 的 marks（加粗/颜色等）无法表达，需在宿主侧隐藏或接受降级。

```ts
function blockToEditorNode(block: KnowledgeBlock): JSONContent {
  switch (block.type) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: block.level ?? 1, blockId: block.id },
        content: textContent(block.text),
      }
    case 'bulleted_list':
      return {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            attrs: { blockId: block.id },
            content: [{ type: 'paragraph', content: textContent(block.text) }],
          },
        ],
      }
    case 'code':
      return {
        type: 'codeBlock',
        attrs: { language: block.language || 'text', blockId: block.id },
        content: block.text ? [{ type: 'text', text: block.text }] : undefined,
      }
    case 'image':
      return {
        type: 'image',
        attrs: {
          src: block.fileId || block.url || '',
          caption: block.caption || '',
          blockId: block.id,
        },
      }
    case 'divider':
      return { type: 'horizontalRule', attrs: { blockId: block.id } }
    default:
      return {
        type: 'paragraph',
        attrs: { blockId: block.id },
        content: textContent(block.text || ''),
      }
  }
}
```

反向映射时注意三件事：

1. **列表要摊平**：知识库一个 `bulleted_list` 块对应编辑器里 `bulletList > listItem` 的一项；
2. **`heading` 只保留 1–3 级**：编辑器支持更多级别，但 schema 不接收；
3. **块 id 优先取节点 `blockId`**：新建块由编辑器自动生成，宿主不要重新编号。

完整可运行示例见 Playground：

- 页面：`apps/playground/src/scenes/pages/ExternalDocumentScenePage.vue`
- codec：`apps/playground/src/scenes/external-document/cmsCodec.ts`

### 3.2 已知不可表达能力

知识库 v2 schema 不包含以下内容，接入时需要产品侧决策：

| 编辑器能力          | 建议策略                                                   |
| ------------------- | ---------------------------------------------------------- |
| 加粗/斜体/颜色/字号 | 隐藏对应工具栏项，或接受保存后丢失                         |
| 4–6 级标题          | schema 侧扩展，或导出时降级到 3 级                         |
| 任务列表            | 映射成 `- [x]` 文本，或扩展 schema                         |
| Callout             | 映射成引用块，或扩展 schema                                |
| 附件块              | 建议保留在宿主侧、不进入编辑器正文；否则会被映射为普通段落 |
| 表格单元格内 marks  | 只保留纯文本                                               |

> 原则：**不要为了兼容某个 schema 改编辑器内核**。  
> 先在宿主 codec 中明确降级策略，再决定是否扩展业务 schema。

### 3.3 自定义块（附件、引用卡片等）

知识库的 `attachment`、CMS 的商品卡等属于宿主私有块。内核不内置这些节点，
通过 `extensions` 注入 Tiptap 节点，并让 codec 认识它即可：

```ts
import { Node, mergeAttributes } from '@tiptap/core'

const FileAttachment = Node.create({
  name: 'fileAttachment',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      blockId: { default: null },
      fileId: { default: '' },
      fileName: { default: '' },
      fileSize: { default: 0 },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-file-attachment]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-file-attachment': 'true' })]
  },
  // 建议补 addNodeView()，渲染可点击的只读附件卡片
})

const editor = createBlockEditor({
  container,
  document,
  codec,
  extensions: [FileAttachment],
})
```

codec 中：

```ts
// 外部 -> 编辑器
{ type: 'fileAttachment', attrs: { blockId: block.id, fileId: block.fileId, fileName: block.fileName, fileSize: block.fileSize } }

// 编辑器 -> 外部
if (node.type === 'fileAttachment') {
  return { id: node.attrs.blockId, type: 'attachment', ...node.attrs }
}
```

这样附件块可以参与编辑、拖动与排序，且不需要改编辑器内核。

### 3.4 块 id 归属：客户端生成还是服务端分配

这两种模式都可行，关键是**不要混着用**：

```text
A. 客户端生成（默认）
   编辑器创建块 -> 生成 b_ + ULID -> 保存时原样提交
   服务端只做“块 id 非空、文档内唯一、长度合法”校验

B. 服务端分配（飞书式）
   编辑器创建块 -> 先用 tmp_ 临时 id -> 保存
   -> 服务端返回 canonical id 映射 { tmp_xxx: "123456" }
   -> 客户端调用 editor.remapBlockIds(map) 原子替换
```

当前 `createBlockEditor` 默认采用 A：

- 默认生成器是 `b_` + 26 位 Crockford Base32（48-bit 时间 + 80-bit 随机），
  同一毫秒多客户端并发生成也基本不会碰撞；
- 顶层块与列表项（`listItem`/`taskItem`）都会分配 id，列表项重排不会因下标变化而改 id；
- 服务端仍须校验同一文档内 id 唯一；
- 适合离线编辑、多人协同草稿、快速保存。

如果业务要求像飞书一样由后台统一分配 id：

1. 后端保存接口需要接受临时 id，并返回 `idMap`；
2. 客户端在保存成功后调用：

```ts
const saved = await saveDocument(editor.getDocument())
if (saved.idMap) editor.remapBlockIds(saved.idMap)
```

3. 评论锚点、外链 `#blockId`、历史版本里的旧 id 需要同步迁移；
4. 协同场景下 id 替换必须作为一次事务广播，避免其他端引用失效。

> 注意：`remapBlockIds` 不触发 `onChange`，因为服务端已经保存了 canonical id；
> 如果业务还需要把新 id 回写草稿，请显式调用 `getDocument()` 更新本地状态。

## 4. 图片资源地址解析

知识库图片通常只存 `fileId`。推荐让编辑器文档中保留原始值，渲染时再解析：

```ts
const assetUrls = new Map<string, string>()

const editor = createBlockEditor({
  container,
  document,
  codec,
  resolveImageSrc: (src) => assetUrls.get(src) || src,
})

// 预签名地址异步返回后
assetUrls.set('f_123', signedUrl)
editor.refreshImageSources()
```

这样：

- 外部文档里始终是 `fileId`，不会把限时 URL 持久化；
- 地址过期后重新解析即可，无需改动正文。

## 5. Vue 3 接入示例

编辑器本身是框架无关的，Vue 侧只需要管生命周期：

```vue
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createBlockEditor } from '@block-editor/editor'
import type { BlockEditorInstance } from '@block-editor/editor'
import '@block-editor/editor/style.css'

const props = defineProps<{ modelValue: KnowledgeDocument; readonly?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: KnowledgeDocument): void }>()

const host = ref<HTMLElement>()
let editor: BlockEditorInstance<KnowledgeDocument> | null = null
let applyingExternal = false

onMounted(() => {
  editor = createBlockEditor({
    container: host.value!,
    document: props.modelValue,
    codec,
    editable: !props.readonly,
    ui: { layout: { preset: 'default' } },
    onChange: ({ document }) => {
      if (!document || applyingExternal) return
      emit('update:modelValue', document)
    },
  })
})

watch(
  () => props.readonly,
  (readonly) => editor?.setEditable(!readonly),
)

watch(
  () => props.modelValue,
  (value) => {
    if (!editor) return
    applyingExternal = true
    editor.setDocument(value)
    applyingExternal = false
  },
  { deep: true },
)

onBeforeUnmount(() => editor?.destroy())
</script>

<template>
  <div ref="host" class="knowledge-editor" />
</template>
```

> 真实业务里不要在每次 `onChange` 都回写 `modelValue` 再触发 `setDocument`，  
> 否则会形成「输入 → 外部文档 → setContent → 光标丢失」的循环。  
> 推荐：`onChange` 只更新本地草稿并防抖保存，只有服务端版本变化时才 `setDocument`。

## 6. 保存、版本冲突与自动保存

编辑器不负责保存语义，宿主应保持现有知识库逻辑：

1. `onChange` 里取 `document`（或 `getDocument()`）放入草稿；
2. 防抖 3–5 秒调用保存接口，携带 `contentVersion`；
3. 业务码 `50001017`（版本冲突）时停止自动保存并提示重新加载；
4. 切换文档前 `flush`，卸载时 `destroy()`。

这与现有 `useKnowledgeDocEditor` 的职责一致，编辑器只替换「正文编辑与块结构」这一段。

## 7. 接入验收清单

- [ ] 发布产物引入后，宿主全局样式没有被 reset；
- [ ] 宿主同名 CSS 变量（如 `--primary-color`）没有被改写；
- [ ] 外部文档 → 编辑器 → `getDocument()` 往返后，块顺序、id、类型不漂移；
- [ ] 只读用户无法输入，工具栏/块手柄不出现；
- [ ] 图片只存 `fileId`，刷新地址后无需重存文档；
- [ ] 版本冲突、自动保存、切换文档 flush 由宿主验证通过；
- [ ] 不支持的内联格式已有明确降级策略（隐藏 / 丢弃 / 扩展 schema）。

## 8. 常见接入问题

### 8.1 列表回车后报 `DecorationGroup.locals` / `DecorationGroup.eq`

现象：

- 在列表项末尾按 Enter 后控制台出现 `Cannot read properties of undefined (reading 'localsInner')`
  或 `Cannot read properties of undefined (reading 'eq')`；
- 编辑器 DOM 与模型可能不同步，保存内容落后一拍。

原因：项目里同时存在两份 ProseMirror（`prosemirror-view` / `prosemirror-model` 版本不一致）。
`@tiptap/pm` 与扩展直接 import 的 `prosemirror-*` 解析到不同副本时，`Decoration` 的
`instanceof` 判断会失效。

处理：

1. 以 `@tiptap/pm` 实际依赖的版本为准，锁定 `prosemirror-model` / `prosemirror-state` /
   `prosemirror-view` / `prosemirror-tables`；
2. 在宿主 `pnpm.overrides` 里统一这些版本；
3. 执行 `pnpm dedupe` 后重启 Vite（必要时 `--force` 清依赖预构建缓存）。

`0.0.2` 已锁定：`model 1.25.13` / `state 1.4.4` / `view 1.44.0` / `tables 1.8.5`。

### 8.2 知识库宿主侧图片刷新

图片预签名 URL 异步返回后，优先调用 `editor.refreshImageSources()`；
不要用 `setDocument()` 重挂整篇内容，否则会丢失光标与撤销栈。

## 9. 协同编辑下的块 id

块 id 和 CRDT 内部 id 是两套东西：

- **Yjs/ProseMirror 内部 id**：负责合并、撤销与冲突收敛，业务方看不到；
- **blockId**：业务身份，供评论锚点、`#blockId` 外链、知识库块映射、跨文档引用使用。

协同编辑对 blockId 的约束：

1. **创建端生成，写入共享文档前就有 id**：不能等保存接口返回再补，否则并发插入期间没有稳定身份。
2. **生成后不可变**：保存、重载、同步都不能重写已有 id；`remapBlockIds()` 只用于导入/迁移/非协同初始化。
3. **远端事务不重新分配 id**：接收端只接受来源端的 id。`BlockAnchor` 已跳过
   `y-sync$` 远端事务，避免多个客户端对同一块生成不同 id 导致不收敛。
4. **复制/粘贴/拆分必须产生新 id**：复制会携带旧 `blockId`，本地 `appendTransaction`
   会兜底修复并随 CRDT 同步；更严格的做法是在 paste/split 源头就重新生成。
5. **删除后不复用 id**：回收 id 会让旧评论、旧外链指向新内容。
6. **跨文档引用要求全局唯一**：ULID 的 80-bit 随机在全局范围内足够；服务端仍应做唯一性校验，
   或使用 `documentId + blockId` 复合键。

### 为什么不建议在协同场景用“保存后服务端分配 id”

飞书能用后台分配，是因为写操作走中心化服务端，服务端可以在广播前统一发号。  
Yjs 是本地优先：离线、并发输入时如果先写临时 id、保存后再 `remapBlockIds`，
其它客户端已经基于临时 id 产生了评论/引用/历史记录，映射会变成二次同步问题。

如果必须由后端发号，正确做法是**写入前租约/预分配**（例如进入编辑态先领一批 id），
把正式 id 作为普通属性一起写进 CRDT，而不是保存后回填。

### 9.1 本地生成会不会碰撞

会，但概率可以量化：

| 同一毫秒内新增块数 | 至少一对碰撞的概率（80-bit 随机） |
| ------------------ | --------------------------------- |
| 1,000              | ≈ 4 × 10⁻¹⁹                       |
| 1,000,000          | ≈ 4 × 10⁻¹³                       |
| 1,000,000,000      | ≈ 4 × 10⁻⁷                        |

- 跨毫秒不会碰撞：48-bit 时间前缀不同，整体 id 必然不同；
- 同一毫秒内，每对 id 的碰撞概率是 `2^-80 ≈ 8.3 × 10^-25`；
- 客户端时钟回拨/不同步只会让更多 id 落进同一个时间桶，随机位仍然独立；
- 所以“本地生成”不等于“容易冲突”，真正的冲突风险是**复用 id**，不是随机碰撞。

必须由服务端做的兜底：

1. 同一文档内 blockId 唯一（知识库已有）；
2. 如果要做跨文档块引用，增加全局唯一约束或 `documentId + blockId` 复合键；
3. 万一碰撞（概率极低），保存接口拒绝并让客户端重新生成，而不是静默覆盖。

### 9.2 ULID 时间前缀不是可信时间

时间前缀只用于降低碰撞和提高索引局部性，**不要**拿它当块的创建时间或排序依据：

- 客户端时钟可能不准或回拨；
- 同一毫秒内的随机后缀不保证单调；
- 块顺序以数组顺序 / CRDT 顺序为准。

### 8.3 滚动后 handle 悬空 / 不跟手

- 现象：长文档滚动时，左侧块 handle 停在旧视口位置，或滚动后消失很久不回来。
- 原因：handle 是 `position: fixed`，只监听 mousemove 时会在滚动后停留在旧坐标；top/left transition 会进一步放大滞后。
- `0.0.2` 的契约：滚动过程中先隐藏，滚动停止 120ms 后按最后指针位置重新锚定；窗口 resize、容器宽度变化、图片/字体加载也会触发重算。
- 如果宿主自定义滚动容器，请确保滚动事件能冒泡到 document（默认 capture 监听）。

### 8.4 表格 handle 点不到 / 菜单被行列热区拦截

- 表级 handle 在表格左上角外侧，指针移过去会暂时离开表格命中区；`0.0.2` 增加了 handle 周边 14px 保留区与 blur 保护。
- 工具栏下拉统一挂到 `#be-ui-layer-root` 的 dropdown 分组，并设置 `pointer-events: auto`，避免被表格行列热区（overlay 层）拦截。
- 如果宿主重新挂载了 `#be-ui-layer-root` 或修改了其 z-index，需要保证 dropdown 分组高于表格热区。

### 8.5 打开含代码块的文档就自动保存

- 原因：代码块语言包异步加载后会 dispatch 一次高亮刷新事务；旧实现没有标 `preventUpdate`，宿主会把它当作文档变更。`ts` 等别名还会被回写成 `typescript`，产生真实变更。
- `0.0.2` 已加 `preventUpdate`，并停止在加载时回写语言别名；打开文档不再触发首帧 onChange。
- 如果业务仍希望在保存前统一语言别名，请在 **codec 解码阶段**规范化，而不是在编辑器 mount 阶段改节点属性。

### 8.6 点击图片后对齐工具条不出现 / 页面卡顿

- 原因：图片 NodeView 通过修改 figure class 控制工具条，ProseMirror 将这些 UI mutation 当作内容变化并反复重建 NodeView（实测单次点击可重建 553 次）；图片是 atom，`posAtCoords` 还可能解析到后一个段落。
- `0.0.2` 改为 `ignoreMutation: () => true`，图片区域优先用 DOM 反查节点位置；工具条与块 handle 可稳定出现。

### 8.7 弹窗打开时 block handle 浮在弹窗上

- 现象：版本历史、链接、图片预览等弹窗打开后，左侧 block handle / 表格 chrome 仍显示在弹窗按钮上。
- 原因：编辑器 chrome 的 z-index 高于弹窗遮罩，且 handle 只在 mousemove 时更新。
- `0.0.2` 的契约：
  - `.be-dialog-overlay` 层级高于 handle/表格热区/工具栏浮层；
  - 检测到 `.be-dialog-overlay`、`.el-overlay`、`[aria-modal="true"]`、`dialog[open]` 等模态节点时立即隐藏 handle 与表格 chrome；
  - 弹窗关闭后不自动恢复，下一次 hover 再显示。
- 宿主自定义弹窗如果没有 `role="dialog"`/`aria-modal`，请补上，或使用 `.be-dialog-overlay` 容器。
