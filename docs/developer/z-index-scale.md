# 开发者文档：编辑器层级（z-index）约定

> 日期：2026-12-15
> 目标：编辑器内部浮层统一从 **500** 起按 10 递增，整体低于宿主 UI（Element Plus 默认 2000），避免出现 240xxx / 10000 这类不可维护的魔法数。

## 1. 顶层层级表

变量定义在 `packages/editor/src/styles/index.css` 的 `:root`。

| Token | 值 | 使用位置 |
|---|---|---|
| `--be-z-toolbar` | 500 | `.toolbar` |
| `--be-z-drop-indicator` | 505 | 块拖拽落点指示线 |
| `--be-z-inline-panel` | 510 | 查找替换面板等内联面板 |
| `--be-z-block-handle` | 520 | 通用块手柄（`block-handle.ts`、`components.css`） |
| `--be-z-table-handle` | 522 | 旧版表格行/列手柄 `.be-table-handle` |
| `--be-z-table-block-handle` | 525 | 表级块手柄 `.be-block-handle--table-block` |
| `--be-z-block-handle-menu` | 530 | 块手柄菜单（`block-handle.ts`、CSS） |
| `--be-z-table-cell-handle` | 535 | 表格单元格内块手柄 |
| `--be-z-columns-indicator` | 540 | 分栏拖拽宽度指示线 |
| `--be-z-selection-toolbar` | 550 | 选区工具条、多选工具条、Tippy 选区浮层 |
| `--be-z-tooltip` | 560 | 全局 tooltip |
| `--be-z-dropdown` | 570 | 工具栏下拉/更多、颜色选择器、斜杠菜单、表格插入选择器 |
| `--be-z-link-preview` | 575 | 链接悬浮预览 |
| `--be-z-callout-popup` | 580 | Callout 类型切换菜单 |
| `--be-z-layer-root` | 600 | `#be-ui-layer-root` 总根（内部 tooltip/overlay/dropdown/modal 分组仍为 10/20/40/80 相对值） |
| `--be-z-image-viewer` | 700 | 图片全屏预览 |
| `--be-z-dialog` | 710 | `.be-dialog-overlay`（插入图片/链接等弹窗遮罩） |

## 2. 规则

1. 新增跨容器浮层（挂 `body` 或 layer root 的）必须在上表选一个 **≥500** 的 token；不要再写 10000 / 240xxx。
2. 局部 stacking context 内仍可用小数值（例如编辑器容器内的多选蒙层 79/80/81、图片控件 10/15、代码块 100）；它们只在父级上下文内比较，不参与顶层竞争。
3. 所有编辑器顶层层级保持在 500–799；**Element Plus 默认 2000** 在编辑器之上。如果将来需要覆盖 EP 弹层，应由宿主决定，不要把编辑器 token 抬到 2000。
4. 弹窗打开时 `Dialog` 会给 `body` 加 `be-modal-open`，隐藏块手柄/表格 chrome 等编辑态悬浮物；即使层级已低于弹窗，也保留该兜底行为，防止未来新增 chrome 忘记分层。
5. 弹窗可叠多个：`Dialog` 内部计数，最后一个 destroy 时才移除 `be-modal-open`。

## 3. 关键文件

- `packages/editor/src/styles/index.css`：token 定义与顶层样式消费
- `packages/editor/src/ui/layer-root.ts`：`#be-ui-layer-root` 使用 `--be-z-layer-root`
- `packages/editor/src/extensions/block-handle.ts`
- `packages/editor/src/ui/components/dialog.ts`
- `packages/editor/src/ui/components/__tests__/dialog.spec.ts`

## 4. 验证

- `pnpm --filter @block-editor/editor test`（110 passed，含 dialog 3 条）
- `pnpm --filter @block-editor/editor exec tsc --noEmit`
- 浏览器 demo（嵌入模式）：toolbar=500、block handle=520、layer root=600、dialog overlay=710；弹窗打开时块手柄 `display: none`，关闭后恢复。
