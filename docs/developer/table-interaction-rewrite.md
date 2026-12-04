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
| 外框           | 1px `#dee0e3`（与内网格同色）                                           |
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

## 11. 当前实施状态（2026-12-03，v3 全量重写）

目标行为以飞书文档表格截图为准：

- 悬停表格：上/左出现 10px 浅灰功能条 + 每条网格线外侧的 4px 圆点（不再有整表灰色描边）；
- 悬停圆点：在网格线外侧出现飞书式蓝色圆形 `+`（18px，白色加号，从 0.3 倍弹入），悬停 `+` 显示深色 tooltip「插入列/插入行」；
- 悬停圆点/`+`：同时显示贯穿表格的蓝色插入预览线（列 = 竖线，行 = 横线）；
- 点击圆点或 `+`：在该网格线插入行/列（`TableMap` 语义，支持合并单元格），光标/选区保持不变；
- 点击上/左功能条：选中整列/整行，列头/行头显示蓝色条，整行整列淡蓝蒙层；
- 沿功能条拖动：批量选中连续多行/多列；拖动已选中的行列蓝条：重排行/列；
- Shift + 点击：扩展到多行/多列；
- 拖动列边界调整列宽时，功能条/圆点/插入点实时跟随新的列宽；
- 滚动 / resize / 模态 / 失焦：立即收起悬停层；行列选中蓝条随滚动重定位；
- 文档内容变化导致表格位移（输入、协同、图片加载）时，悬停层按最后一次指针位置重新解析并跟随表格，不会停留在旧坐标；
- 圆点 hover：变主题色并放大 1.6 倍（对齐飞书）；
- 表格外框始终为 1px `#dee0e3`，与内部网格同色；
- 只读模式下不渲染任何表格 chrome。

落地内容：

- `EditorCore` 注册 `TableInteraction` 扩展（不再有 `tableChrome` flag）；
- 新模块（kebab-case）：
  - `packages/editor/src/extensions/table-interaction/table-interaction.ts`
  - `table-interaction-controller.ts`（单一状态机 + window capture 事件）
  - `table-geometry.ts`（`TableMap` + DOM rect 边界/命中/插入点）
  - `table-chrome-view.ts`（单 overlay：功能条/圆点/`+`/选中条/重排线）
  - `table-insertion.ts`（`addColumn`/`addRow` 按网格线插入 + 选区恢复）
  - `table-selection.ts`（行列 CellSelection、选区信息、插入后选区恢复）
  - `types.ts`
- 新增 `styles/table-interaction.css` 并由 `styles/index.css` 引入；
- 表格基础样式对齐飞书：1px 外框 + 1px `#dee0e3` 内网格、表头透明、`border-collapse: separate`、行高约 41px；
- 表格为固定列宽（默认 100px/列，`table { width: auto }`），不再默认占满内容宽度；
- 全局块手柄尺寸从 64×30 缩小到 38×24（表级/单元格手柄一致）；
- `block-handle.ts` 删除全部旧表格边缘逻辑（trigger layer / insert dot / axis zone / insert tooltip / 行列热区选中条），文件从 4301 行降至约 2600 行；
- `styles/index.css` 删除对应旧样式；
- 新增 e2e：H4.19（列插入）、H4.20（行插入）、H4.21（点击功能条选列/行）、H4.22（Shift 多选列）、H4.23（功能条拖拽重排）。

## 12. 表格工具栏契约（2026-12-04 调整）

产品确认：**光标在表格内就显示完整表格工具栏**（含单元格编辑态），行列操作、合并拆分、单元格背景等结构项不再按选区类型隐藏。

- `TableBubbleMenu.shouldShowToolbar` 为 `editor.isActive('table')`（或 CellSelection / 整表 NodeSelection）；
- 工具栏展示完整能力：单元格背景、对齐、文本格式、列操作、行操作、表格操作（合并/拆分）、删除表格；
- 块级整表选中（block-selection / 表格菜单打开）时仍隐藏表格工具栏，避免抢表级菜单；
- 2026-06-03 的“文本选区只出文本格式”分层已下线（用户反馈工具栏缺项）。

## 13. 几何与命中细节（v3）

- 边界来源：`TableMap` 决定行列数；列边界只依赖首行 DOM 单元格（`colSpan` 决定合并跨度、宽度均分），行边界直接用 `<tr>` 的 top/bottom。列宽拖拽过程中 `posAtDOM` 偏移会失效，不能再依赖 `TableMap.findCell` 映射。
- 圆点圆心：列 = `(boundaryX, table.top - 14)`；行 = `(table.left - 14, boundaryY)`；视觉 4px，命中热区 14px。
- 功能条：上 `table.top-10..table.top`，左 `table.left-10..table.left`；悬停时高亮当前列/行对应的条段。
- `+` 位置：列 = 边界 x、位于功能条外侧正上方（底部距功能条 2px）；行 = 左侧功能条外、正对边界 y。`+` 为 32px 蓝色圆形按钮，悬停显示深色 tooltip；
- 插入预览线：列 = `boundaryX ±1` 贯穿 `table.top..table.bottom`；行 = `boundaryY ±1` 贯穿 `table.left..table.right`；
- `+` 外围 8px 与边界 ±12px 组成存活区，指针从圆点移动到 `+` 不会收起。
- 悬停层重定位：每次 `plugin.update` 与 `ResizeObserver` 变化都会 `scheduleHoverResync()`，在 rAF 中用最后一次指针坐标重新 `elementFromPoint` 并刷新功能条/圆点，避免内容撑高后 overlay 停在旧位置。
- 插入语义：`boundary` 为 0..width / 0..height；`0` 表示第一列/行之前，`width/height` 表示最后之后；直接调用 prosemirror-tables 的 `addColumn/addRow`，合并单元格按库规则扩展跨度。
- 重排：mousedown 已选中的功能条即进入重排；移动 ≥6px 显示落点指示线；目标索引按行列中心点计数；mouseup 提交 `moveTableRow/moveTableColumn({select:true})`。
- 批量选中：mousedown 未选中的功能条 → 清除旧选中并选中当前行/列；滑动 ≥3px 按 `from..current` 扩展 `CellSelection`，松手保留选区。

## 14. 已知边界

- 合并单元格内部网格线的插入沿用 prosemirror-tables 规则（合并格扩大 colspan/rowspan），不额外拆分单元格；
- 圆点位于表格外侧 14px，命中区会覆盖紧邻段落的一小条区域（与飞书一致，避免与功能条抢点击）；
- 表格宽度仍为容器 100%，列宽拖拽由 Tiptap `Table.configure({resizable:true})` 提供；
- 只读模式、模态弹窗打开、编辑器失焦时不展示 chrome。
