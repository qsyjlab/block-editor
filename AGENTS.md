# Agent 约定

本文件是 AI/执行者的入口约定；流程细节以 `docs/developer/execution-workflow-standard.md` 为准。

## 文件命名（强制）

新增文件、目录、脚本、文档、样式统一使用**小写 ASCII + 横杆（kebab-case）**：

- 文档：`table-interaction.md`、`export-copy-matrix.md`
- 代码：`table-interaction-controller.ts`、`table-geometry.ts`
- 样式：`table-interaction.css`

禁止驼峰、下划线、中文、空格、大小写混用。

例外：框架/工具强制文件（`package.json`、`vite.config.ts`、`index.ts`、`README.md`、`AGENTS.md`），以及需要逐步迁移的既有文件。

## 执行要求

1. 先读 `docs/developer/execution-workflow-standard.md` 与 `docs/developer/doc-update-policy.md`。
2. 需求先拆 TODO/Phase，再改代码。
3. 改完同步 `docs/usage/*`、`docs/developer/*`、`docs/developer/call-chains.md`、`docs/todo/current.md`。
4. 表格交互重写按 `docs/developer/table-interaction-rewrite.md` 执行。
