# 开发者文档：历史版本浏览能力抽离

> 日期：2026-12-15
> 目标：把“历史版本列表 / 预览 / diff / 恢复”从具体数据源与编辑器中解耦，宿主可注入数据与渲染。

## 1. 边界

| 层 | 归属 | 说明 |
|---|---|---|
| 数据、权限、审计、REST、mock | 宿主 | 实现 `VersionHistorySource`，不进入编辑器内核 |
| 列表/选中/详情/diff/恢复状态 | `VersionHistoryController` | 纯 TS，不依赖 DOM 与 EditorCore |
| 默认 UI | `VersionHistoryView` | 原生 DOM + CSS；支持 slots 与自定义 renderer |
| 预览正文 | 宿主回调 `renderPreview` | 知识库用 `BlockEditorInstance.renderDocumentPreview` 走编辑器 schema；也可换成自定义渲染 |
| 本地快照 | `VersionHistoryManager` | 可选；服务端历史可 `enabled: false` 关闭 |

## 2. 代码位置

- `packages/editor/src/version-history/types.ts`：source/state/view/slots/i18n 契约
- `packages/editor/src/version-history/controller.ts`：状态机与竞态处理
- `packages/editor/src/version-history/view.ts`：默认渲染器
- `packages/editor/src/version-history/i18n.ts`：中英文默认文案
- `packages/editor/src/version-history/local-source.ts`：本地 manager 适配器
- `packages/editor/src/styles/version-history-view.css`：默认 view 样式
- `packages/editor/src/core/VersionHistory.ts`：`enabled` / `storageKey` / `getCurrentContent()`
- `packages/editor/src/core/EditorCore.ts`、`integration/createBlockEditor.ts`：透传 `versionHistory` 配置
- `packages/editor/src/ui/toolbar/defaultToolbarItems.ts`：0.0.7 起默认工具栏不再包含历史按钮（本地面板暂时下线）

## 3. 关键行为

1. **不自动加载**：宿主调用 `controller.load()`；view 只订阅 state 渲染。
2. **竞态**：列表、详情、diff 各自有 token；切换版本/重新加载/销毁后旧响应不写回。
3. **选中策略**：首次加载选第一条；刷新保留选中；创建/恢复后重置并选最新一条。
4. **diff**：由宿主函数计算；controller 截断 `maxDiffRows`（默认 80）后再计数，保持知识库旧行为。
5. **恢复/创建**：只调用 source；宿主在 `onRestored/onCreated` 里做 reload、关闭抽屉、提示。
6. **本地历史**：`storageKey` 可覆盖默认 pathname key；`enabled: false` 时不读写 localStorage、不生成快照。
7. **工具栏入口**：0.0.7 起已从默认工具栏移除；宿主的历史入口由外部面板接入（知识库使用 `doc-more-menu` → `doc-version-panel`）。

## 4. 知识库接入（auth-zero）

- `DocVersionPanel.vue` 只保留 `el-drawer` 壳与标题，主体挂载默认 view；
- `views/knowledge/version/source.ts`：REST -> `VersionHistorySource`；
- `views/knowledge/version/preview.ts` + `preview.scss`：附件补充与内置块渲染回退；
- `RichBlockEditor.renderDocumentPreview()` → `BlockEditorInstance.renderDocumentPreview()`：codec → Tiptap JSON → 编辑器 schema 只读渲染（图片按 figure 输出、不挂编辑控件）；
- `views/knowledge/version/history.ts`：块级 diff 与摘要纯函数（先以单测锁定旧行为）；
- `RichBlockEditor.vue`：`versionHistory: { enabled: false }` + 隐藏 `version-history` / `performance-baseline` 工具栏项。

## 5. 回归风险

- 预览走 `.be-document-preview`（编辑器 schema）与附件 `.kb-vp__attachments`，需检查代码块/表格/图片/图注在抽屉内的样式与深色模式；编辑器未挂载时回退 `.kb-vp` 内置块渲染；
- 抽屉 `destroy-on-close` 下依赖 `@opened` 挂载视图，关闭快速重开需确认无残留实例；
- 知识库恢复后服务端会生成新版本，controller 会再拉一次列表；宿主关闭抽屉时需确认无多余请求/报错；
- 旧 `VersionHistoryPanel`（编辑器本地历史飞书面板）暂时下线，工具栏入口已移除；类保留但不再从默认 UI 暴露，后续如重启本地历史再切到共享 controller。

## 6. 测试

- `packages/editor/src/version-history/__tests__/controller.spec.ts`（20+ 用例）
- `packages/editor/src/version-history/__tests__/view.spec.ts`（18 用例，jsdom）
- `packages/editor/src/version-history/__tests__/local-source.spec.ts`（3 用例）
- `packages/editor/src/core/__tests__/version-history.spec.ts`（enabled/storageKey）
- auth-zero：`views/knowledge/version/__tests__/history.spec.ts`、`source.spec.ts`
