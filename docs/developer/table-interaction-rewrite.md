# 表格交互重写计划（对齐飞书）

目标：把现有表格交互从 `block-handle.ts` 中剥离，按飞书表格的行为重建一个单一状态机。只重写表格 chrome，不动块模型、codec、导入导出、协同 ID 和编辑器主流程。

## 0. 对照基准

已在飞书文档里取到的表格基准：

| 项             | 飞书                                                                    |
| -------------- | ----------------------------------------------------------------------- |
| 列宽           | 100px                                                                   |
| 行高           | 41px                                                                    |
| 单元格 padding | 8px                                                                     |
| 字号 / 行高    | 12px / 21.6px                                                           |
| 单元格边框     | 上/右/下 1px `#dee0e3`，左 0                                            |
| 外框           | 无                                                                      |
| 表头底色       | 透明                                                                    |
| 布局           | `table-layout: fixed`、`border-collapse: separate`、`border-spacing: 0` |

交互基准：

- 文档空闲时表格上**没有任何**常驻圆点、蓝条、加号；
- 指针靠近表格上边缘：显示列选择条；靠近列边界时显示插入列 `+`；
- 指针靠近表格左边缘：显示行选择条；靠近行边界时显示插入行 `+`；
- 一个时刻只显示一个边缘的 chrome；
- 点击 `+` 在指针所在边界插入行/列，并保留原光标；
- 点击行列选择条选中整行/整列，拖拽可扩展多行/多列；
- 表格工具栏只在单元格/单元格选区上出现，不阻塞正文文本工具栏；
- 滚动、resize、弹窗打开时 chrome 立即隐藏。

## 1. 目标架构

新增独立目录：

```text
packages/editor/src/extensions/table-interaction/
  index.ts                         # 导出 table-interaction 扩展
  table-interaction.ts             # Tiptap Extension 入口
  table-interaction-controller.ts  # 状态机 + 生命周期 + 事件
  table-geometry.ts                # 表格 DOM/文档位置/边缘/边界计算
  table-chrome-view.ts             # 单 overlay DOM 渲染
  table-insertion.ts               # 行/列插入事务 + 选区映射
  table-selection.ts               # 行/列/矩形 CellSelection
  types.ts
packages/editor/src/styles/table-interaction.css
```

一个编辑器实例只创建一个 overlay 根：

```html
<div class="be-table-chrome" data-be-theme="...">
  <div class="be-table-chrome__edge be-table-chrome__edge--top"></div>
  <div class="be-table-chrome__edge be-table-chrome__edge--left"></div>
  <div class="be-table-chrome__axis-bar"></div>
  <div class="be-table-chrome__insert-line"></div>
  <button class="be-table-chrome__insert-plus">+</button>
  <div class="be-table-chrome__tooltip"></div>
</div>
```

overlay 挂到现有 `resolveUILayerHost('overlay')`；外层 `pointer-events: none`，只有可交互子元素恢复 `auto`。

## 2. 状态机

状态只保留四个：

```ts
type TableChromeState =
  | { type: 'idle' }
  | { type: 'hover-edge'; table; axis: 'row' | 'column'; index: number; rect }
  | {
      type: 'insert'
      table
      axis: 'row' | 'column'
      boundary: number
      placement: 'before' | 'after'
    }
  | { type: 'axis-selection'; table; axis: 'row' | 'column'; start: number; end: number }
```

转移：

- `idle -> hover-edge`：指针进入表格上/左边缘带（12–16px）。
- `hover-edge -> insert`：指针距离任意行/列边界 ≤ 8px。
- `hover-edge -> axis-selection`：在边缘条上 mousedown；拖拽扩展，mouseup 落定。
- `insert -> idle`：点击 `+` 完成插入；或指针离开边缘带。
- 任意态 -> `idle`：滚动、resize、modal、pointerleave、编辑器失焦。

不引入第五种“整表块选中态”；整表选中继续由现有 block handle 负责。

## 3. 几何与命中

`TableGeometry` 负责：

- 从 DOM table/row/cell 得到 `tablePos / rowIndex / columnIndex / mapIndex`；
- 计算上/左边缘带；
- 计算最近列边界/行边界（8px 阈值）；
- 处理横向滚动、缩放、`getBoundingClientRect` 偏移；
- 合并单元格时用 `TableMap`，不用 DOM `cellIndex`；
- 插入 `+` 的位置：
  - 列：`x = lineX`，`y = tableRect.top - 24`；
  - 行：`x = tableRect.left - 24`，`y = lineY`；
  - 加号周边 12px 保留区，指针移向 `+` 时不消失。

不再通过扫描所有边界生成小圆点。

## 4. 选择

`table-selection.ts`：

- `selectRow(table, index)` / `selectColumn(table, index)`：用 `CellSelection.rowSelection/colSelection`；
- 支持拖拽：mousedown 记 start，mousemove 更新 end，mouseup 落定；
- 选择态写入现有 `InteractionState` 的 `table-selection`；
- 与现有 `TableRangeSelection`（Shift+点击矩形）共存，不重复注册 mousedown；
- 整表块选中仍走 block handle 的 `NodeSelection(table)`。

## 5. 插入

`table-insertion.ts`：

- 从边界得到 `{axis, placement, mapIndex}`；
- 在**临时 EditorState** 上设置锚点单元格，调用 `addRowBefore/After`、`addColumnBefore/After`；
- 把原 selection 通过事务 mapping 映射回新文档，再 dispatch；
- 保留原光标，不跳首格；
- 对合并单元格、表头行、最后一行/列做边界测试；
- 插入后刷新几何，状态回到 `hover-edge` 或 `idle`。

## 6. 工具栏整合

- 现有 TableBubbleMenu 保留，作为“表格上下文工具栏”（背景色、对齐、合并/拆分、删除等）；
- 表格 chrome 只负责边缘选择/插入，不重复做表格工具栏；
- 明确规则：光标在单元格内、文本选区时只显示文本工具栏；CellSelection / 整表选中时才显示表格工具栏（与当前 F8 一致）；
- `TableBubbleMenu` 与 `TableChromeView` 不互相抢焦点。

## 7. 从旧代码迁移

`block-handle.ts` 中删除/迁出：

- `tableInsertButton / tableInsertIndicator / tableInsertTooltip`
- `tableColumnTriggerLayer / tableRowTriggerLayer`
- `tableColumnAxisBar / tableRowAxisBar`
- `activeTriggerTable / tableInsertIntent / axis selection`
- `showTableInsertAffordance / getColumnInsertTrigger / getRowInsertTrigger`
- `handleTableInsertClick / handleTableTrigger*`
- 相关 `hideTableChromeLayers` 中表格边缘部分

保留：

- 表级 block handle（左侧整表菜单）
- 单元格 block handle
- 表格 block menu（复制/删除/标题行等）
- 表格工具栏 TableBubbleMenu
- 列宽拖拽（Tiptap Table resizable）

迁移方式：

1. 新控制器先用 feature flag `tableChrome: 'next'` 挂在 playground；
2. 新旧并存，只在新控制器启用时跳过旧 table edge 逻辑；
3. 旧逻辑全量测试通过后删除，flag 移除。

## 8. 实施顺序

### Phase 1：基线 / 骨架

- 新目录、`TableInteraction` 扩展注册、空 overlay；
- 旧逻辑 feature flag 关闭；
- e2e 基线 61 条先跑通。

### Phase 2：几何 / 边缘 hover

- `TableGeometry` + 边缘带检测；
- 上/左边缘 hover 显示选择条；
- 不加插入/选择，先验证只出现一个边缘 chrome；
- 测试：idle 无 chrome、靠近上/左边缘各只出现一个。

### Phase 3：行列插入

- 边界检测、插入线、`+`、按钮存活区；
- 保留光标映射；
- 替换旧 H4.19/H4.20 用例，新增上/左、前/后边界、合并单元格用例。

### Phase 4：行列选择

- 行列选择条 + 拖拽多选；
- CellSelection 与 TableBubbleMenu 联动；
- 验收：点击行/列只选中对应区域，不跳光标。

### Phase 5：清理旧代码 + 对齐飞书

- 删除 `block-handle.ts` 表格 edge 代码；
- 清理 CSS 中的旧 dots/axis/insert control；
- 对比飞书截图做一轮视觉回归；
- 全量 e2e、单测、构建、pack。

## 9. 验收清单

- [ ] 表格视觉参数与飞书一致（100/41/8/12/#dee0e3/无外框/透明表头）。
- [ ] 空闲表格无任何常驻点/线/加号。
- [ ] 上边缘 hover 只出现列选择条；左边缘只出现行选择条。
- [ ] 靠近列/行边界出现一个 `+`，位置在表格外侧。
- [ ] 点击 `+` 插入正确边界，光标留在原单元格。
- [ ] 行/列选择条点击选中整行/列；拖拽扩展多行/列。
- [ ] 表格工具栏只在 CellSelection/整表选中时出现。
- [ ] 滚动、resize、modal 打开时 chrome 立即隐藏。
- [ ] 221 块/6 表格文档频繁 hover 不抖动、不重建 NodeView。
- [ ] 旧表格 edge 代码完全移除，无重复监听/重复 overlay。
- [ ] e2e 既有 61 条 + 新表格约 10 条全绿。

## 10. 风险

- 合并单元格的边界/行列映射：统一用 `TableMap`，不接受 DOM index。
- 表格横向滚动：overlay 坐标全部用 `getBoundingClientRect`，滚动时先隐藏。
- 选区映射：插入前后用事务 mapping，不手工推算 pos。
- 与 block handle 的层级：新 overlay 只负责边缘 chrome；表级 handle 保留原层，避免再次叠加。
- 兼容性：老文档没有表格 chrome 状态，重新打开即可，不需要迁移数据。

---

## 11. 当前实施状态（2026-06-03）

已落地 Phase 1–4 的核心部分：

- 新增 kebab-case 模块：
  - `packages/editor/src/extensions/table-interaction/table-interaction.ts`
  - `table-interaction-controller.ts`
  - `table-geometry.ts`
  - `table-chrome-view.ts`
  - `table-insertion.ts`
  - `table-selection.ts`
  - `types.ts`
- 新增 `styles/table-interaction.css`；
- `EditorCore` 默认 `tableChrome: 'next'`，旧实现可通过 `tableChrome: 'legacy'` 回退；
- 新控制器已接管：上/左边缘 hover、行/列边界 `+`、行列插入（保留原选区）、行/列选择条与拖拽；
- 旧 `block-handle.ts` 表格边缘逻辑在 next 模式关闭，但尚未物理删除（Phase 5）；
- e2e 60/60：新增 H4.19（插入行）、H4.20（插入列）、H4.21（行/列选择），H3.14/H4.2 已按新契约更新。

Phase 5 剩余：删除旧 table trigger/axis/insert 代码与旧 CSS，迁移旧测试，并做一次飞书视觉回归。

## 12. 表格工具栏契约（2026-06-03 产品确认）

产品确认：**光标在表格内就显示表格工具栏**（含单元格编辑态），不再要求必须先形成 CellSelection。

- `TableBubbleMenu.shouldShowToolbar` 改为 `editor.isActive('table')`；
- 文本选区可以同时显示文本工具栏与表格工具栏；表格工具栏只负责表格上下文操作；
- 块级整表选中（block-selection / 表格菜单打开）时仍隐藏表格工具栏，避免抢表级菜单；
- H2.3/H2.21 按新契约更新：单击单元格即显示表格工具栏。
