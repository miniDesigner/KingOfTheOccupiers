# docs/archive · 历史文档归档索引

> 归档日期：2026-11-30。归档口径：保留当前真相源与仍在执行的材料，其余历史方案/审计/旧版设计稿按**原分类**移入本目录。
> 本次为纯文档归位，**未改动任何业务数值、配置、素材或运行时代码**（仅同步修正引用路径与注释）。

## 1. 保留在原位（未归档）

| 路径 | 保留理由 |
| --- | --- |
| `docs/art/ART-STYLE.md` | 美术风格唯一真相源，README、渲染层注释、多个工具脚本引用 |
| `docs/business/BUSINESS-PLAN.html` | 商业计划书唯一真相源，导出脚本只读此文件 |
| `docs/project/CHECKLIST.md`、`docs/project/GIT-SYNC.md` | 工程交付与同步的现行文档 |
| `docs/申报/`（全套） | 软著/版署申报材料与截图，内部相对链接保持原样 |

## 2. 归档清单（原路径 → 新路径）

### art/（16 份）

| 原路径 | 文件 | 状态 |
| --- | --- | --- |
| `docs/art/ART-ASSET-AUDIT.md` | `archive/art/ART-ASSET-AUDIT.md` | 2026-11-19 素材盘点审计 |
| `docs/art/ART-BATCH-PLAN-94.md` | `archive/art/ART-BATCH-PLAN-94.md` | 94 批次出图计划 |
| `docs/art/ART-BOARD-ART-PLAN.md` | `archive/art/ART-BOARD-ART-PLAN.md` | 棋盘 V2 方案（调整中） |
| `docs/art/ART-BOARD-ART-PLAN-V3.md` | `archive/art/ART-BOARD-ART-PLAN-V3.md` | 棋盘 V3 方案（待确认稿） |
| `docs/art/ART-BUILDINGS-PLAN.md` | `archive/art/ART-BUILDINGS-PLAN.md` | 建筑出图计划 |
| `docs/art/ART-FX-ANIMATION-PLAN.md` | `archive/art/ART-FX-ANIMATION-PLAN.md` | 特效动画方案 |
| `docs/art/ART-MOUNTAIN-2.5D-PROPOSAL.md` | `archive/art/ART-MOUNTAIN-2.5D-PROPOSAL.md` | 山脉 2.5D 提案（已落地） |
| `docs/art/ART-RESULT-BATTLE-BG-PLAN.md` | `archive/art/ART-RESULT-BATTLE-BG-PLAN.md` | 结算背景方案（已落地） |
| `docs/art/ART-UNIT-BATTLE-ANIMATION.md` | `archive/art/ART-UNIT-BATTLE-ANIMATION.md` | 兵种动画规格（渲染层常量已内聚） |
| `docs/art/ART-BARRACKS-PER-UNIT-PROPOSAL.md` | `archive/art/ART-BARRACKS-PER-UNIT-PROPOSAL.md` | 40 座兵营方案（已交付） |
| `docs/art/ART-BARRACKS-FULL-REDRAW-PROPOSAL.md` | `archive/art/ART-BARRACKS-FULL-REDRAW-PROPOSAL.md` | 兵营彻底重绘方案（被后续版本取代） |
| `docs/art/ART-BARRACKS-WESTERN-FANTASY-REDRAW.md` | `archive/art/ART-BARRACKS-WESTERN-FANTASY-REDRAW.md` | 26 座西幻重绘（已交付） |
| `docs/art/ART-BARRACKS-V2-NONBUILDING-REDRAW.md` | `archive/art/ART-BARRACKS-V2-NONBUILDING-REDRAW.md` | 兵营 V2 去房屋化（已接入；提示词脚本仍读此文） |
| `docs/art/RESOURCE-PLACEHOLDER-AUDIT.md` | `archive/art/RESOURCE-PLACEHOLDER-AUDIT.md` | 占位资源审计 |
| `docs/art/TILE-REMAKE-PLAN.md` | `archive/art/TILE-REMAKE-PLAN.md` | 地块重做计划 |
| `docs/art/placeholder-audit.csv` | `archive/art/placeholder-audit.csv` | 审计导出快照 |

### ui/（9 份）

| 原路径 | 文件 |
| --- | --- |
| `docs/ui/UI-LAYOUT-PLAN.md` | `archive/ui/UI-LAYOUT-PLAN.md` |
| `docs/ui/UI-VISUAL-AUDIT.md` | `archive/ui/UI-VISUAL-AUDIT.md` |
| `docs/ui/UI-SCREENS.md` | `archive/ui/UI-SCREENS.md` |
| `docs/ui/layout-grid.html` / `layout-grid-v2.html` / `layout-grid.png` | `archive/ui/` 同名 |
| `docs/ui/battle-grid.html` | `archive/ui/battle-grid.html` |
| `docs/ui/component-grid.html` / `component-grid.png` | `archive/ui/` 同名 |

### business/（2 份）

| 原路径 | 文件 |
| --- | --- |
| `docs/business/BUSINESS-PLAN.docx` / `.pdf` | `archive/business/` 同名（由 HTML 真相源导出） |

## 3. 引用同步记录

- `tools/expand-barracks-v2~v6-prompts.py`：5 处读取路径改为 `docs/archive/art/ART-BARRACKS-V2-NONBUILDING-REDRAW.md`。
- `tools/export-business-plan.py`：`OUT_DIR` 改为 `docs/archive/business`，避免重跑导出时把旧格式产物写回 `docs/business/`。
- `src/system/RenderSystem.js`：5 处注释路径指向 `docs/archive/art|ui/`（仅注释，无运行时影响）。
- `README.md`：工程结构树更新，新增 `archive/` 条目。
- 归档文档内部引用统一改为**仓库根相对路径**（如 `docs/art/ART-STYLE.md`、`docs/archive/ui/UI-SCREENS.md`），避免多一层目录后相对链接失效。
- `.workbuddy/artifacts/` 下的历史报告是当时的快照，保留其原始路径表述，不追溯修改。

## 4. 回滚 / 取回

单个文件取回：`git mv docs/archive/<分类>/<文件> docs/<分类>/<文件>`，并按第 3 节反向修正引用。
整批回滚：`git revert <本次提交>`（纯文件移动 + 路径文本修改，无数据风险）。

## 5. 后续约定

`docs/` 只放**当前有效**文档；方案一旦落地或被取代，按原分类移入 `docs/archive/`，并在本索引追加一行。微信上传已排除整个 `docs/`，归档不影响小游戏包体。
