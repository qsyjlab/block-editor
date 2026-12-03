# 导出与复制一致性专项 TODO

最后更新时间：2026-06-03
负责人：Codex / 项目协作
当前状态：已完成（Phase A–H；G10 本地真实联调通过）

> 维护说明：此前 `docs/todo/current.md` 中的历史长清单已归档至 `docs/todo/history/current-before-export-copy-reset-2026-05-27.md`，从本轮开始废弃。后续执行请只维护本文件。
> 执行依据：`docs/developer/execution-workflow-standard.md`。

## 0. 目标定义

1. 统一编辑器内显示、复制、Markdown 导出、PDF 导出之间的结构与样式行为。
2. 修复 Markdown 导出中表格被识别/输出为代码片段的问题，保证表格按 Markdown GFM 表格导出。
3. 修复 PDF 导出为空白的问题，确保导出内容与编辑器正文一致且可读。
4. 建立导入/复制/导出专项验收样本和回归流程，避免后续改 UI 或插件化时再次破坏导出链路。
5. 对齐飞书表格与 block handle 交互：纯文本块类型独立、表格内部不误触发普通工具栏、表格级菜单支持行列操作、表格后可继续输入。

## 1. 执行规则

1. 先复现并记录，不直接改核心导出逻辑。
2. 每个问题都要同时比对四条链路：编辑器显示、复制到外部、Markdown 导出、PDF 导出。
3. Markdown 导出以结构保真优先，样式降级可接受，但不能把表格、标题、列表、Callout 错误导成代码块。
4. PDF 导出以视觉可读优先，必须包含正文内容，不能出现空白页或白色文字不可见。
5. 每次修复后必须补最小回归：单测优先覆盖序列化逻辑，必要时补 playground 手工验收步骤。
6. 未跑验证前不得标记 done；遇到浏览器/环境限制时标记 blocked，并写清替代验证方式。
7. 新发现的交互问题必须先登记到本 TODO 的阶段计划和问题记录，再开始改代码。

## 2. 阶段计划

### Phase A：问题复现与差异矩阵

- [x] A1 建立导出专项复现样本：`format-compatibility-sample.md` + `/scenes/large-doc`（221 块）。
- [x] A2 四链路行为记录到 `docs/usage/export-copy-matrix.md`。
- [x] A3 专项记录：表格曾是原始 HTML/拆行、PDF 空白、复制纯文本无结构；均已复现并登记。
- [x] A4 目标差异写入矩阵：复制 `text/html` 富结构 + `text/plain` Markdown，Markdown 导出 GFM，PDF 视觉优先。

验收标准：

- [x] 每个 P0 问题都有复现步骤、输入样本、当前输出、期望输出（矩阵 + 执行日志）。
- [x] 差异矩阵可直接指导后续修复（`export-copy-matrix.md`）。

### Phase B：Markdown 导出链路修复

- [x] B1 定位到 Tiptap `colgroup` + 无 `thead` 导致 gfm 表头识别失败，且单元格 `<p>` 产生多行。
- [x] B2 导出前提升全 TH 首行为 `thead`、移除 `colgroup`、拍平单元格多段。
- [x] B3 用 `format-compatibility-sample.md` 做全格式导入→导出回归（H4.9）。
- [x] B4 补浏览器回归 H4.6/H4.9（含表格、连续标题、Callout、任务列表、缩进）。

验收标准：

- [x] 表格导出为 GFM 表格，不再输出原始 `<table>`/代码围栏。
- [x] H4.6 验证导出后再导入表格节点仍存在。
- [x] 对应回归命令 H4.6/H4.9 通过（当前全量 50 条 e2e）。

### Phase C：PDF 导出链路修复

- [x] C1 定位到 html2pdf UMD external 缺 html2canvas + CSS Color 4 `color(srgb)` 解析失败。
- [x] C2 改为 html2canvas + jsPDF 分页，并在捕获前把 `color(srgb …)` 转 `rgba()`。
- [x] C3 PDF 排除工具栏、handle、代码块语言栏、图片控制条、评论/大纲。
- [x] C4 失败时 alert + `print()` 兜底。

验收标准：

- [x] H4.7：PDF 14 页、文件 > 100KB，抽页检查标题/表格/正文可见。
- [x] PDF 排除选择器覆盖 handle/工具栏/侧栏/语言栏。
- [x] 抽页渲染确认颜色可读，无空白页。

### Phase D：复制行为与导出行为对齐

- [x] D1 复制链路写入 call-chains §45；块/代码复制走各自按钮。
- [x] D2 `text/html` 保留 DOM 结构；`text/plain` 由同步 Markdown serializer 输出。
- [x] D3 纯文本包含标题/列表/表格/代码块结构，H4.8 断言。
- [x] D4 手工验收步骤写入 `export-copy-matrix.md` §4（外部应用需人工执行）。

验收标准：

- [x] H4.8 验证 `text/html` 含表格、`text/plain` 含 GFM 表格/列表。
- [x] 两侧均保留标题/列表/表格语义。

### Phase E：回归与文档收口

- [x] E1 已补第 11 节导出/复制专项与验收结果。
- [x] E2 已补 §45–§47 复制/Markdown/PDF 链路。
- [x] E3 `export-copy-matrix.md` 含命令与手工步骤。
- [x] E4 矩阵/执行日志记录通过项、已知边界与风险。

验收标准：

- [x] 文档入口：`export-copy-matrix.md`。
- [x] 执行日志已记录到本文件。
- [x] e2e 58/58、单测 33/33、build 通过。

### Phase F：表格与 Block Handle 交互对齐飞书

- [x] F1 纯文本块使用独立 paragraph 类型图标，不再复用无序列表图标。
- [x] F2 表格单元格点击只进入单元格编辑/选区状态，不直接弹出普通文本工具栏。
- [x] F3 表格内部段落 hover/handle 分层：单元格 handle 跟随 hover/单元格，表格左侧 handle 走表级菜单（H3.11/H4.3）。
- [x] F4 表级菜单已按五组实现：同步块/缩进；剪切/复制/删除；分享/保存模板/复制链接；标题行/标题列/均分列宽；在下方添加（H4.12–H4.15）。
- [x] F5 行列插入反馈由既有 F10/F11 覆盖，插入控件不再触发普通 block 菜单。
- [x] F6 插入或转换成表格后，表格后方必须保留可输入区域，可继续插入普通段落。

飞书表格行为拆解：

- [x] F7 单击单元格不弹 table toolbar（H2.3 断言）。
- [x] F8 表格工具栏只在 CellSelection/整表选中时出现；文本选区交给文本工具栏（H2.3/H2.21 已按新契约更新）。
- [x] F9 TableBubbleMenu 已包含背景色、文本样式、对齐、行列操作、合并/拆分、删除表格。
- [x] F10 hover 表格边缘：显示行/列插入控制点；列插入显示竖向蓝线和“插入列”提示，行插入显示横向蓝线和“插入行”提示。
- [x] F11 点击行/列插入控制点：在对应位置插入行/列，插入反馈不触发 block-handle 普通菜单。
- [x] F12 表级 handle 可选中整表并打开菜单，焦点不落到首格（H3.11）。
- [x] F13 五组结构已实现；同步块/保存模板通过 `onBlockAction` 交给宿主，未接宿主时分别降级复制链接/JSON。
- [x] F14 表格后保留可输入段落，表级菜单“在下方添加”插入空段落（F6 同步）。
- [x] F15 表格行/列一侧热区块用于选择行/列，热区块之间的交点/边界才显示插入行/列 trigger，二者视觉与行为不得混用。
- [x] F16 新增 Shift+点击矩形 CellSelection（`TableRangeSelection`），表格工具栏可直接对多单元格执行合并/拆分/样式等操作（H4.11）。

验收标准：

- [x] 普通正文块 handle 使用独立 paragraph 图标。
- [x] 单击单元格不弹工具栏；双击选中文本后出现（H2.3）。
- [x] 表级菜单可打开，内部段落不抢焦点（H3.11）。
- [x] 表格后空段落可输入（F6/F14）。
- [x] F10/F11 已覆盖行列插入控制点与反馈线。
- [x] 整表菜单与单元格工具栏已分层：表级菜单走 block handle，单元格/多单元格工具栏走 TableBubbleMenu。

### Phase G：独立发布与知识库接入（2026-06-03 起）

目标：在**不把知识库字段写进内核**的前提下，让编辑器可以独立发布，并能被 auth-zero 知识库等外部文档模型稳定接入。

- [x] G1 发布产物样式隔离：拆分无 Preflight 的 `library.css`，设计变量收敛到 `.be-editor-root/#be-ui-layer-root`，补 `style` 字段与 `./style.css` 导出。
- [x] G2 一步式接入 API：新增 `createBlockEditor`，统一生命周期、只读、外部文档编解码、图片地址刷新与错误上报。
- [x] G3 通用编解码契约：新增 `DocumentCodec` / `defineDocumentCodec`，并 re-export `JSONContent/Content/Editor` 类型。
- [x] G4 通用块标识：`BlockAnchor` 支持可配置 id 生成器，`appendTransaction` 自动补齐/去重，暴露 `ensureBlockIds()`。
- [x] G5 通用资源解析：`ImageEnhanced` 支持 `resolveSrc`，新增 `refreshImageSources()`，展示地址不写回文档。
- [x] G6 只读链路：`EditorCore.editable/setEditable` + `EditorUIRenderer.readonly/setReadonly` + block-handle 只读禁用。
- [x] G7 Playground 外部文档场景：用扁平块模型（与知识库同构）验证往返、只读、图片解析、明暗主题。
- [x] G8 文档收口：`usage/standalone-integration`、`usage/release-artifacts`、`usage/configuration`、`developer/call-chains`、包 README。
- [x] G9 知识库真实接入：auth-zero 已新增 `RichBlockEditor.vue` + `knowledgeCodec.ts` + 单测，附件暂在编辑器外渲染。
- [x] G10 本地真实联调：docx 导入成功（g10-import-smoke，标题/正文/列表/表格/附件）；双标签页编辑触发 50001017 冲突并“重新加载”恢复；图片刷新 H4.10 通过。
- [x] G11 决策：有损降级 + 显式隐藏，见 `docs/integration/knowledge-base.md` §7.9；auth-zero 侧按配置落地。
- [x] G12 依赖与发布收口：Tiptap 全部对齐 2.27.2（含 `@tiptap/pm`），根 overrides 防回退；新增 `extensions` 自定义扩展注入；版本升到 0.0.2 并重新 `pack:release`。
- [x] G13 块 id 收口：默认生成器升级为 `b_` + ULID 风格 26 位（48-bit 时间 + 80-bit 随机）；列表项也分配稳定 id；新增 `remapBlockIds` 供服务端分配 id 后对齐。
- [x] G14 ProseMirror 多版本收口：锁定与 `@tiptap/pm` 一致的 `prosemirror-model/state/view/tables` 版本，修复列表回车后的 `DecorationGroup` 报错与内容不同步。
- [x] G15 协同 id 约束：`BlockAnchor` 跳过 `y-sync$` 远端事务的 id 修复，避免多端重复分配；文档补充协同场景 id 设计（创建端生成、不可变、保存后 remap 不适用）。

验收标准：

- [x] 发布产物 CSS 不包含 Preflight，且不再向 `:root` 写设计变量。
- [x] 外部扁平块文档可以经 `createBlockEditor` 载入、编辑、`getDocument()` 往返，块 id 与顺序稳定。
- [x] 只读态下工具栏、块手柄、图片控制条不出现，输入无效。
- [x] 图片只存原始 `fileId`，展示地址由 `resolveImageSrc` 解析，可刷新。
- [x] auth-zero 知识库真实文档完成保存/重载验收（本地 5175 + 9005）。
- [x] G11 的降级/扩 schema 结论已写入接入文档 §7.9（知识库 v2 设计文档需同步）。

### Phase H：全量可用性冒烟与知识库联调（2026-06-03 起）

目标：不再只验证“功能存在”，而是用大数据 + 真实操作暴露可用性问题（handle 漂移、菜单被拦截、首帧脏保存、图片交互异常），并联合 auth-zero 知识库做 standalone 冒烟。

- [x] H1 大数据 fixture：新增 `/scenes/large-doc`，221 个外部块（6 张表、150 个列表项、代码块/引用/分割线），滚动高度约 15k px。
- [x] H2 handle 漂移：复现长文档滚动后 handle 停在旧视口位置；新增滚动隐藏 + 停止后按指针重锚、resize/visualViewport/资源加载后的重算，移除 top/left 过渡与节流丢尾事件。
- [x] H3 表格交互：修复表级 handle 移到自身附近即消失、点击被编辑器 blur 清空、点击后菜单不显示；下拉菜单改挂全局 dropdown 层并开启 pointer-events，避免被行列热区拦截。
- [x] H4 首帧脏保存：定位到 CodeBlockView 异步高亮 `refreshHighlight` 与语言别名 `updateAttributes` 产生 update；加 `preventUpdate` 并停止加载时回写别名，打开 221 块文档 onChange 从 8 次降为 0。
- [x] H5 图片交互：点击图片会触发 NodeView 反复重建（实测 553 次/次点击），对齐工具条被重置；改为忽略 NodeView UI mutation，并让图片 hover 通过 DOM 反查节点位置。
- [x] H6 e2e 收口：修正旧 block-handle 菜单选择器、表格工具栏契约、图片 fixture 外网依赖；新增 H4.1–H4.5 大数据/滚动/单元格 handle/只读回归。全量 58/58 通过。
- [x] H7 知识库 0.0.2 复测：重新 build+pack 后，kb-env 第三轮 7/7 PASS（首帧保存、单元格 handle 0px、表级菜单、图片工具条、保存/只读）。
- [x] H8 文档与验收记录：补齐 handle/表格/首帧保存/图片排查说明，并记录 e2e 46/46 与知识库第三轮证据。

验收标准：

- [x] 长文档滚动后 handle 不再悬空；滚动停止后按指针重锚。
- [x] 表格 handle 可稳定打开表级菜单，行列热区不拦截菜单点击。
- [x] 打开含代码块的大文档不产生首帧 onChange / 自动保存。
- [x] 图片点击不再反复重建 NodeView，对齐工具条可稳定出现。
- [x] e2e 全量 58/58，单测 33/33。
- [x] auth-zero knowledge-manager 用新 0.0.2 包完成第三轮实测（H7，7/7 PASS）。

## 2.1 未结项与阻塞（截至 2026-06-03）

G10/G11 均已收口，无阻塞项。

以下为历史说明：，而是需要产品/后端先给结论，或依赖外部环境：

| 项  | 状态 | 阻塞点 |
| --- | ---- | ------ |

> 其余 Phase A–E、H 已通过自动化/联调验证；不再有“测试通过但实际不可用”的已知 P0。

## 3. 当前优先顺序

1. Phase A：已完成（样本 + 四链路矩阵）。
2. Phase B：已完成（GFM 表格，H4.6/H4.9）。
3. Phase C：已完成（html2canvas+jsPDF 分页，H4.7）。
4. Phase D：已完成（text/html + Markdown text/plain，H4.8）。
5. Phase F：已完成（F4/F8/F13/F16）。
6. Phase E：已完成。
7. Phase G：独立发布与知识库接入（G1–G11 已完成；G10 本地真实联调通过）。
8. Phase H：全量可用性冒烟与知识库联调（H1–H8 已完成，知识库第三轮 7/7 PASS）。

## 4. 基准行为项模板

```md
- 行为ID：EXP-001
- 优先级：P0/P1/P2
- 分类：复制 / Markdown 导出 / PDF 导出 / 再导入
- 对标来源：飞书 / 语雀 / Markdown 编辑器 / 浏览器 PDF
- 触发步骤：
- 标准预期：
- 当前行为：
- 差异结论：符合 / 可接受 / 不符合
- 风险等级：Critical / High / Medium / Low
- 修复建议：
- 测试覆盖：单测ID / e2e用例ID / 手工验收项
- 证据：截图路径 / 导出文件 / 控制台日志
```

## 5. 初始问题记录

| 行为ID  | 优先级 | 问题                                             | 当前表现                                                                      | 期望                                                                                   |
| ------- | ------ | ------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| EXP-001 | P0     | Markdown 表格导出异常                            | 表格被作为代码片段导出                                                        | 导出为 GFM Markdown 表格                                                               |
| EXP-002 | P0     | PDF 导出空白                                     | 导出的 PDF 无正文内容或不可读                                                 | PDF 包含正文、表格、标题且颜色可读                                                     |
| EXP-003 | P0     | 复制与导出样式行为不一致                         | 编辑器显示、复制、导出结果差异大                                              | 允许样式降级，但结构语义一致                                                           |
| EXP-004 | P1     | 导出与再导入缺少闭环验证                         | 导出后再导入无法快速判断是否保真                                              | 建立 Markdown 导出后再导入回归                                                         |
| BHI-001 | P0     | 纯文本块类型图标错误                             | paragraph 显示类似无序列表图标                                                | 已改为独立正文/文本图标                                                                |
| BHI-002 | P0     | 表格单元格点击误弹普通工具栏                     | 点击单元格即出现普通文本工具栏                                                | 已限制空选区点击不弹表格工具栏，文本选区才弹工具栏                                     |
| BHI-003 | P0     | 表格内部无法呼出与普通行一致的 block-handle 行为 | 表格内部段落和表格级 handle 行为混杂                                          | 表格内部编辑与表格级 handle 分层                                                       |
| BHI-004 | P0     | 表格后无法继续插入内容                           | 表格后没有稳定可输入区域                                                      | 已让插入/转换表格后保留后续空段落                                                      |
| BHI-005 | P1     | 表格行列插入交互缺少飞书式反馈                   | 行列插入位置不清晰或误触菜单                                                  | 显示明确行/列插入位置和表格级菜单入口                                                  |
| BHI-006 | P0     | 表格单元格/文本/整表状态未分层                   | 单击、文本选择、单元格选择、整表选择容易触发同一套工具栏                      | 单元格编辑、文本 toolbar、表格 toolbar、整表菜单分别触发                               |
| BHI-007 | P0     | 表格级菜单缺少飞书 2-6 图中的分组能力            | 当前表格 handle 菜单仍偏普通块操作                                            | 表格级菜单按同步块/缩进、剪切复制删除、分享模板链接、标题行列/均分列宽、在下方添加分组 |
| BHI-008 | P1     | 表格行列插入控制点缺失或反馈不完整               | hover 时无法清晰看到插入行/列位置                                             | 已实现表格外沿 trigger 区域、蓝色行列反馈线和 tooltip                                  |
| BHI-009 | P0     | 表格热区与插入 trigger 概念混用                  | 原实现把点/边缘/插入 trigger 混为一套交互                                     | 行列侧边热区负责选择，热区交点/边界负责插入                                            |
| BHI-010 | P0     | 表格 handle 命中与层级互相抢占                   | 点击第三行单元格时 handle 激活到第二行；表级 handle 容易被插入 bar/热区层盖住 | hover/click 单元格优先命中当前行；表级 handle 层级高于热区，热区不遮挡 handle          |
| BHI-011 | P0     | 表格空单元格 handle 垂直漂移                     | 空行时 handle 偏离当前输入行；有文字后恢复稳定                                | 空单元格和有内容单元格使用同一套 caret/段落视觉锚点                                    |
| BHI-012 | P0     | 表格单元格内多段落 hover 回跳首段                | 激活空行正常，但鼠标移动后 handle 漂到单元格第一个段落                        | hover 阶段按鼠标 Y 坐标命中单元格内当前段落                                            |
| BHI-013 | P1     | 表格与相邻内容间距过近                           | 连续表格或表格贴近段落时视觉拥挤，激活 chrome 后更明显                        | 表格作为块级内容保留更稳定的上下呼吸空间                                               |
| BHI-014 | P0     | 连续表格底部命中区抢占下一表格 handle            | 鼠标碰第二个表格 handle 时，上一张表格仍因底部扩展命中区保持激活              | 上一张表格底部 hover 区不跨过块间距，第二张表格 handle 能稳定接管                      |
| BHI-015 | P0     | 表格热区层级盖住 block-handle 菜单               | 表格行列选区/热区视觉覆盖“转换块”下拉菜单                                     | block-handle 菜单始终高于表格 chrome                                                   |
| BHI-016 | P0     | 列宽调整后热区宽度未同步                         | 拖动列宽后顶部热区仍保留旧列宽                                                | 热区重绘 key 包含单元格位置/宽度变化                                                   |
| BHI-017 | P1     | 表格缺少稳定横向滚动和单元格定宽策略             | 宽表被压缩，列宽变化后体验不稳定                                              | 表格 wrapper 支持横向滚动，单元格保留最小宽度                                          |
| BHI-018 | P0     | block-handle 浮层直接散落到 body                 | body 下被多个编辑器浮层直接插满，层级和清理混乱                               | block-handle 相关浮层统一挂到 `be-ui-layer-root`                                       |

## 6. 执行日志

### 2026-05-27

- 任务ID：导出与复制一致性专项初始化
- 状态变更：todo -> doing
- 代码改动：无，本次仅重建当前 TODO。
- 验证命令：无，文档变更。
- 验证结果：待后续执行。
- 文档更新：`docs/todo/current.md`
- 风险与待办：下一步从 Phase A 开始复现并记录 Markdown 表格导出、PDF 空白、复制/导出差异。

### 2026-05-27 表格与 Block Handle 交互登记

- 任务ID：BHI-001 ~ BHI-005
- 状态变更：todo -> doing
- 功能点分析：本轮先处理纯文本块图标、表格单元格点击不误弹普通工具栏、表格级与单元格内 handle 分层、表格后续可输入区域；飞书式行列插入反馈和完整表格级菜单作为同阶段后续扩展。
- 代码改动：待执行。
- 验证命令：待执行。
- 验证结果：待执行。
- 文档更新：`docs/todo/current.md`
- 风险与待办：需要避免表格内部 paragraph 被误当作顶层 block，同时不能破坏表格选择、行列操作和文本选区工具栏。

### 2026-05-27 表格与 Block Handle 第一批修复

- 任务ID：BHI-001 / BHI-002 / BHI-004
- 状态变更：doing -> review
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：paragraph handle 图标改为独立 `T` 类型，不再复用无序列表图标。
  - `packages/editor/src/ui/menus/TableBubbleMenu.ts`：表格内空选区点击不再直接显示表格工具栏，保留单元格编辑状态。
  - `packages/editor/src/ui/features/block-features.ts`：插入/转换表格时补一个 trailing paragraph，保证表格后方有可输入区域。
- 验证命令：
  - `pnpm --filter block-editor-playground build`
  - `pnpm --filter @block-editor/editor test -- BlockMultiSelect SmartPaste`
- 验证结果：
  - playground build 通过。
  - editor 局部测试未跑通：当前环境缺少 `postcss-import`，Vitest 加载 `packages/editor/postcss.config.js` 时失败，未进入用例执行。
- 文档更新：`docs/todo/current.md`
- 风险与待办：F3/F4/F5 仍需继续对齐飞书表格级菜单、行列插入反馈和表格内部/表格级 handle 分层。

### 2026-05-27 飞书表格行为标准补充

- 任务ID：BHI-006 / BHI-007 / BHI-008
- 状态变更：todo -> doing
- 功能点分析：
  - 飞书表格至少分四层状态：单元格编辑、文本选区工具栏、单元格/区域表格工具栏、整表 block-handle 菜单。
  - 单击单元格不等于选中整表，也不应该直接弹普通文本 toolbar。
  - 行/列插入是表格边缘 hover 控制点行为，不应该复用普通 block 插入逻辑。
  - 整表菜单是表格级能力集合，和普通段落转换菜单需要分开。
- 代码改动：待执行。
- 验证命令：待执行。
- 验证结果：待执行。
- 文档更新：`docs/todo/current.md`
- 风险与待办：下一批优先做整表菜单分组和行列插入控制点，避免继续堆叠在普通 block-handle 菜单中。

### 2026-05-27 飞书表格 trigger 区域第一版

- 任务ID：BHI-008 / F10 / F11
- 状态变更：doing -> review
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：表格行/列插入触发从“单元格边缘”改为“表格外沿 trigger 区域”，顶部按列边界命中，左侧按行边界命中。
  - `packages/editor/src/extensions/block-handle.ts`：点击 `+` 控制点后，根据当前 trigger 执行 `addColumnBefore/After` 或 `addRowBefore/After`。
  - `packages/editor/src/styles/index.css`：新增飞书式插入按钮、蓝色反馈线和 tooltip 样式。
- 验证命令：`pnpm --filter block-editor-playground build`
- 验证结果：通过；仅有既有 chunk size 和 turndown 动态/静态混用警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：当前是触发区域第一版，后续还需要根据手工视觉反馈微调 trigger 点密度、圆点位置和 hover 热区大小。

### 2026-05-27 表格 trigger 热区与编辑态收口

- 任务ID：BHI-006 / BHI-008
- 状态变更：doing -> review
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：插入列 trigger 改为顶部外沿整条带状热区，列边界吸附阈值从 30px 放宽到 60px，降低 hover 点不到的问题。
  - `packages/editor/src/extensions/block-handle.ts`：新增顶部/左侧透明 trigger layer，显示飞书式表格外沿可操作区域。
  - `packages/editor/src/extensions/TableHandle.ts`：单元格 caret 编辑态不再自动给整表加选中高亮；仅整表 NodeSelection 或 block-selection 场景保留整表选中态。
  - `packages/editor/src/styles/index.css`：补充 trigger layer 视觉样式。
- 验证命令：`pnpm --filter block-editor-playground build`
- 验证结果：通过；仅有既有 chunk size 和 turndown 动态/静态混用警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：下一步继续调表格级菜单视觉和单元格/区域选择工具栏，进一步对齐飞书表格。

### 2026-05-27 表格热区逻辑修正（仅 block-handle，未改工具栏）

- 任务ID：BHI-009 / F15 / F16
- 代码改动：
  - `block-handle.ts`：热区优先于插入 trigger；插入仅在列/行热区边界邻域；点击热区后列头蓝条 + 整列/整行蒙层。
  - `index.css`：热区 hover/选区视觉与飞书列选样式。
- 验证命令：`pnpm --filter block-editor-playground build`

### 2026-05-27 表格热区与插入 trigger 语义修正

- 任务ID：BHI-009 / F15
- 状态变更：todo -> review
- 功能点分析：
  - 表格一侧的点位/热区不是插入入口，而是行/列选择入口。
  - 插入行/列入口位于相邻热区块之间的交点/边界，触发后才显示 `+`、tooltip 和蓝色插入线。
  - 行/列选择背景、热区蓝色焦点线、插入蓝线必须拆分，避免 hover 时误选或误插入。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：拆分行/列选择热区与插入 trigger；热区 hover 只高亮对应行/列，靠近热区边界才显示插入行/列 affordance。
  - `packages/editor/src/styles/index.css`：新增热区块、行/列选择态和插入态的独立样式；插入列恢复为竖向蓝线，插入按钮缩小。
- 验证命令：`pnpm --filter block-editor-playground build`
- 验证结果：通过；仅有既有 chunk size 和 turndown 动态/静态混用警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：F16 仍需继续做真正的表格区域选择与批量操作 toolbar，对齐飞书多单元格选择状态。

### 2026-06-02 表格 handle 命中与层级修正

- 任务ID：BHI-010 / F3 / F12
- 状态变更：todo -> doing
- 功能点分析：
  - 单元格 handle 应以当前鼠标所在单元格为准，不能被旧 caret/selection 所在单元格抢占。
  - 表级 handle 是整表操作入口，层级必须高于行列热区和插入 bar 的 trigger layer，避免 hover/click 被热区拦截。
  - 插入 dot/热区仍可在非 handle 区域工作，但和表级 handle 重叠时应让表级 handle 优先。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：单元格 handle 命中改为以当前 hover/click 的单元格为准，不再用旧 selection cell 抢占当前行。
  - `packages/editor/src/styles/index.css`：表格热区 trigger layer 降到表级 handle 下方，避免左上角表级 handle 被插入 bar/热区遮挡。
- 验证命令：
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：修复后需要手工验收第三行单元格 hover handle 是否对齐当前行，以及表左上角表级 handle 是否稳定可点击。

### 2026-06-02 表格空单元格 handle 漂移修正

- 任务ID：BHI-011 / F3
- 状态变更：todo -> doing
- 功能点分析：
  - 空 paragraph 原先直接按整个单元格居中定位，和真实 caret 行不一致。
  - 有文字时会按段落 DOM/文本行定位，所以视觉稳定；空行和有值行需要统一锚点策略。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：表格内空 paragraph 不再特殊使用单元格居中，统一走 `getCellBlockVerticalCenter`，优先按段落 DOM/caret 坐标定位。
- 验证命令：
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：仍需手工验收空单元格、不同行高单元格、含多段落单元格的 handle 对齐。

### 2026-06-02 表格单元格内多段落 hover 命中修正

- 任务ID：BHI-012 / F3
- 状态变更：todo -> doing
- 功能点分析：
  - 激活态正常说明 selection/caret 定位已经可用。
  - 鼠标移动后漂到首段，是因为 hover 解析默认取单元格内第一个 `p/h/list` 节点。
  - hover 解析应根据鼠标 Y 坐标选择当前单元格内命中或最近的段落。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：`getVisualBlockForTableCell` 支持 `clientY`，在单元格内多段落时按鼠标位置选择当前块，不再固定取第一个块。
- 验证命令：
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：仍需手工验收单元格内多段落、空段落和不同字体行高混排场景。

### 2026-06-02 表格块级间距修正

- 任务ID：BHI-013
- 状态变更：todo -> doing
- 功能点分析：
  - 表格作为块级内容，和上下段落/相邻表格之间需要留出稳定间距。
  - 表格激活后有行列热区、handle 和 selection chrome，过小的 margin 会让两个表格的 chrome 视觉挤在一起。
- 代码改动：
  - `packages/editor/src/styles/index.css`：将 `.ProseMirror table` 上下 margin 从 `10px 0 12px` 调整为 `18px 0 22px`。
- 验证命令：
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：需要手工确认连续表格、表格后段落、表格前标题三类间距是否都自然。

### 2026-06-02 连续表格 handle 抢占修正

- 任务ID：BHI-014
- 状态变更：todo -> doing
- 功能点分析：
  - 第一张表格底部 `isPointerOverTableBounds` 额外保留 24px 命中区，在连续表格场景会覆盖第二张表格顶部 handle/trigger。
  - 第二张表格的表级 handle 应在鼠标进入其顶部区域时立即接管，不能被上一张表格底部 hover 状态抢走。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：将表格底部 hover 扩展区从 `24px` 收缩到 `4px`。
  - `packages/editor/src/styles/index.css`：将表格下 margin 从 `22px` 增加到 `30px`，给连续表格和 chrome 留出更稳定间隔。
- 验证命令：
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：需要手工验收两张连续表格、表格后段落、表格行插入 trigger 三种场景是否互不抢焦点。

### 2026-06-02 表格热区层级、宽度同步、横向滚动与全局浮层收口

- 任务ID：BHI-015 / BHI-016 / BHI-017 / BHI-018
- 状态变更：todo -> doing
- 功能点分析：
  - block-handle 菜单是当前操作浮层，必须高于表格选区、热区、插入线和 tooltip。
  - 列宽调整时表格总宽可能不变，原热区重绘 key 只看表格整体 rect，导致每列热区不刷新。
  - 宽表需要横向滚动容器和单元格最小宽度，否则列宽会被挤压，热区体验也会不稳定。
  - block-handle 相关浮层不能继续直接散落到 `body`，需要统一挂载到 `be-ui-layer-root` 的 overlay/dropdown 分组。
- 代码改动：
  - `packages/editor/src/extensions/block-handle.ts`：block-handle 本体、表级 handle、drop indicator、表格插入控件、表格热区层、行列选区条、拖拽 ghost 统一挂到 `resolveUILayerHost('overlay')`；菜单挂到 `resolveUILayerHost('dropdown')`；菜单 z-index 提升到 `240200`；表格 trigger rect key 加入首行每个单元格 left/width 与每行 top/height。
  - `packages/editor/src/styles/index.css`：`.be-block-handle-menu` z-index 提升到 `240200`；补充 `.tableWrapper` 横向滚动样式；表格改为 `width: max-content; min-width: 100%`，单元格最小宽度调整为 `156px`。
- 验证命令：
  - `rg -n "document\\.body|parentNode !== document\\.body|parentElement !== document\\.body" packages/editor/src/extensions/block-handle.ts`
  - `git diff --check -- docs/todo/current.md packages/editor/src/extensions/block-handle.ts packages/editor/src/styles/index.css`
  - `pnpm --filter block-editor-playground build`
- 验证结果：通过；block-handle 已无直接 `document.body` 挂载；build 仅有既有 turndown 动态/静态混用与 chunk size 警告。
- 文档更新：`docs/todo/current.md`
- 风险与待办：需要手工验收真实 DOM 是否存在 `.tableWrapper`；若没有 wrapper，后续需要补 table node view 包装层。

### 2026-06-02 打包流水线配置（npm + lib 双产物）

- 任务ID：REL-001
- 状态变更：todo -> done
- 功能点分析：
  - 需要同时支持 `npm` 标准包分发和 `lib bundle` 直接接入两种发布模式。
  - 发布结果需要能沉淀为可上传 artifact，而不是只停留在本地 `dist`。
- 代码改动：
  - `packages/editor/package.json`：新增 `build:npm`、`build:lib`、`build:release`、`pack:npm`、`pack:release`，并补 `files`、`sideEffects`。
  - `packages/editor/vite.lib.config.ts` 与 `packages/editor/src/lib.ts`：新增 lib mode 构建入口，产出 `ES + UMD + CSS`。
  - `packages/editor/scripts/*`：新增 clean / clean-lib / prepare-release 脚本，统一生成 `artifacts/lib` 与 `artifacts/manifest.json`。
  - `.github/workflows/package-editor.yml`：新增打包流水线，支持手动触发和 `editor-v*` tag 触发并上传 npm / lib / manifest 三类 artifact。
  - `packages/editor/tsconfig.json`：排除 `__tests__` 与 `*.spec.ts`，避免测试编译产物进入发布包。
  - `packages/editor/README.md`：补齐 npm 包模式、lib bundle 模式和 release pack 使用方式。
  - 修复 `packages/editor/src/extensions/block-handle.ts` 与 `packages/editor/src/extensions/SmartPaste.ts` 的现存 TS 严格模式报错，保证发布构建链路可执行。
- 验证命令：
  - `pnpm --filter @block-editor/editor build:npm`
  - `pnpm --filter @block-editor/editor build:lib`
  - `pnpm --filter @block-editor/editor pack:release`
- 验证结果：通过；已生成 `artifacts/npm/block-editor-editor-0.0.1.tgz`、`artifacts/lib/*` 与 `artifacts/manifest.json`。
- 文档更新：`docs/todo/current.md`、`packages/editor/README.md`
- 风险与待办：当前 lib 产物中的 ESM 仍会因动态 import 产生拆分 chunk；若后续要求“单文件 ES 产物”，需要再单独收敛动态导出链路。

### 2026-06-03 产物包接入说明补齐

- 任务ID：REL-002
- 状态变更：todo -> done
- 代码改动：新增 `docs/usage/release-artifacts.md`，系统说明 `npm 包模式`、`本地 tgz 包模式`、`lib bundle 模式` 的接入方式与选型建议；`docs/.vitepress/config.mts` 与 `docs/usage/getting-started.md` 补充入口。
- 验证命令：`pnpm --dir docs docs:build`
- 验证结果：通过。
- 文档更新：`docs/usage/release-artifacts.md`、`docs/usage/getting-started.md`、`docs/.vitepress/config.mts`、`docs/todo/current.md`
- 风险与待办：后续如需 CDN 分发或单文件 ES bundle，可再基于当前 lib 产物做二次裁切。

### 2026-06-03 独立发布与外部文档接入（Phase G 第一批）

- 任务ID：REL-003 / INT-001
- 状态变更：todo -> done（G1–G8）；G9–G11 待 auth-zero 仓库执行
- 功能点分析：
  - 当前包能打包，但发布 CSS 带 Tailwind Preflight，会 reset 宿主样式；设计变量写在 `:root`，会覆盖宿主同名变量。
  - 业务只有 `EditorCore + EditorUIRenderer` 两个底层入口，外部文档模型（知识库 blocks）缺少统一编解码契约与生命周期封装。
  - 知识库需要只读权限、图片 fileId 地址解析、稳定块 id，但内核不应出现知识库字段。
- 代码改动：
  - `packages/editor/src/integration/createBlockEditor.ts`、`document-codec.ts`：新增一步式挂载、只读切换、编解码、资源刷新、错误上报与事件订阅。
  - `packages/editor/src/extensions/BlockAnchor.ts`：可配置 blockId 生成器，事务内补齐缺失/重复 id；新增 `ensureBlockIds` 命令。
  - `packages/editor/src/extensions/ImageEnhanced.ts`：新增 `resolveSrc` 与 `refreshImageSources`，原始 src 保留在节点属性。
  - `packages/editor/src/core/EditorCore.ts`、`ui/EditorUIRenderer.ts`：新增 `editable/blockIds/resolveImageSrc` 与 `readonly/setReadonly`。
  - `packages/editor/src/extensions/block-handle.ts`：只读态禁用 handle/表格热区/插入控件。
  - `packages/editor/src/styles/*`：拆分 `library.css`（无 Preflight）；变量改为 `.be-editor-root/#be-ui-layer-root`；补只读样式。
  - `packages/editor/vite.lib.config.ts`、`package.json`、`src/lib.ts`：lib CSS 走 Tailwind 处理，补 `style` 与 `./style.css` 导出。
  - `apps/playground/src/scenes/external-document/cmsCodec.ts`、`pages/ExternalDocumentScenePage.vue`、`router.ts`：新增外部块文档接入场景。
- 验证命令：
  - `pnpm --filter @block-editor/editor test`
  - `pnpm --filter @block-editor/editor exec tsc --noEmit`
  - `pnpm --filter @block-editor/editor build:npm`
  - `pnpm --filter @block-editor/editor build:lib`
  - `pnpm --filter block-editor-playground build`
- 验证结果：
  - 单测 32/32 通过；editor tsc 通过；npm/lib/playground 构建通过。
  - lib CSS 无 `@apply` 残留、无 Preflight；npm CSS 无 Preflight。
  - Playground 外部文档场景实测：11→12 个外部块往返稳定、divider id 保留、图片 `file_demo_cover` 原始值保留且展示为 data URI、只读态 `contenteditable=false` 且工具栏/柄隐藏、明暗主题正常。
- 文档更新：`docs/usage/standalone-integration.md`（新增）、`docs/usage/release-artifacts.md`、`docs/usage/getting-started.md`、`docs/usage/configuration.md`、`docs/developer/architecture.md`、`docs/developer/call-chains.md`、`packages/editor/README.md`、`docs/.vitepress/config.mts`
- 风险与待办：
  - 知识库 schema 的 marks/任务列表/Callout/附件块仍需 G11 决策，附件块目前没有通用节点，建议宿主保留在正文外。
  - auth-zero 真实接入（G9/G10）需在该仓库执行，本仓库只提供通用能力与示例。
  - 多编辑器实例不同主题共用 `#be-ui-layer-root` 的变量覆盖问题未处理，当前按单实例接入设计。

### 2026-06-03 依赖对齐与 0.0.2 发布包（Phase G 第二批）

- 任务ID：REL-004 / INT-002
- 状态变更：todo -> done
- 功能点分析：
  - auth-zero 侧实测 `@tiptap/extension-*` 被 `^3.18.0` 解析到 v3，顶层导入 v2 core 不存在的导出，Vite 8 构建失败。
  - `@tiptap/pm` 未直接声明，消费方会被自动安装成 v3，与 v2 core 混用。
  - 知识库附件块是宿主私有块，需要通用扩展注入点，不能为它改内核。
- 代码改动：
  - `packages/editor/package.json`：7 个 Tiptap 扩展统一 `^2.27.2`，补 `@tiptap/core@2.27.2`、`@tiptap/pm@2.27.2`，版本升到 `0.0.2`。
  - `apps/playground/package.json`：补 `@tiptap/core` / `@tiptap/pm` 直接依赖，避免 monorepo 内自动 peer 到 v3。
  - 根 `package.json`：新增 `pnpm.overrides` 锁定 `@tiptap/core` / `@tiptap/pm` 为 `2.27.2`。
  - `EditorCore` / `createBlockEditor`：新增 `extensions?: Extensions`，宿主可注入附件等私有节点。
  - `docs/integration/knowledge-base.md`：补充编辑器侧处理结果（依赖修复、0.0.2 产物、附件扩展点）。
  - `docs/usage/standalone-integration.md`：新增「3.3 自定义块（附件、引用卡片等）」。
- 验证命令：
  - `pnpm install`
  - `pnpm --filter @block-editor/editor test`
  - `pnpm --filter @block-editor/editor exec tsc --noEmit`
  - `pnpm --filter block-editor-playground build`
  - `pnpm --filter @block-editor/editor pack:release`
- 验证结果：
  - 安装后 `@tiptap/core`、`@tiptap/pm`、7 个扩展均为 `2.27.2`，lockfile 无 3.20.0 残留。
  - 单测 32/32 通过，tsc 通过，playground 构建通过。
  - `pack:release` 通过：生成 `artifacts/npm/block-editor-editor-0.0.2.tgz`、`artifacts/lib/*`、`manifest.json`（version=0.0.2）；包内 `style.css` 无 Preflight、无 `:root` 变量，`dist/integration/*` 完整。
  - e2e 复跑 34/41 通过，7 项失败集中在表格 toolbar 与 block-handle 菜单点击。经手工核对：block-handle 菜单已改为飞书风格按钮（`be-block-handle-insert-grid-btn` 等），用例仍在查找旧的 `.menu-item/.dropdown-item`，属于既有用例与新菜单漂移；表格 toolbar 的可视条件（空选区不展示）也与用例预期不一致，均非本轮 Phase G 引入。
- 文档更新：`docs/todo/current.md`、`docs/usage/standalone-integration.md`、`docs/integration/knowledge-base.md`、`docs/usage/release-artifacts.md`
- 风险与待办：
  - 发布包仍为 tsc 产物，Node ESM 直接 import 的扩展名问题未改。
  - 快捷键层没有统一 disable 列表，知识库不支持的内联格式仍可通过快捷键触发。

### 2026-06-03 auth-zero 宿主侧接入回填

- 任务ID：INT-003
- 状态变更：todo -> done（G9）；G10 保持 review
- 事实记录：
  - auth-zero `knowledge-manager` 已新增 `src/views/knowledge/editor/knowledgeCodec.ts`、`src/views/knowledge/components/RichBlockEditor.vue`，并替换原 MVP 块编辑器。
  - 宿主 codec 使用 `DocumentCodec<KnowledgeBlockContent>`，列表摊平、图片 `kb-file:<fileId>`、附件块在编辑器外保留。
  - 宿主侧已补 `knowledgeCodec.spec.ts`，并报告 codec 往返与保存/索引链路验收通过。
- 编辑器侧动作：
  - 0.0.2 包已包含宿主需要的 `DocumentCodec` / `createBlockEditor` / `resolveImageSrc` / `editable` / `blockIds`。
  - 新增 `extensions` 注入点，后续附件块可进入正文。
- 风险与待办：
  - auth-zero 当前 vendor 的仍是 0.0.1 本地包，需替换为 `artifacts/npm/block-editor-editor-0.0.2.tgz` 并移除临时 `pnpm.overrides`。
  - 宿主目前在图片 URL 到达后通过 `setDocument` 重挂内容刷新图片，后续可改用 `refreshImageSources()` 避免整篇重挂。
  - G10/G11 仍需联调环境与实际 schema 决策闭环。

### 2026-06-03 块 id 生成与归属收口

- 任务ID：INT-004
- 状态变更：done
- 问题：
  - 旧生成器 `b_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` 随机位数少且长度不稳定，多端同毫秒并发生成有碰撞风险。
  - 只给顶层块补 id，列表项依赖 `${listId}_item${index}` 派生；列表插入/重排会让后续列表项 id 漂移，破坏评论锚点与外部文档映射。
  - 知识库契约是客户端生成 id + 服务端唯一性校验，不是飞书式服务端分配；不能只改生成函数来“变成后台生成”。
- 代码改动：
  - `packages/editor/src/extensions/BlockAnchor.ts`：生成器改为 `b_` + 26 位 Crockford Base32（48-bit 时间 + 80-bit 随机，28 字符）；`collectBlockIdFixes` 同时覆盖顶层块与 `listItem/taskItem`；新增 `remapBlockIds(map)` 命令。
  - `packages/editor/src/integration/createBlockEditor.ts`：实例新增 `remapBlockIds(map)`。
  - `docs/usage/standalone-integration.md`：新增「3.4 块 id 归属：客户端生成还是服务端分配」。
  - `docs/integration/knowledge-base.md`：补 §7.6，明确短期沿用客户端生成，长期切服务端分配需要 idMap + 锚点迁移。
  - `docs/developer/call-chains.md`：更新 block id 链路。
- 验证：
  - `generateBlockId` 单测覆盖前缀、26 位 Crockford Base32、28 长度、200 次无重复；单测 33/33 通过。
  - `tsc --noEmit` 通过。
- 风险与待办：
  - auth-zero 后端 `BlockFactory` 仍生成 `b_` + 63-bit hex，格式与编辑器默认不一致；若服务端只补缺失 id，不影响保存，但建议后续统一。
  - 服务端分配 id 需要后端返回 `idMap` 并同步评论/历史/协同，当前未实施。

### 2026-06-03 ProseMirror 多版本收口（列表编辑报错）

- 任务ID：INT-005
- 状态变更：done
- 现象：
  - 列表项末尾按 Enter 后控制台出现 `DecorationGroup.locals` / `DecorationGroup.eq` 报错；
  - 编辑器 DOM 与模型不同步，外部文档 JSON 停留在变更前。
- 根因：
  - `@tiptap/pm@2.27.2` 实际解析 `prosemirror-view@1.44.0`、`prosemirror-model@1.25.13`；
  - 编辑器直接依赖 `prosemirror-view@^1.31.0` / `model@^1.19.0`，被解析成 `1.41.6` / `1.25.4`；
  - 两套 ProseMirror 的 `Decoration` 构造器不一致，视图层 `instanceof` 判断失败。
- 代码改动：
  - `packages/editor/package.json`：`prosemirror-model@1.25.13`、`prosemirror-state@1.4.4`、`prosemirror-view@1.44.0`、`prosemirror-tables@1.8.5`。
  - 根 `package.json`：`pnpm.overrides` 同步锁定上述版本，避免 monorepo 内再次分叉。
  - 文档：`usage/standalone-integration` 新增「8.1 DecorationGroup 报错」排查；`integration/knowledge-base` 新增 §7.7。
- 验证：
  - `pnpm install` 后 editor 与 `@tiptap/pm` 的四个 ProseMirror 包版本完全一致；
  - Playground 列表项回车/新增不再出现 `DecorationGroup` 报错，列表结构与 JSON 同步更新；
  - 外部文档场景新增列表项获得独立 `b_` ULID，JSON 即时包含新块。
- 风险与待办：
  - 宿主若同时使用 Tiptap 与其它 ProseMirror 依赖，仍需在宿主侧保持同一组版本并 `pnpm dedupe`；
  - 0.0.2 包必须重新安装，旧 vendor 包不含该修复。

### 2026-06-03 协同场景块 id 约束

- 任务ID：INT-006
- 状态变更：done
- 背景：块 id 不只是保存格式，后续要支撑多人协同下的评论锚点、块级引用与知识库映射。
- 设计结论：
  - Yjs 本地优先架构下，块 id 由创建端在写入共享文档前生成（ULID），保存时不再改写；
  - 远端事务（`y-sync$`）只接收来源端 id，接收端不重新分配，避免多端各自修复导致不收敛；
  - `remapBlockIds` 只用于导入/迁移/非协同初始化，不用于协同保存后回填；
  - 后端若必须发号，应改为写入前租约/预分配，把正式 id 作为普通属性写入 CRDT。
- 代码改动：
  - `packages/editor/src/extensions/BlockAnchor.ts`：`appendTransaction` 检测 `y-sync$` 元数据，远端事务直接跳过 id 修复。
  - 文档：`usage/standalone-integration` 新增「9. 协同编辑下的块 id」；`integration/knowledge-base` §7.6 补充协同结论。
- 验证：
  - `tsc --noEmit` 通过；单测 33/33 通过。
  - 本地非协同场景列表回车、新增列表项仍能获得独立 id（手工验证）。
- 风险与待办：
  - 复制/粘贴/拆分的 id 生成仍主要依赖本地 `appendTransaction` 兜底；更严格的做法是在 paste/split 源头重写，需要后续补协同回放用例。
  - 当前未提供多人并发下的块 id 收敛 e2e（需可用的 y-websocket 环境）。

### 2026-06-03 全量可用性冒烟（Phase H 第一批）

- 任务ID：SMOKE-001
- 状态变更：todo -> done（H1–H6）；H7 review
- 测试数据：
  - 新增 `/scenes/large-doc`：221 个外部块，6 张 11×5 表格，150 个列表项，24 组章节，scrollHeight ≈ 15108px。
  - 回归场景图片从 `picsum.photos` 换成本地 data URI，避免外网加载造成的布局漂移与用例抖动。
- 复现的真实问题与修复：
  1. **长文档滚动 handle 悬空**：hover 后滚动 120px，handle 原地不动，目标块已移动 120px。改为滚动先隐藏、停止 120ms 后按最后指针位置重锚；同时监听 window resize / visualViewport / ResizeObserver / 图片字体加载。
  2. **表级 handle 点不到**：handle 在表格左上角外侧，鼠标移过去时先离开表格命中区，hover 即隐藏；mousedown 又让编辑器 blur，`tableBlockHandlePos` 被清空。增加 handle 附近 14px 命中区、mousedown 期间跳过 blur 清理。
  3. **表级菜单/下拉被行列热区拦截**：`toolbar-dropdown-menu` 挂在编辑器容器内，表格热区在全局 overlay 层（z 240080），点击被拦截。下拉统一挂到全局 dropdown 层并设置 pointer-events:auto。
  4. **打开文档即自动保存**：221 块文档 mount 后触发 8 次 onChange，来源是 CodeBlockView 异步语言高亮每次都 dispatch 空事务；`ts` 等别名还会 updateAttributes。加 `preventUpdate`、停止加载时回写语言别名后，mount onChange = 0。
  5. **图片点击 NodeView 重建 553 次**：点击图片后 `setControlsVisible` 修改 figure class，ProseMirror 把 NodeView UI mutation 当成内容变化并重建；同时 `posAtCoords` 落在 atom 图片上会解析到后面的段落。改为 `ignoreMutation: () => true`，图片区域优先 DOM 反查节点。
  6. **表格单元格 handle 滚动不恢复**：`restoreHandleAtPointer` 在表级 handle 可见时直接 return；改为始终按最后指针重派发 hover。
- 测试补充：
  - 新增 H4.1 大数据加载/编辑/文档往返；H4.2 长文档滚动重锚；H4.3 单元格 handle 多行对齐；H4.4 只读；H4.5 单元格 handle 滚动重锚。
  - 修正 H2.3/H2.21 表格工具栏契约（单击单元格不弹、选中文本才弹）；H2.11/H2.22/H3.6 菜单项选择器；H3.11 表级 handle 定位与整表选中断言；H3.12/H3.15 图片 fixture 与截图对齐；H3.2/H3.3 下拉菜单可见性选择器；H3.5 链接 dialog 退场等待；H2.10 redo 断言语义。
- 验证命令：
  - `pnpm --filter @block-editor/editor test`（33/33）
  - `pnpm --filter @block-editor/editor exec tsc --noEmit`
  - `pnpm --filter block-editor-playground test:e2e`（46/46）
  - `pnpm --filter @block-editor/editor pack:release`（11:56 新 tgz）
- 风险与待办：
  - H7：kb-env 首轮拿到的 0.0.2 tgz 是 10:39 旧包（不含 CodeBlockView/block-handle 修复），已重新打包；第三轮知识库复测进行中。
  - 表格单元格 handle 的滚动重锚依赖最后指针位置；如果用户滚动时指针离开编辑区，按产品契约保持隐藏直到再次 hover。
  - 表格菜单与热区的层级关系已修正，但列宽拖拽期间的 handle 跟手仍可能受节流影响，后续可补像素级断言。

### 2026-06-03 知识库 0.0.2 第三轮复测（Phase H 收口）

- 任务ID：SMOKE-002
- 状态变更：review -> done
- 产物：`artifacts/npm/block-editor-editor-0.0.2.tgz`（11:56 包，kb-env 实测；12:06 最终包仅增加下拉菜单内部滚动保护）
- 环境：knowledge-manager standalone（Vite 5313）+ localStorage mock（`kb:doc-mock=1`）+ base mock 5399，auth-zero 源码零修改。
- 结果：**7/7 PASS**
  1. 代码块首帧保存：含 `typescript/json/java/ts` 的文档静置 28.1s，`contentVersion=1` 不变，`ts` 未被改写。
  2. 单元格 handle 滚动：222 块 / 20 张 10 行表格，上下滚 200px 后 handle 跟随指针下单元格，centerError **0px**。
  3. 主 handle 滚动 / resize：滚动 +300px topOffset **1px**；容器 1440→1000px 后 leftOffset 保持 **-60px**。
  4. 表格菜单：7 个菜单项全部可点、未被行列热区拦截；“标题行” TH→TD，“在下方添加”插入表格后空段落。
  5. 图片工具条：点击图片工具条正常，连续切换对齐；NodeView created/removed **0 次**（修复前 553 次）。
  6. 编辑 + 5s 保存 + 刷新：version 1→2 仅 +1，刷新仍为 2；只读下不可输入、无 handle、工具栏隐藏。
  7. 控制台/保存状态：无 JS 错误，`已保存`；5313/5399 已释放。
- 发现的产品语义问题：
  - 表格级菜单“在下方添加”实际插入的是**表格后的空段落**，不是表格行；文案与行为需要产品确认（当前保留实现，未擅自改文案）。
  - 真实窗口 resize 只做了容器宽度 + resize 事件模拟；建议普通浏览器再手工拖拽窗口一次。
- 验证命令：kb-env 手工 standalone 冒烟（详见 `docs/integration/knowledge-base.md` §7.8）。
- 文档更新：`docs/integration/knowledge-base.md`、`docs/todo/current.md`

### 2026-06-03 导出/复制专项收口（Phase A–E）

- 任务ID：EXP-002
- 状态变更：todo -> done
- 样本：`/scenes/large-doc`（221 块，6 张表，150 个列表项）+ `format-compatibility-sample.md` 全格式样本。
- 复现与修复：
  1. **Markdown 表格**：Tiptap 表格带 `colgroup` 且首行在 `tbody`，turndown-plugin-gfm 认不出表头，整表以原始 HTML 输出；单元格 `<p>` 还会产生多行。导出前把全 TH 首行提升 `<thead>`、移除 `colgroup`、拍平单元格多段为单行，输出 GFM 表格。
  2. **PDF 空白**：html2pdf UMD 入口在 Vite/ESM 下拿不到 external html2canvas；且 CSS Color 4 的 `color(srgb …)` 让 html2canvas 抛错。改为 html2canvas + jsPDF 自行分页；捕获前把 `color(srgb/display-p3)` 转 `rgba`；排除工具栏/块 handle/代码块语言栏/图片控制条；失败降级浏览器打印。
  3. **复制纯文本无结构**：新增 `serializeClipboardText(slice)`，`text/html` 保留 DOM，`text/plain` 输出标题/列表/任务/表格/代码块/链接的 Markdown 风格文本。
- 验证：
  - H4.6 Markdown 表格导出→再导入仍为表格；
  - H4.7 PDF 14 页、4.7MB、抽页检查标题/表格/正文可见；
  - H4.8 复制事件含 `text/html` + `text/plain`，纯文本含 GFM 表格与列表；
  - H4.9 格式兼容样本全格式导入→导出通过；
  - e2e 全量 58/58，单测 33/33。
- 文档：`docs/usage/export-copy-matrix.md`、`format-compatibility-sample.md` 第 11 节、`call-chains.md` §45–§47。
- 剩余：
  - Phase F 的 F4/F8/F13/F16 需要产品确认表格菜单分组、工具栏互斥、多单元格批量操作；
  - G10 仍需 docx 导入/版本冲突/预签名图片刷新联调；G11 schema 决策依赖产品/后端。

### 2026-06-03 表格工具栏分层与多单元格选择（F8/F16）

- 任务ID：TBL-002
- 状态变更：todo -> done
- 功能点：
  1. 表格工具栏只在 CellSelection / 整表 NodeSelection 时出现；单元格内文本选区只显示文本工具栏，避免两套工具栏抢焦点。
  2. 新增 `TableRangeSelection`：Shift+点击单元格形成矩形 CellSelection，补充多单元格区域选择入口。
- 代码改动：
  - `packages/editor/src/ui/menus/TableBubbleMenu.ts`：`shouldShowToolbar` 只认 CellSelection / table NodeSelection。
  - `packages/editor/src/extensions/TableRangeSelection.ts`：Shift+点击矩形选区。
  - `EditorCore` 注册扩展。
  - `useSceneEditor` 暴露 `window.__sceneEditor` 供 e2e 读取 selection。
- 测试：
  - H2.3/H2.21 改为单元格选区触发表格工具栏；
  - 新增 H4.11 Shift+点击矩形 CellSelection；
  - e2e 58/58、单测 33/33。
- 风险：F4/F13 的表级菜单分组（同步块/缩进/剪切/分享/保存模板）仍需产品规格；F8/F16 已完成。

### 2026-06-03 表级五组菜单与 G11 降级决策（F4/F13/G11）

- 任务ID：TBL-003 / KB-004
- 状态变更：F4/F13/G11 -> done（G10 待联调）
- F4/F13：
  - 表级菜单改为五组：同步块/缩进；剪切/复制/删除；分享/保存模板/复制链接；标题行/标题列/均分列宽；在下方添加。
  - 新增 `onBlockAction` 宿主桥接（`createBlockEditor` 选项），同步块/保存模板可交给宿主；未接宿主时分别降级复制链接/JSON。
  - 新增 `TableIndent`（0–4 视觉缩进，DOM `data-indent` + margin-left）；说明：知识库 codec 暂不持久化 indent。
  - 新增 `TableRangeSelection`：Shift+点击矩形 CellSelection。
  - 测试 H4.12 五组入口/缩进、H4.13 剪切删表、H4.14/15 宿主 action。
- G11：
  - 决策：不扩知识库 schema，marks/任务/Callout/附件采用有损降级 + UI 显式隐藏；
  - 记录于 `docs/integration/knowledge-base.md` §7.9，含 hiddenCommands 配置示例。
- 验证：e2e 58/58、单测 33/33、build/docs 通过。
- 剩余：G10 docx 导入与真实版本冲突需要联调环境（用户已确认有环境，待提供 URL/token/接口）。

### 2026-06-03 G10 本地真实联调（docx 导入 / 版本冲突 / 图片刷新）

- 任务ID：KB-005
- 状态变更：partial -> done
- 环境：本地 `http://localhost:5175`（auth-zero 基座 + knowledge-manager 微应用，运行中）+ 本地 9005 后端；登录 `admin`（本地 dev 密码由用户提供），未动线上。
- 证据：
  1. **docx 导入**：上传 `g10-import-smoke.docx`（标题 + 正文 + 2 列表项 + 2×2 表格），导入后节点 `node=11`，标题/正文/列表/表格/附件均渲染，目录从 3 篇变 4 篇，状态“已索引”。
  2. **版本冲突**：两个标签页同时打开 node=11；A 页修改并保存（contentVersion 1→2）；B 页基于旧版本修改，5s 后出现“版本冲突 / 文档已被他人修改”提示，未覆盖 A 内容；点“重新加载”后恢复 A 的 `[tabA]`，冲突提示消失。
  3. **图片刷新**：H4.10 已通过（展示地址更新，文档仍保留 fileId）。
- 结论：G10 的 docx 导入、真实 50001017 冲突、图片刷新三项闭环；本地 dev 库未被重置，线上未触碰。
- 备注：导入测试 fixture 保存在 `artifacts/g10-import-smoke.docx`（未进 npm 包）。

### 2026-06-03 知识库图片点击/保存 URL 过长（IMG-001）

- 环境：本地 5175 + 5180 + 9005，真实知识库文档。
- 复现：
  - 图片节点 `src` 为空（回落页面 URL），宽高 0，点击无反应；
  - 粘贴 data URL 图片后保存，后端返回 `第 3 个块 image.url 过长`（限制 1024）。
- 根因：
  1. 本地 knowledge-manager 仍用 `@block-editor/editor@0.0.1`，缺少 0.0.2 图片 NodeView 修复；
  2. `RichBlockEditor` 只在文档变更时重挂内容，异步预签名 URL 到达后未刷新图片 `src`；
  3. 知识库保存链路把 data/blob URL 原样写入 `image.url`，超过后端 1024 限制。
- 修复：
  - 本地依赖升级到 `vendor/block-editor-editor-0.0.2.tgz`；
  - `RichBlockEditor` 在 `imageUrls` 变化时调用 `refreshImageSources()`；
  - `useKnowledgeDocEditor` 保存前把 data/blob 图片上传到 `/file/upload`，正文只存 `fileId`，按 URL 缓存上传结果。
- 验证（本地真实 KB）：
  - 图片正常显示（naturalWidth > 0），点击出现对齐工具条，NodeView 重建 0 次；
  - 85KB data URL 图片粘贴后自动保存成功，节点为 `{type:'image', fileId:'…'}`，`url` 为空，contentVersion 1；
  - 刷新后图片通过预签名 URL 正常渲染。
- 说明：改动位于本地 auth-zero `micro-apps/knowledge-manager`（未改线上）；block-editor 包本身未为本问题新增改动。

### 2026-06-03 知识库导入列表清洗（IMPORT-001）

- 环境：本地 knowledge-manager（5175/5180）+ 真实导入文档。
- 现象：导入后列表出现空圆点，编号项全部显示 1.。
- 根因：
  - 后端 Markdown/TXT 解析把每个列表行拆成独立块，空行列表生成空块；
  - 前端 codec 只合并连续同类型块，被段落/空块隔开后编号重置。
- 修复：`knowledgeCodec.toEditor` 过滤空列表项；编号列表跨单段落继续编号，遇到连续两段/标题/图片/表格/代码/引用/分割线时重置。
- 验证：
  - `knowledgeCodec.spec.ts` 11/11；
  - 本地真实文档重载后空圆点 0，编号连续（1,2,3…）。
- 备注：后端 `TextDocumentParser` 仍会产生空列表块，前端已过滤；建议后续服务端同步跳过。

### 2026-06-03 模态弹窗 handle 穿透（HANDLE-002）

- 现象：版本历史/链接弹窗打开时，block handle 浮在弹窗按钮上。
- 根因：`.be-dialog-overlay` z-index 9999，低于 block handle 240050 / 表格热区 / 工具栏层。
- 修复：
  - 对话框遮罩提升到 `240300`，高于编辑器 chrome；
  - `BlockHandleView` 监听 `.be-dialog-overlay`/`.el-overlay`/`[aria-modal]`/`dialog[open]` 等模态节点，打开时立即隐藏 handle/menu/表格 chrome；
  - 监听 `focusin` 到弹窗时同样隐藏，关闭后不自动恢复，等待下一次 hover。
- 验证：
  - 新增 H4.16：弹窗 z-index > 240050，鼠标移回正文后可见 handle 数 = 0；
  - auth-zero 本地版本历史弹窗实测 overlay z 240300、handle 0；
  - e2e 58/58。

### 2026-06-03 多选描边裁剪 / DOCX 样式（STYLE-001）

- 多选描边：`BlockMultiSelect` overlay 容器 `overflow:hidden`，右侧/底部 1px outline 被裁；改为 visible，overlay 内缩 1px。新增 H4.17。
- DOCX 样式：
  - 后端 `Block` 增加块级 `align/bold/italic/underline`，`BlockDocumentValidator` 校验/归一化；
  - `DocxDocumentParser` 识别居中标题、中文小节、黑体、右对齐、整段加粗；清理 NBSP 空段；
  - 前端 model/codec 支持块级对齐与 marks，保存可往返。
- 验证（本地重新解析 `讲话稿 (2).docx`）：
  - 3 个居中 H1、3 个 H2 小节、右对齐签名；
  - 新增导入 2762 字，保存后 contentVersion +1，align/bold 保留；
  - knowledgeCodec 单测 13/13。
- 限制：混合行内 marks 仍按整段降级；旧文档需重新导入才带样式。

### 2026-06-03 文档树行样式（TREE-001）

- 现象：树行 hover/选中区域只覆盖文字，右侧更多按钮不贴行尾。
- 根因：`.doc-tree__row` 未设置宽度，作为 flex item 由内容撑开。
- 修复：`width: 100%; box-sizing: border-box;`。
- 验证：行宽与 `.el-tree-node__content` 一致，更多按钮在行尾；选中当前文档高亮正常。

### 2026-06-03 表格插入尺寸选择器（TABLE-INSERT-001）

- 现象：表格插入固定 3×3、无表头，操作路径藏在更多菜单，和飞书差距大。
- 修复：新增 `openTableInsertPicker`（8×10 网格、hover 显示 列×行、首行表头、表格后补空段落）；工具栏/斜杠/block handle 统一接入。
- 验证：新增 H4.18，选择 3×4 后插入 4 行 3 列；e2e 59/59。

### 2026-06-03 表格行列插入加号/光标（TABLE-EDGE-001）

- 根因：插入按钮所在 overlay 层 pointer-events:none 未恢复；轴热区挡住触发；插入前强制选首格。
- 修复：按钮 pointer-events:auto、圆点扩大命中区、按钮附近保持 affordance、轴热区按坐标识别边界、插入时保留原选区映射。
- 验证：H4.19/H4.20 行/列插入后光标留在原单元格；e2e 60/60。

### 2026-06-03 表格 chrome 降噪（TABLE-CHROME-001）

- 问题：表格 hover 时满表圆点/蓝条，与加号、轴热区互相遮挡，体验差。
- 优化：隐藏边界圆点，仅保留边缘加号；轴热区默认透明；加号 pointer-events:auto；插入后保持选区。
- 验证：H4.19/H4.20，e2e 60/60。
- 建议：后续将表格 chrome 抽为独立状态机（hover/axis/insert/selection）再继续对齐飞书。

### 2026-06-03 表格视觉对齐飞书（TABLE-STYLE-001）

- 参考飞书表格：8px cell padding、100px 列宽、透明表头、浅灰 1px 网格、无常驻圆点/轴条。
- 调整编辑器表格 CSS，并隐藏常驻插入圆点、轴热区默认透明。
- 验证：本地表格场景视觉对比通过；e2e 60/60。

### 2026-06-03 表格首列点击被框选拦截（TABLE-HIT-001）

- 原因：marquee 起始带覆盖正文左侧 56px，首列表格单元格落在带内。
- 修复：`BlockMultiSelect.handleMouseDown` 跳过 table 内目标。
- 验证：H2.3/H2.21 恢复通过；e2e 60/60。

### 2026-06-03 表格按飞书 computed style 对齐（TABLE-FEISHU-001）

- 飞书实测：100px 列宽、41px 行高、8px padding、12px/21.6px 字体、上/右/下 1px #dee0e3 边框、无外框、透明表头、separate + border-spacing 0。
- 已按这些参数重写表格 CSS；深色主题单独覆盖边框色。
- 验证：H2.3/H2.21/H4.19/H4.20 通过，e2e 60/60。

### 2026-06-03 Vite 预打包缓存导致旧样式（CACHE-001）

- 现象：包已更新，页面仍显示旧表格 dots/旧控件。
- 原因：knowledge-manager `.output/.vite` 预打包缓存未失效。
- 处理：删除 `.output/.vite`、`node_modules/.vite` 后重启 dev；已在本地验证表格宽度 700px、4 行 41px、无 dots。

### 2026-06-03 表格交互重写计划（TABLE-REWRITE-000）

- 决策：只重写表格交互层，不动块模型/codec/导入导出/协同 ID。
- 计划文档：`docs/developer/table-interaction-rewrite.md`
- 状态：planning -> ready，待按 Phase 1 开始。
- 验收：飞书视觉参数、边缘单态 chrome、行列插入/选择、无重复 overlay、e2e 全绿。

### 2026-06-03 文件命名规范（NAMING-001）

- 新增 `AGENTS.md` 作为智能体入口约定。
- `docs/developer/execution-workflow-standard.md` 增加 §9：新增文件/目录统一小写 ASCII + 横杆（kebab-case），禁止驼峰/下划线/中文/空格；框架强制文件例外。
- `table-interaction-rewrite.md` 中计划模块文件同步改为 kebab-case。

### 2026-06-03 表格交互重写 Phase 1–4（TABLE-REWRITE-001）

- 新模块：`extensions/table-interaction/*`（kebab-case），单 overlay + 四态状态机。
- 默认 `tableChrome: 'next'`；旧实现可回退 `'legacy'`。
- 已接管：上/左边缘 hover、+ 插入行列、保留光标、行/列选择与拖拽。
- 旧 block-handle 表格边缘逻辑在 next 模式关闭，物理删除留到 Phase 5。
- 验证：e2e 60/60（H4.19/H4.20/H4.21 新增，H3.14/H4.2 按新契约更新）。

### 2026-06-03 表格工具栏触发契约（TABLE-TOOLBAR-001）

- 产品确认：光标在表格内即显示表格工具栏（含单元格编辑态），不再要求 CellSelection。
- 修改 `TableBubbleMenu.shouldShowToolbar`；H2.3/H2.21 更新。
- 验证：H2.3/H2.21/H3.11/H4.12 通过；e2e 全量待复跑。

### 2026-06-03 插入表格被顶部工具栏裁切（TABLE-SCROLL-001）

- 问题：插入/聚焦表格后表格顶部落在工具栏下方甚至视口外，看起来被裁切。
- 修复：表格插入后按滚动容器把表格顶部滚到工具栏下方 84px；滚动容器增加 `scroll-padding-top: 84px`。
- 验证：H4.18/H4.19/H4.20 通过，e2e 60/60。
