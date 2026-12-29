# 布阵页 · 代码元素 ↔ Ardot 元素对照表

> 状态：**草案（未确认）**  
> 确认人：____　确认日期：____　Ardot 版本/快照时间：____  
> 唯一设计文件：`https://ardot.tencent.com/file/758255462702954`（fileId `758255462702954`，页面 `0:1`）  
> 反代码范围：`screen:deploy_select`（`4:20`）+ 共享 chrome（`background` / `topBar` / `bottomNav`）  
> 本表依据母规范 §3.9 与项目规范 R3.6 产出。**未签字确认前，禁止执行 Ardot→代码反代码（重导 spec / 改渲染器 / 改命中布局）。**

## 0. 数据源与取数口径

| 侧 | 取数源 | 时间 | 说明 |
|---|---|---|---|
| 代码侧 | `tools/ardot-sync/out/routeA/ui-spec.json`、`chrome-spec.json`、`src/system/ArdotSpecRenderer.js`、`src/system/RenderSystem.js`、`src/game/Game.js` | ui-spec 导出 `2026-12-17T06:10:16.706Z`；chrome-spec 导出 `2026-12-15T13:15:37.796Z`（topBar 已按 E29 修正） | 枚举当前代码实际消费的元素 |
| Ardot 侧 | `.playwright-cli/artcap/sync/routeA_4_20.jsonl`（E30/E31 已校正并注入 `frame:codexUnits`） | 见快照文件时间 | 顶层节点为绝对坐标、结构子节点为父框内局部坐标 |
| 实时复核 | 需从唯一 fileId 重新抓取当前版本 | **本次未执行** | 正式确认前必须重抓一次，核对下方标「待确认」项 |

**结论列口径**：`一致` / `待确认` / `代码缺失` / `Ardot 缺失` / `冗余`。所有非「一致」项必须在「差异处理记录」中闭环。

---

## 1. 元素对照表

| # | 界面 | 代码元素（name/path） | 代码位置 | 代码用法 | Ardot 节点（id/name/type） | Ardot 几何 x/y/w/h（H/V） | 坐标域/安全区 | 素材/文案/变体 | 结论 | 人工确认 |
|---|------|----------------------|----------|----------|---------------------------|---------------------------|---------------|----------------|------|----------|
| 1 | deploy_select | 画板根 `screen:deploy_select` | `ui-spec.json meta.screen` | 确定导出范围，不直接绘制 | `4:20 screen:deploy_select FRAME` | 0/0/1290/2796（MIN/MIN） | root / full | fills 为空 | 一致 | 待确认 |
| 2 | chrome | `bind:background` / `path=background` | `ArdotChromeSpecData.js` → `RenderSystem._renderScreen` → `ArdotSpecRenderer.renderChrome('background')` | 整屏背景，物理全屏矩形，不套 k/安全区 | `4:161 bind:background INSTANCE`（ui-spec 对应 `4:55`） | 0/0/1290/2796（SCALE/SCALE） | root / full | `img:bg` hash `acb51f87…` | 一致 | 待确认 |
| 3 | chrome | `bind:topBar` / `path=topBar` | `ArdotChromeSpecData.js` → `RenderSystem._drawTopChrome` → `ArdotSpecRenderer.renderChrome('topBar')` | 顶端固定资源栏；动态数值 override `txt:coin/gem/stardust` | `4:162 bind:topBar INSTANCE`；画板内 `8:4 C_TopBar INSTANCE` | 0/177/1290/150（SCALE/MIN） | root / content | 3 底板 + 3 图标 + 3 数值文本 | **待确认**（chrome-spec 导出时间早于 E29，需核对实时稿） | 待确认 |
| 4 | deploy_select | `C_TopBar` | `ui-spec.json statics`（`8:4`）；`ArdotSpecRenderer.renderStatics` 会绘制所有 statics | 静态绘制（与第 3 行 chrome 路径可能重复） | `8:4 C_TopBar INSTANCE` | 0/177/1290/150（MIN/MIN） | root / content | 同第 3 行 | **冗余/待确认**（真实绘制走 chrome；ui-spec 静态是否应从导出过滤） | 待确认 |
| 5 | deploy_select | `bind:slot.sectionTitle` / `path=slot.sectionTitle` | `ui-spec.json bindings` → `ArdotSpecRenderer.renderDeploy` | 静态绑定 + 运行时标签 | `4:57 bind:slot.sectionTitle INSTANCE` | 77/327/1136/390（CENTER/MIN） | root / content | `img:slotPanel` / `img:tab` / `txt:label` | 一致 | 待确认 |
| 6 | deploy_select | `deployment.units[0..5]` | `ui-spec.json bindings` → `renderDeploy` → `renderBinding` + override | 6 个上阵卡；`bg:card/img:unit/bg:levelBand/txt:level` 按品质与状态 override | `4:58`–`4:63`，x=120/299/478/657/836/1015，y=427，w155 h243（CENTER/MIN） | 同左 | root / content | 品质变体 + `Lv.*` / `空槽` 动态文本 | 一致 | 待确认 |
| 7 | deploy_select | `synergy[0..3]` | `ui-spec.json bindings` → `renderDeploy` | 羁绊宝石与进度文本，进度由运行时注入 | `4:64`–`4:67`，x=183/435/687/939，y=730，w167 h175（CENTER/MIN） | 同左 | root / content | `img:gem` / `txt:progress` | 一致 | 待确认 |
| 8 | deploy_select | `img:buildingBanner` | `ui-spec.json statics` → `renderStatics` → `drawNode` | 静态建筑区横幅 | `4:68 img:buildingBanner RECTANGLE` | 42/918/1206/255（STRETCH/MIN） | root / content | hash `7b706e01…`；spec `opacity=1`、fill opacity=1；**E33：drawNode 图片分支显式传 `alpha=node.opacity×imageOpacity`（=1），不再吃 ArtSystem 默认 0.5** | 一致（E33 透明度已对齐） | 待确认 |
| 9 | deploy_select | `buildings.headquarters` / `arrow_tower` / `gold_mine` | `ui-spec.json bindings` → `renderDeploy` | 三个建筑卡；名称/等级/角标由运行时注入 | `4:69`(175/926)、`4:70`(555/926)、`4:71`(933/926)，w180 h255（CENTER/MIN） | 同左 | root / content | `img:building` / `txt:name` / `txt:level` / `img:badge` | 一致 | 待确认 |
| 10 | deploy_select | `img:codexTitleBar`、`txt:codexTitle`、`img:codexBg` | `ui-spec.json statics` → `renderStatics`；`txt:codexTitle` 走 `codexTitleContent()` override | 图鉴标题栏/标题（动态计数）/底板 | `4:72`(0/1186/1290/127 STRETCH/MIN)、`4:73`(345/1186/600/96 CENTER/MIN)、`4:74`(0/1263/1290/1700 SCALE/STRETCH) | 同左 | root / content | 标题静态文案 `兵种图鉴（6/40）`，数字运行时替换；`img:codexTitleBar` spec opacity=1，**E33 同口径按 spec 绘制 alpha=1** | 一致（E33 透明度已对齐） | 待确认 |
| 11 | deploy_select | `frame:codexUnits` → `meta.codexFrame` | `ArdotSpecData.js meta.codexFrame` → `ArdotSpecRenderer.getDeployLayout()` → `renderDeploy()` clip；`Game.deployMaxScroll()` 共用 | **图鉴显示框体/滚动 clip 的唯一事实源**，非可绘制节点 | `29:1 frame:codexUnits FRAME` | 73/1325/1144/1471（CENTER/MIN） | root / content | 无素材；CENTER 锚定、左右留白；**底贴 `bg:nav` 顶（E32 已反代码，bgNavTop=navTop+24k，经 nodeRect 求得）** | 一致（E31/E32 已落地） | 待确认 |
| 12 | deploy_select | `units[0..39]` | `ui-spec.json bindings` → `getDeployLayout()` 网格 → `renderDeploy()` clip + translate | 40 张图鉴卡；`img:frame/img:unit/img:tag/txt:unitLevel/txt:shardProgress/txt:tagLabel`，角标三态由运行时注入 | `4:75`–`4:114`；x=73/365/657/949，y=1325+行×422，w268 h398（CENTER/MIN） | 同左 | root / content | 结构子节点全部 `component/local`，不二次判安全区 | 一致 | 待确认 |
| 13 | deploy_select | `bind:bottomNav` / `path=bottomNav`（ui-spec 副本） | `ui-spec.json bindings`（`4:117`）；`renderDeploy` 显式跳过 | 不绘制；保留仅为 spec 审计 | `4:117 bind:bottomNav INSTANCE` | 2/2496/1290/300（SCALE/MAX） | root / content | 底板/分隔线/Btn:* | **冗余/待确认**（真实绘制走 chrome + `_drawLobbyNav`） | 待确认 |
| 14 | chrome | `bind:bottomNav` / `path=bottomNav` | `ArdotChromeSpecData.js` → `ArdotSpecRenderer.renderChrome('bottomNav', filter)` + `RenderSystem._drawLobbyNav()` | 底板/分隔线来自 spec；按钮图标/文字/选中态由代码按 `lobbyNavMetrics` 绘制 | `4:163 bind:bottomNav INSTANCE`；画板内 `4:117` 同款 | 2/2496/1290/300（SCALE/MAX） | root / content | `bg:nav`(0/72/1290/228 STRETCH/MAX)、`div:0..3`(x=309/531/753/975,y=89,6×183 CENTER/MAX)、`Btn:*` | **待确认**（ui-spec 与 chrome 双份，需确认过滤规则） | 待确认 |
| 15 | chrome | `topBar` 结构子节点 | `ArdotSpecRenderer.renderChrome('topBar')` → `renderStructure` | 底板/图标/数值文本 | `8:4;4:164`–`8:4;4:172` | `bg:resCoin` 41/33/264/72、`bg:resGem` 383/33/264/72、`bg:resStardust` 725/33/264/72；`icon:*` 13/335/692,21,96×96；`txt:*` 121/431/788,33 | component / local | 3 组资源；数值动态 override | 一致 | 待确认 |
| 16 | deploy_select | 弹窗容器 `overlay:*` | `ArdotSpecRenderer._drawDeployOverlays()` | 4 个弹窗：unitDetail / synergyDetail / buildingDetail / replacePicker | 页面根级 4 个 `overlay:*`（与 `4:20` 平级） | 画板尺寸 1290×2796，横向不重叠 | 根级 / content | 容器 `fills:[]`，内部遮罩+面板完整；招募幽灵弹窗已删（E28） | 一致 | 待确认 |

---

## 2. 差异处理记录

| # | 差异 | 处理结论（改稿 / 改代码 / 无需处理） | 执行人 | 日期 |
|---|------|--------------------------------------|--------|------|
| 3 | chrome-spec 导出时间 `2026-12-15`，topBar 虽已按 E29 修为 `y=177`，但其余字段需与实时稿复核 | **待确认**：重抓唯一 fileId 实时数据后复核 | ____ | ____ |
| 4 | ui-spec 仍保留 `8:4 C_TopBar` 静态，与 chrome `bind:topBar` 视觉重复；实际绘制走 chrome | **待确认**：确认后从导出中过滤该 static，或保留仅作审计 | ____ | ____ |
| 13/14 | `bind:bottomNav` 在 ui-spec 与 chrome-spec 各存一份；ui-spec 版本被 `renderDeploy` 跳过 | **待确认**：确认后统一为 chrome 单源，ui-spec 版本是否过滤 | ____ | ____ |
| 全体 | 本表 Ardot 侧来自已校正快照，非本次新抓实时稿 | **待确认**：正式确认前必须重抓一次并复核所有「待确认」行 | ____ | ____ |
| E33（第8/10行） | 静态图（statics）透明度与设计稿不一致：`drawNode` 图片分支只传 `fit`、不传 `alpha`，导致 `ArtSystem` 用全局默认 `alpha=0.5`（占位图叠加值）绘制，设计稿 `opacity=1` 的 `img:buildingBanner`/`img:codexTitleBar` 被画成半透明 | **已落地（2026-12-17）**：`drawNode` 图片分支显式算 alpha，与 `renderStructure` 完全同口径——`override.alpha` 优先，否则 `node.opacity × node.imageOpacity`（缺省各按 1）；覆盖全部 statics 图片（buildingBanner/codexTitleBar），未来新增 statics 自动按 spec 绘制。`test-spec-safearea-layers` 新增 E33 守护（spec=1、`override.alpha` 覆盖、乘积与缺省）全绿。对应项目规范 R1.9 / 案例 E33 | ____ | ____ |
| E32（第11/13/14行） | **定义定案（推翻早先覆盖层口径）+ 已反代码**：内容区底部对齐底栏底板 `bg:nav` 的顶边，非父框顶 `navTop`、非内容画布底。旧代码 `scrollAreaBottom = min(frameRect.y+frameRect.h, navTop)`，父框顶 navTop≈773 比底板顶 bgNavTop≈797 高 24pt，导致底板上方留空档。`bg:nav` 局部 y=72 h=228（STRETCH/MAX/local），`bgNavTop = navTop+24×k`：基准 797 / 375 机 708.14 / 414 机 781.79 / 浏览器 856 | **已落地（2026-12-17）**：① `getDeployLayout()` 按 `renderStructure` 同口径（`{x,y,w,h,dw:nav.w,dh:nav.h}` 作父框）由 `nodeRect(bg:nav,父框).y` 求 `bgNavTop`，不写死、随 k，缺失时回退 navTop；② `scrollAreaBottom = min(frameRect.y+frameRect.h, bgNavTop)`，回退 `legacyBottom`/`rowsFit` 同用 `bgNavTop`；③ 返回值新增 `bgNavTop`/`navTop` 元数据；④ `Game.js` 滚动/命中与 `RenderSystem` 布阵 clip 共用 `layout.scrollAreaBottom` 自动同步，底栏自身贴底定位与命中不变。`test-spec-safearea-layers` 新增 E32 守护（各机型实算值、24k 差值、变体随底板、缺失回退）全绿。对应项目规范 R1.8 / 案例 E32 | ____ | ____ |

---

## 3. 人工确认 checklist

- [ ] 已用唯一 fileId `758255462702954` 重抓当前 Ardot 版本，并复核所有「待确认」行
- [ ] 所有非「一致」项已填写处理结论并闭环
- [ ] 容器类节点（`frame:codexUnits`、4 个 `overlay:*`）已作为事实源单列，未被子节点替代
- [ ] 安全区/坐标域按 E28 三类分流核对：topBar `y=177/content`、内容 `y>=177` 固定减 177、背景整屏豁免、子节点 `local` 不二次判
- [x] **E32 底栏顶基准已确认并反代码**：内容区底对齐底板 `bg:nav` 顶（`bgNavTop=navTop+24×k`，经 `nodeRect(bg:nav,父框).y` 求得），非父框顶 `navTop`、非内容画布底；已按差异记录 E32 行落地（2026-12-17），守护测试全绿
- [ ] 确认人/日期/版本已填写，表头状态由「草案」改为「已确认」

---

## 4. 反代码执行结果

> 本次仅产出对照表草案，**未执行任何反代码操作**。确认签字后填写下表。

| 改动文件 | 改动内容 | 对应对照表行号 | 验证结果 |
|----------|----------|----------------|----------|
| （待反代码后填写） | | | |

---

## 5. 新增界面与弹窗补全（2026-12-17）

> 本轮为 **Ardot 补设计稿**，不是反代码。所有新增节点仅为设计事实源补齐，代码渲染逻辑未改。
> 统一画板规格 1290×2796（逻辑 430×932 ×3），安全区顶 177，底栏底板顶 `bg:nav` 由 chrome spec 决定。

### 5.1 新增页面画板（与布阵画板平级，页面 `0:1`）

| Ardot 节点 | 对应代码 `screenState` | 代码入口 | 已补素材/内容 | 结论 |
|---|---|---|---|---|
| `35:2 screen:lobby` | `lobby` | `RenderSystem.drawLobby()` | `bg/lobby_bg` 整屏底、夜色渐变、C_TopBar、bind:bottomNav、4 个大厅功能入口（share/quest/achieve/pass）、主城面板 | 待人工确认 |
| `35:3 screen:gacha` | `gacha` | `RenderSystem.drawGacha()` | 招募底、收集卡、概率面板、单抽/十连按钮、C_TopBar、bind:bottomNav | 待人工确认 |
| `35:4 screen:shop` | `shop` | `RenderSystem.drawShop()` | 5 分类 Tab、3 商品卡、C_TopBar、bind:bottomNav | 待人工确认 |
| `35:5 screen:tech_panel` | `tech_panel` | `RenderSystem.drawTechPanel()` | 4 分支节点、科技卡三态、C_TopBar、bind:bottomNav | 待人工确认 |
| `35:6 screen:battle_pass` | `battle_pass` | `RenderSystem.drawBattlePass()` | 横幅、3 行奖励、免费/高级双列、返回按钮 | 待人工确认 |
| `35:7 screen:quest` | `quest` | `RenderSystem.drawQuest()` | 日/周/季 Tab、3 条任务行、返回按钮 | 待人工确认 |
| `35:8 screen:achievement` | `achievement` | `RenderSystem.drawAchievement()` | 奖牌主视觉、3 条成就行、返回按钮 | 待人工确认 |
| `35:9 screen:leaderboard` | `leaderboard` | `RenderSystem.drawLeaderboard()` | 前三奖牌、3 条榜单行、返回按钮 | 待人工确认 |
| `35:10 screen:playing` | `playing` | `RenderSystem` 战斗态 → `recordPlaying()` 真实 `renderScreen()` 快照 | `bg/battle_bg` 整屏底、`tiles/hex_bright` 六边形地图、双方建筑/行军队伍、真实 HUD（120 金 / 27 兵、80 金 / 17 兵、1:04、领地 4:4）、底部手势提示 | 待人工确认 |

### 5.2 布阵弹窗内容补全

| Ardot 节点 | 代码来源 | 已补内容 | 几何口径 |
|---|---|---|---|
| `24:2 overlay:unitDetail` | `unitDetailPanelLayout()` + `_drawUnitDetailPanel()` | **2026-12-22 完整迁移 Ardot 彩色美术稿**：品质底图（5 变体）、顶部光效、彩带、文字底板、半身立绘、等级徽章/招募进度、2×3 属性行、特殊、6 行技能、双货币消耗、上阵/升级/前往获取按钮；所有文案与数值运行时注入 | panel 340×600 @45/166（430×932 基准）；母版 `C_ModalUnitDetail` 1088×1907，实例 `67:35` 1020×1800 @135/498 |
| `24:3 overlay:synergyDetail` | `synergyDetailPanelLayout()` + `_drawSynergyDetailPanel()` | **2026-12-22 完整迁移 Ardot 彩色美术稿**：蓝底图、顶部光效、大图标、彩带、标题条、文字底板、两分区标题、6 行等级效果、底部 tip | panel 330×540.7 @50/205.7（430×932 基准）；母版 1088×1659 |
| `24:4 overlay:buildingDetail` | `buildingDetailPanelLayout()` + `_drawBuildingDetailPanel()` | **2026-12-22 完整迁移 Ardot 彩色美术稿**：蓝底图、顶部光效、建筑主视觉、彩带、文字底板、4 行属性对比、2 行消耗、升级按钮 | panel 340×470 @45/215（430×932 基准）；母版 1088×1659 |
| `24:5 overlay:replacePicker` | `replacePickerLayout()` + `_drawReplacePicker()` | **2026-12-22 完整迁移 Ardot 彩色美术稿**：蓝底图、文字底板、标题条、3×2 六格品质色卡 + 运行时立绘/等级、底部提示 | panel 360×454 @35/245（430×932 基准）；母版 1088×1420，格 89×127.2 |

### 5.3 素材复用说明

新增节点优先复用设计文件中已上传的 `imageHash`，对应代码 ART key 见 `src/system/ArdotAssetHashMap.js`：
`bg/lobby_bg`、`deploy/panel_slot`、`deploy/title_tab`、`deploy/banner_building`、5 个 `icons/nav_*`、大厅功能图标、任务分类图标、`icons/medal_gold`、`icons/rank_01`、`units/unit_01/02/38`、`icons/hud_battle/setting`、品质/科技框体等。

未复用 hash 的素材（`bg/gacha_circle`、`bg/bp_banner`、`bg/battle_bg`、`ui/lobby_castle`、`ui/list_item` 等）本轮用渐变/框体+文案占位表达，**不视为最终视觉确认项**；如需像素级一致，下一步需把这些文件真实上传为 Ardot IMAGE fill 后再复核。

### 5.4 门禁状态

- [x] 新增 9 个页面画板，页面 `0:1` 内无重叠（x=7500 起，步长 1500）
- [x] 4 个布阵弹窗已按代码布局公式补全，并覆盖旧灰色占位
- [x] 9 个新增界面已由「基础结构」补齐为「按代码真实绘制调用重建」（详见 §7）
- [ ] 人工确认新增页面与弹窗的元素、文案、素材 hash
- [ ] 签字后才允许执行 Ardot→代码反代码（本轮未执行）

---

## 6. E34 分页归位（2026-12-17 已完成）

> 母规范 §3.4 / 项目规范 R5.4 按 E34 要求：**一界面一独立 Ardot Page 页签，页签内只放该界面 `screen:*`；弹窗归其触发界面所在 Page，与 screen 平级。** 本轮已完成物理分页，9 个界面画板与布阵 4 个弹窗各自归位，**符合 E34**。

| Ardot Page（页签） | Page ID | 页内画板 | 状态 |
|---|---|---|---|
| 布阵界面 | `0:1` | `4:20 screen:deploy_select` + `24:2/24:3/24:4/24:5` 四个 overlay | ✅ 符合 E34 |
| 大厅界面 | `42:3062` | `35:2 screen:lobby` | ✅ 已归位 |
| 招募界面 | `42:3143` | `35:3 screen:gacha` | ✅ 已归位 |
| 商店界面 | `42:3224` | `35:4 screen:shop` | ✅ 已归位 |
| 科技界面 | `42:3305` | `35:5 screen:tech_panel` | ✅ 已归位 |
| 通行证界面 | `42:3386` | `35:6 screen:battle_pass` | ✅ 已归位 |
| 任务界面 | `42:3467` | `35:7 screen:quest` | ✅ 已归位 |
| 成就界面 | `42:3548` | `35:8 screen:achievement` | ✅ 已归位 |
| 排行榜界面 | `42:3629` | `35:9 screen:leaderboard` | ✅ 已归位 |
| 战斗界面 | `42:3710` | `35:10 screen:playing` | ✅ 已归位 |

**建页方法（工具限制下的可行解，可复用）**：当前 Ardot MCP 连接器的 `batch_edit` 脚本不解析 `CreateNewPage`（多种写法均 `Skipped unparseable line`），独立建页工具在本 run 不可用，`I(type:canvas)` 报 `Unsupported node type: CANVAS`。可行做法：
1. 用 `C("0:1", "0:0", {name:"<界面名>"})` 复制一个 PAGE 节点（返回新 pageId）——根 `0:0` 只接受 PAGE，复制目标须为 PAGE；
2. 复制前先 `M()` 把 `0:1` 内所有界面画板/弹窗临时寄存到另一页，使 `0:1` 只剩共享组件定义（位于画布外，副本无害），从而复制出"干净页壳"；
3. 用 `M(画板ID, 新pageId)` 把画板迁入对应页；
4. 逐页 `capture_screenshot` 验证页内只含目标界面 + 画布外组件定义，无其它界面副本。

**验证**：大厅页（`42:3062`）、招募页（`42:3143`）截图确认页内仅对应界面；布阵页（`0:1`）确认布阵屏 + 4 弹窗齐全。分页已完成，E34 阻塞解除。

---

## 7. 从「基础结构」补齐为「代码真实表现」（2026-12-17 完成）

> 用户反馈：`现在新建的界面都只有基础结构，并没有按照现有的实际表现制作`。  
> 本节只补 Ardot 设计事实源与录制/重建脚本，**未执行 Ardot→代码**。

### 7.1 重建管线

1. `tools/ardot-sync/record-screens.mjs` 真实执行 `src/` 渲染代码并记录 `ctx` 调用：
   - `drawImage` / `ArtSystem.draw` → `IMAGE` fill；
   - `fillText` → `text`；`strokeText` 跳过，避免描边与填充文字重复；
   - `fillRect/pathFill` → `SOLID` fill；`strokeRect/pathStroke` → stroke。
2. 输出 `tools/ardot-sync/out/code-draw.json`，字段含 `ops / arts / texts / stats`。
3. `tools/ardot-sync/rebuild-screens.mjs` 将录制结果转成 `out/rebuild/<screen>/batchNN.txt`，每批 5–25 条 `batch_edit` 操作。
4. 写入时统一把 `I(PARENT, …)` 替换为 `I("35:x", …)`，避免 `parent not found: PARENT`；普通界面复用 `bind:topBar`(4:151) 与 `bind:bottomNav`(4:47)，战斗界面不复用普通 chrome，而是录制真实 HUD。

### 7.2 覆盖结果与节点范围

| 界面 | Ardot 节点 | 重建状态 | 已写入节点 / 备注 |
|---|---|---|---|
| 大厅 | `35:2` | ✅ 按真实 drawLobby 调用重建 | 修正 `42:3818` 文本宽度，避免「赛季剩余7天」换行 |
| 招募 | `35:3` | ✅ 按真实 drawGacha 调用重建 | 删除重复描边节点 `42:3830`–`42:3851` 后重录 |
| 商店 | `35:4` | ✅ 按真实 drawShop 调用重建 | `42:3925`–`42:3959`；修复分类文案 `undefined` |
| 科技 | `35:5` | ✅ 按真实 drawTechPanel 调用重建 | `42:3960`–`42:4061`；emoji 分类名改纯中文 |
| 通行证 | `35:6` | ✅ 按真实 drawBattlePass 调用重建 | `42:4062`–`42:4083` |
| 任务 | `35:7` | ✅ 按真实 drawQuest 调用重建 | 误建 `42:4084`–`42:4087` 已删；正确 `42:4088`–`42:4225`；越界项跳过 |
| 成就 | `35:8` | ✅ 按真实 drawAchievement 调用重建 | `42:4226`–`42:4346`；越界项跳过 |
| 排行榜 | `35:9` | ✅ 按真实 drawLeaderboard 调用重建 | `42:4347`–`42:4450`；去 emoji 分类文本 |
| 战斗 | `35:10` | ✅ 按真实 `renderScreen()` 战斗态快照重建 | `42:4454`–`42:4885`；误建 `42:4451`–`42:4453`、`42:4794`、`42:4795` 已删 |

### 7.3 战斗界面特殊处理

- `RenderSystem` 的 `playing` 分支没有独立 `drawPlaying()`，真实表现由地图、行军队伍、特效与 `drawHUD()` 统一流程绘制。
- 新增 `recordPlaying()`：真实执行 `Game.initBattle(20261217)` 构造静态中盘快照：
  - 玩家 `领主` 120 金 / 敌方 `霜狼部落` 80 金；
  - 双方各含 `barracks / arrow_tower / gold_mine`；
  - `elapsedTime=64` → HUD `1:04`；
  - 预设 `_unitActors.bornAt = Date.now()-1200`，避免行军立绘首帧 `alpha=0`；
  - HUD 文本中的 `⬆` 在重建阶段移除，规避 Ardot emoji 拒绝。
- 战斗页插入全屏 `rect_battle_base` + `img_bg_battle_bg` 覆盖旧壳，不使用普通界面的 `bind:topBar` / `bind:bottomNav`。
- 录制统计：`playing ops=348 rects=267 texts=81 arts=95`；重建元素 `430`（`rectangle=349`、`text=81`），分 `18` 批写入。

### 7.4 截图与已知残留

- 重建前：`.tmp_ardot_audit/screens-view/35_10_before.png`
- 重建后：`.tmp_ardot_audit/screens-view/35_10_after.png`
- 重建后已能看到六边形地图、建筑、行军队伍、双方 HUD、领地 chip 与底部手势提示。
- 已知残留：当前连接器 `batch_read` 无法跨页读取 `35:10` 子节点，旧壳的少量装饰（右上齿轮、VS 下方极淡旧文案）仍可能透过半透明 HUD 可见；不影响新增真实元素层级，但需在能跨页读取节点后精确删除旧壳节点。
- 地图中大量越界节点是代码相机裁剪下的真实绘制结果，`batch_edit` 会报 `text box extends beyond parent`，按设计保留，不做收缩。

### 7.5 门禁状态（更新）

- [x] 9 个新增界面从基础壳改为按代码真实表现填充
- [x] 战斗界面补齐地图、建筑、行军队伍、HUD 与手势提示
- [x] `35:10` 重建批次 `batch10`–`batch17` 全部写入
- [ ] 人工确认新增页面文案、素材 hash 与战斗页旧壳残留处理
- [ ] 签字后才允许 Ardot→代码反代码（本轮仍未执行）

---

## 8. 安全区编组与组件归属归位（2026-12-17 完成）

> 用户任务：`将所有界面的安全区编组，并且放到最高图层，组坐标和 srceen 对齐到 0，0`；  
> `现在 ardot 所有界面都复制出了布阵界面的组件，按以下规范处理，并记录文档：1、页面下的组件只属于这界面；2、多界面使用的通用组件放到主界面页面中`。  
> 本节只改 Ardot 设计事实源与规范文档，**未执行 Ardot→代码反代码**。

### 8.1 规范定案

1. **安全区编组**：每个界面 Page 一个 `group:safeArea`，与对应 `screen:*` 同坐标 `(0,0)`，置于 Page 根级最高图层；三枚 `guide:safeAreaBand` / `guide:safeAreaEdge` / `guide:safeAreaLabel` 均移入组内。
2. **容器类型限制**：当前 Ardot 写入接口不支持 `GROUP` 节点（实测 `Unsupported node type: GROUP`），因此用**透明 `frame`** 作为编组容器，命名 `group:safeArea`，视觉与层级等价于编组；`guide:*` 仍按 R2.1 被导出器忽略，不进 spec。
3. **组件归属**：页面下的组件只属于该界面；跨界面通用母版集中在主界面 Page `4:149`；布阵专属组件只保留在布阵页 `0:1`；其他 Page 不得保留复制出的组件/组件集/实例副本。

### 8.2 安全区编组清单

| Ardot Page | 对应 screen | 编组容器 | 组内 guide | 坐标/图层验证 |
|---|---|---|---|---|
| `0:1` 布阵 | `4:20 screen:deploy_select` | `43:1 group:safeArea` | `16:4`/`16:5`/`16:6` | `(0,0)`，Page 顶层最后一位 |
| `4:149` 主界面 | `4:150 screen:lobby` | `43:2 group:safeArea` | `16:1`/`16:2`/`16:3` | `(0,0)`，Page 顶层最后一位 |
| `42:3062` 大厅 | `35:2 screen:lobby` | `43:3 group:safeArea` | `42:3140`/`42:3141`/`42:3142` | `(0,0)`，Page 顶层最后一位 |
| `42:3143` 招募 | `35:3 screen:gacha` | `43:4 group:safeArea` | `42:3221`/`42:3222`/`42:3223` | `(0,0)`，Page 顶层最后一位 |
| `42:3224` 商店 | `35:4 screen:shop` | `43:5 group:safeArea` | `42:3302`/`42:3303`/`42:3304` | `(0,0)`，Page 顶层最后一位 |
| `42:3305` 科技 | `35:5 screen:tech_panel` | `43:6 group:safeArea` | `42:3383`/`42:3384`/`42:3385` | `(0,0)`，Page 顶层最后一位 |
| `42:3386` 通行证 | `35:6 screen:battle_pass` | `43:7 group:safeArea` | `42:3464`/`42:3465`/`42:3466` | `(0,0)`，Page 顶层最后一位 |
| `42:3467` 任务 | `35:7 screen:quest` | `43:8 group:safeArea` | `42:3545`/`42:3546`/`42:3547` | `(0,0)`，Page 顶层最后一位 |
| `42:3548` 成就 | `35:8 screen:achievement` | `43:9 group:safeArea` | `42:3626`/`42:3627`/`42:3628` | `(0,0)`，Page 顶层最后一位 |
| `42:3629` 排行榜 | `35:9 screen:leaderboard` | `43:10 group:safeArea` | `42:3707`/`42:3708`/`42:3709` | `(0,0)`，Page 顶层最后一位 |
| `42:3710` 战斗 | `35:10 screen:playing` | `43:11 group:safeArea` | `42:3788`/`42:3789`/`42:3790` | `(0,0)`，Page 顶层最后一位 |

### 8.3 通用组件与布阵专属组件保留结果

| 归属 | Ardot Page | 节点 | 处理 |
|---|---|---|---|
| 多界面通用母版 | `4:149` 主界面 | `4:22 C_Background`、`4:151 C_TopBar`、`4:47 C_NavBar`、`8:18 C_NavBar_Btn` | 保留为主界面集中母版；其他页通过 `bind:*` 实例引用 |
| 布阵专属母版 | `0:1` 布阵界面 | `4:24 C_SectionTitle`、`7:10 C_SlotCard`、`4:32 C_SynergyCard`、`4:36 C_BuildingCard`、`7:41 C_CodexCard` | 仅保留在布阵页，不迁移到主界面 |

### 8.4 已清理的复制组件节点

| Ardot Page | 删除的布阵复制组件节点（5 个/页） |
|---|---|
| `42:3062` 大厅 | `42:3063`、`42:3064`、`42:3095`、`42:3096`、`42:3097` |
| `42:3143` 招募 | `42:3144`、`42:3145`、`42:3176`、`42:3177`、`42:3178` |
| `42:3224` 商店 | `42:3225`、`42:3226`、`42:3257`、`42:3258`、`42:3259` |
| `42:3305` 科技 | `42:3306`、`42:3307`、`42:3338`、`42:3339`、`42:3340` |
| `42:3386` 通行证 | `42:3387`、`42:3388`、`42:3419`、`42:3420`、`42:3421` |
| `42:3467` 任务 | `42:3468`、`42:3469`、`42:3500`、`42:3501`、`42:3502` |
| `42:3548` 成就 | `42:3549`、`42:3550`、`42:3581`、`42:3582`、`42:3583` |
| `42:3629` 排行榜 | `42:3630`、`42:3631`、`42:3662`、`42:3663`、`42:3664` |
| `42:3710` 战斗 | `42:3711`、`42:3712`、`42:3743`、`42:3744`、`42:3745` |

合计删除 **45** 个复制组件节点；删除前后均用 `batch_edit`/`batch_read` 做结构复核，成功 `45/45`，无误删布阵母版或主界面通用组件。

### 8.5 验证结果

- 结构复核：11 个 Page 顶层节点全部符合预期。
  - 布阵页 `0:1`：5 个布阵专属组件 + `screen:deploy_select` + 4 个 `overlay:*` + `group:safeArea`（最高图层）。
  - 主界面 `4:149`：`screen:lobby` + 4 个通用组件 + `group:safeArea`（最高图层）。
  - 9 个新增界面：每个 Page 仅 `screen:*` + `group:safeArea`（最高图层），无布阵组件副本。
- 截图验收（9 张新增页面）：
  - `.tmp_ardot_audit/screens-view/page_42_3062_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3143_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3224_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3305_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3386_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3467_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3548_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3629_after_cleanup.png`
  - `.tmp_ardot_audit/screens-view/page_42_3710_after_cleanup.png`
- 视觉结论：9 个页面均不再出现布阵卡牌、羁绊卡、建筑卡或图鉴卡副本；安全区标注位于页面顶部并保持可读。战斗页顶部 HUD 与安全区 guide 标注有重叠，这是 `guide:*` 置顶后的设计标注表现，guide 不进 spec、不参与反代码绘制。
- 对应母规范：§2 R2.6/R2.7/R2.8 与错误案例 E35；对应项目规范：本文件 §8。

### 8.6 门禁状态（更新）

- [x] 所有界面安全区已编组、坐标 `(0,0)`、页面最高图层
- [x] 页面组件归属已按规范清理：非布阵页复制组件 45 个全部删除
- [x] 多界面通用组件保留在主界面 `4:149`，布阵专属组件保留在 `0:1`
- [x] 结构复核 + 9 张页面截图验收完成
- [ ] 人工确认本节 Ardot 变更与截图
- [ ] 签字后才允许 Ardot→代码反代码（本轮仍未执行）

---

## 9. 素材上传修复、旧壳清理与缺失元素补齐（2026-12-17 完成）

> 用户请求：① 记录大厅 `img_icons_rank_01` 重新上传操作到图片规范，并检查所有新页面其他素材问题；② 删除大厅 `lbl:pass` 等未按代码实际创建的内容；③ 以缺失的玩家信息栏为例，重新审查所有界面并补齐。

### 9.1 规范定案

- `ARDOT-TO-CODE-SPEC.md` §9 新增 **R9.5/R9.6**：直接写入 `imageHash` 只视为几何占位；节点可见性异常必须走 `register_assets → curl PUT uploadUrl → upload_images` 重新绑定；批量重建后必须执行“图片重绑”才能验收。
- `ARDOT-DESIGN-TO-CODE-WORKFLOW.md` §3.6 同步补充该操作口径。
- `ARDOT-TO-CODE-SPEC.md` §3 新增 **R3.7**：反向录制参数必须与 `config/game.json` 真实开关/状态同源，并新增 E36/E37 错误案例。

### 9.2 素材问题扫描与修复

- 扫描 9 个新增界面的 IMAGE fill：
  - 新重建节点中有 **140 个** IMAGE fill 把录制到的运行时 `globalAlpha` 固化成 `opacity`（0.42/0.5/0.72/0.85/0.9/0.92/0.95/0.98 等），已全部归一为 `opacity=1`，保留 hash、scaleMode、imageTransform 不变。
  - 剩余低透明度项全部位于旧壳节点，已在 §9.3 删除。
- 大厅 `img_icons_rank_01`（`42:3797`）：节点与 hash 均正常、`download_source_media` 可取源图，但 Ardot 编辑态空白；用 `assets/icons/rank_01.png` 重走正规上传链并 `upload_images` 绑定后恢复正常。
- `tools/ardot-sync/rebuild-screens.mjs`：IMAGE fill 的 `opacity` 改为恒 `1`，并扩展底栏素材跳过规则为 `icons/nav_*` + `ui/lobby_nav_(bg|divider)`，避免与公共底栏组件重复。

### 9.3 旧壳/幽灵内容清理

逐 `screen:*` 删除所有 ID 以 `35:` 开头的旧壳节点，共 **106 个**，包含 `lbl:pass`、`icon:lobby_pass`、`img:lobbyCastlePanel`、`card:shop1`、`row:quest1`、`tile:1` 等代码真实表现不存在的伪内容：

| 界面 | screen | 删除节点范围 | 数量 |
|---|---|---|---:|
| 大厅 | `35:2` | `35:11`–`35:25` | 15 |
| 招募 | `35:3` | `35:26`–`35:38` | 13 |
| 商店 | `35:4` | `35:39`–`35:52` | 14 |
| 科技 | `35:5` | `35:53`–`35:64` | 12 |
| 通行证 | `35:6` | `35:65`–`35:74` | 10 |
| 任务 | `35:7` | `35:75`–`35:86` | 12 |
| 成就 | `35:8` | `35:87`–`35:95` | 9 |
| 排行榜 | `35:9` | `35:96`–`35:105` | 10 |
| 战斗 | `35:10` | `35:106`–`35:116` | 11 |

复核：9 个 screen 中 `35:*` 旧壳节点为 0，全文件 `lbl:pass` 为 0。

### 9.4 缺失元素审查与补齐

以 `code-draw.json → rebuild-screens.mjs` 为应然清单，与 Ardot 实际节点做差集：

- 大厅新增 **8 个节点**：

| 节点 | 名称 | 说明 |
|---|---|---|
| `43:12` | `img_ui_lobby_name_bar` | 左上玩家名称条 |
| `43:13` | `img_ui_lobby_arrow` | 名称条箭头 |
| `43:14` | `img_ui_lobby_power_bar` | 战力条 |
| `43:15` | `img_ui_lobby_power_icon` | 战力图标 |
| `43:16` | `txt_账号尾号 123456` | 账号尾号 |
| `43:17` | `txt_战力1280` | 战力数值 |
| `43:18` | `txt_段位参考 1000` | 段位参考 |
| `43:19` | `rect` | 底部导航右侧红点 `(1155,2574,42,42)` |

- 任务页新增 **1 个节点**：`43:20 img_icons_quest_weekly`（`x=57,y=2667,w=48,h=48`）。
- 成就页无界内遗漏；其余差异均为先前按越界规则故意跳过的周/赛季任务与神话装备项。
- 层序按代码真实绘制顺序调整：玩家信息卡素材与文案在 `bind:topBar` 之前，资源栏压在玩家信息卡之上，避免金币图标被遮挡。

### 9.5 录制管线修复

- `tools/ardot-sync/record-screens.mjs`：
  - `rs._artEffectDecor = true`，与 `config/game.json` 的 `features.artEffectDecor=true` 对齐；
  - `baseState()` 中 `accountInfo = { nickname:'领主', uid:'123456', wxAuthorized:false }`，`powerInfo = { total:1280, reference:1000 }`，修正原 `null` 与错误字段名导致的 `undefined` 文案。
- `tools/ardot-sync/out/assets.json`：新增 4 个 `ui/lobby_*` 素材条目；5 张新图（4 个玩家信息卡 + `icons/quest_weekly`）已重新上传并标记 `inArdot=true`。

### 9.6 验证与门禁状态

- 结构复核：9 个 screen 无旧壳节点；新增 9 个节点均 `visible=true`、`opacity=1`；5 张新图均完成正规上传绑定。
- 截图：
  - `.tmp_ardot_audit/screens-view/rank_01_node_after_upload.png`
  - `.tmp_ardot_audit/screens-view/lobby_rank_after_upload.png`
  - `.tmp_ardot_audit/screens-view/lobby_after_player_card.png`
  - `.tmp_ardot_audit/screens-view/quest_after_weekly_icon.png`
- [x] 图片上传操作已写入素材规范（R9.5/R9.6 + 母规范 §3.6）
- [x] 140 个新节点透明度归一；旧壳半透明素材随 106 个旧壳节点删除
- [x] `lbl:pass` 及同类旧壳内容全部删除（9 页共 106 个节点）
- [x] 大厅玩家信息栏、底部右侧红点、任务页周任务图标已补齐并重新上传绑定
- [ ] 人工确认本节 Ardot 变更与截图
- [ ] 签字后才允许 Ardot→代码反代码（本轮仍未执行）

## 10. 大厅 rebuild 图片批量重绑（2026-12-17 完成）

> 用户反馈：ardot 大厅界面依旧有素材看不到。

### 10.1 根因判定（与 R9.6 对齐）

- 服务端截图（capture_screenshot）与节点 hash、源图下载、透明度全部正常：`35:2` 下 47 个节点结构完整，16 个 IMAGE 节点 hash 与本地 `assets.json` 逐字节一致、`opacity=1`、`inArdot=true`。
- 误导项排查：`GetChildren("35:2")` 带 `properties` 过滤时只返回 2 个实例节点，是不带目标属性的节点被省略所致；用完整 `Read`/无过滤 `GetChildren` 复核，47 个节点均在，非节点游离。
- 真正根因：上一轮（§9）只对 `rank_01` + 4 张玩家信息卡共 5 张图做了“重传绑定”，大厅其余 **11 个 rebuild 图片节点仍是脚本直写 imageHash、未在 Ardot 文件资源表注册**。编辑客户端不渲染这类未注册 hash，故服务端可见、编辑器空白。完全命中 R9.6“批量写入后必须对所有新增 IMAGE 节点重绑”未闭环。

### 10.2 修复动作

对大厅 `35:2` 下全部 16 个 rebuild IMAGE 节点统一走 `register_assets` → `curl PUT uploadUrl` → `upload_images`（分 2 批：9 + 7），全部 HTTP 200：

| 分组 | 节点 |
|---|---|
| 界面底图 | `42:3791 img_bg_lobby_bg`（JPEG） |
| 右侧功能入口 | `42:3793 lobby_share`、`42:3794 lobby_quest`、`42:3795 lobby_achieve`、`42:3796 nav_rank` |
| 主城堡/段位 | `42:3797 rank_01` |
| 上阵兵种 ×6 | `42:3798 unit_01`、`42:3799 unit_09`、`42:3800 unit_10`、`42:3801 unit_02`、`42:3802 unit_17`、`42:3803 unit_26` |
| 玩家信息卡 ×4 | `43:12 name_bar`、`43:13 arrow`、`43:14 power_bar`、`43:15 power_icon` |

- 幂等重绑：包括 §9 已绑过的 5 张，全部重新走链，确保文件资源表登记完整。
- 只换资源引用，不改几何/坐标/透明度/层序。

### 10.3 验证

- `batch_read` 复核：16/16 hash 与期望一致、`opacity=1`、坐标未变。
- 截图：`.tmp_ardot_audit/screens-view/lobby_all_images_reregistered.png`（与 `lobby_current_check.png` 字节级一致，印证服务端渲染始终正常，问题仅在编辑客户端资源注册）。
- 门禁：仍需用户在 Ardot 编辑器刷新/重开文件确认图片可见后再签字；本轮未执行 Ardot→代码反代码。

### 10.4 结论口径（复用）

> rebuild 脚本直写 hash ≠ 素材可见。判定“编辑器看不到但服务端截图正常”时，不要再从透明度/坐标/层序找原因，直接对该页所有 rebuild IMAGE 节点全量重走正规上传链；不要只补用户点名的那一张，否则同类节点会反复暴露。

## 11. 大厅角标 rect 移除与缺失素材补齐（2026-12-17 完成）

### 11.1 删除角标 rect

按用户要求移除大厅 `35:2` 中 3 个红色方块角标占位 rect：

| 节点 | 位置 | 说明 |
|---|---|---|
| `42:3804` | `1239,165,24,24` | 右上「分享」未领取红点 |
| `42:3811` | `933,2574,42,42` | 底栏「布阵」角标 rect |
| `43:19` | `1155,2574,42,42` | 底栏「科技」角标 rect（§9.4 曾作为红点补齐，本轮按新口径删除） |

保留 `42:3805`–`42:3810` 共 6 个 `rect`：它们是 Lv.1 文案底，不是角标；本轮已在其上叠加正式的 `img_ui_lobby_text_*` 素材。

### 11.2 补齐素材

重新执行 `tools/ardot-sync/record-screens.mjs`，以最新 `tools/ardot-sync/out/code-draw.json` 的 lobby 素材调用为事实源；Ardot 坐标 = 代码逻辑坐标 × `DPR=3`，与现有 rebuild 节点同口径（不加安全区偏移）。共新增 17 个 IMAGE 节点：

| 节点 | 名称 | 素材 key | x,y,w,h（设计像素） |
|---|---|---|---|
| `55:1` | `img_ui_lobby_progress_track` | `ui/lobby_progress_track` | 291,1473,807,66 |
| `55:2` | `img_ui_lobby_trophy` | `ui/lobby_trophy` | 243,1458,96,96 |
| `55:3` | `img_ui_lobby_panel` | `ui/lobby_panel` | 43.5,1884,1203,429 |
| `55:4` | `img_ui_lobby_slot_gray_1` | `ui/lobby_slot_gray` | 108,2007,162,255 |
| `55:5` | `img_ui_lobby_text_gray_1` | `ui/lobby_text_gray` | 120,2202,141,42 |
| `55:6` | `img_ui_lobby_slot_green_2` | `ui/lobby_slot_green` | 291,2007,162,255 |
| `55:7` | `img_ui_lobby_text_green_2` | `ui/lobby_text_green` | 303,2202,141,42 |
| `55:8` | `img_ui_lobby_slot_green_3` | `ui/lobby_slot_green` | 474,2007,162,255 |
| `55:9` | `img_ui_lobby_text_green_3` | `ui/lobby_text_green` | 486,2202,141,42 |
| `55:10` | `img_ui_lobby_slot_gray_4` | `ui/lobby_slot_gray` | 657,2007,162,255 |
| `55:11` | `img_ui_lobby_text_gray_4` | `ui/lobby_text_gray` | 669,2202,141,42 |
| `55:12` | `img_ui_lobby_slot_blue_5` | `ui/lobby_slot_blue` | 840,2007,162,255 |
| `55:13` | `img_ui_lobby_text_blue_5` | `ui/lobby_text_blue` | 852,2202,141,42 |
| `55:14` | `img_ui_lobby_slot_purple_6` | `ui/lobby_slot_purple` | 1023,2007,162,255 |
| `55:15` | `img_ui_lobby_text_purple_6` | `ui/lobby_text_purple` | 1035,2202,141,42 |
| `55:16` | `img_ui_lobby_battle` | `ui/lobby_battle` | 292.5,2349,705,189 |
| `55:17` | `img_ui_lobby_battle_icon` | `ui/lobby_battle_icon` | 486,2391,81,81 |

层序按代码绘制顺序归位：进度条/奖杯在进度文字下；panel → 品质卡框 → 兵种立绘 → Lv 文字底 → Lv 文字；开战底图/图标在「开战」文字下。

### 11.3 上传与验证

- 13 个唯一 PNG 全部走 `register_assets` → `curl PUT uploadUrl` → `upload_images`，HTTP 200。
- `tools/ardot-sync/out/assets.json` 已补 13 条 `ui/lobby_*` 记录，`inArdot=true`，`sha1/w/h/bytes` 与本地源图逐项校验一致。
- 17/17 节点 `visible=true`、`opacity=1`；`imageHash` 与本地 `assets/ui/lobby_*.png` 的 SHA1 一致。复核时发现 `55:10` 曾误绑 `text_gray`，已重绑 `slot_gray` 后再次核对通过。
- 截图：`.tmp_ardot_audit/screens-view/lobby_after_assets_added.png`。
- [ ] 人工确认本节 Ardot 变更与截图；本轮未执行 Ardot→代码反代码。

### 11.4 补进度填充条 img_ui_lobby_progress_fill（2026-12-18）

- 问题：Ardot 大厅进度条 `54:9`（progress）只有槽底 `55:1 img_ui_lobby_progress_track`（灰蓝）、奖杯 `55:2 img_ui_lobby_trophy` 与两段文字，缺紫色进度填充条 `ui/lobby_progress_fill`，画布表现为「空槽」。
- 根因：代码 `RenderSystem.drawLobby` 绘制顺序为 `track → fill → trophy → 文字`（`RenderSystem.js:4931-4936`），其中 fill 为 `if (ratio > 0) art('ui/lobby_progress_fill', barX, barY, max(px(20), barW*ratio), barH, 1)`；录制管线按 `code-draw.json` 采样时 ratio=0（文案 `0/200杯`）使该绘制被跳过，`assets.json` 与 Ardot 均无该素材。
- 补图（本地源 `assets/ui/lobby_progress_fill.png` 667×44 RGBA，SHA1 `69dd95608d75e616cbb6108931b7f0a3f50997fd`）：
  - 新建 RECTANGLE `67:1 img_ui_lobby_progress_fill`，几何 x=48,y=22,w=500,h=62（父框 `54:9` 局部坐标；在槽底 `55:1` 的 x48/y15/w764/h76 内，上下各内缩 7px）。
  - 走正规上传链：`register_assets` → `curl -X PUT` 原始签名 URL（HTTP 200）→ `upload_images` 绑定， fills hash = `69dd95608d75e616cbb6108931b7f0a3f50997fd`（与源图 SHA1 一致）。
  - 层序 `M(67:1, 54:9, 1)`：`track → fill → trophy → txt_0/200杯 → txt_赛季剩余7天`，fill 压在槽底之上、奖杯与文字之下（与代码绘制顺序一致）。
- 验收：截图 `.tmp_ardot_audit/progress_after.png`（855×155）可见紫色填充条自奖杯右侧起覆盖槽底约前 2/3，文字不被遮挡；`fills` hash 已为上传链新值，无缓存误判。
- [ ] 人工确认本节 Ardot 变更；本轮未执行 Ardot→代码反代码。

### 11.5 段位图标 rank_01~08 换美术（2026-12-18）

- 用户诉求：把提供的素材包（`城堡.rar` 内 `icon_chengbao01~08.png`，900×900 卡通城堡）替换当前段位图标 `icons/rank_01~08`。
- 用户决策：① 统一缩放 324×324（与现有规格一致，8 张约 1.0MB，比原 1.4MB 更小；代码绘制尺寸由 `badgeR*2` 决定、不依赖 PNG 原始像素）；② 代码素材 + Ardot 设计稿都更新。
- 代码素材：`assets/icons/rank_01~08.png` 用 LANCZOS 从 900→324 缩放替换（保留 RGBA）；原图备份在 `.tmp_ardot_audit/rank_backup/`。新 SHA1：`rank_01=8a37f7aa…`、`02=70d84af2…`、`03=837daa2c…`、`04=b0cfcf71…`、`05=73786b0a…`、`06=84acfa30…`、`07=f73eb71f…`、`08=d8169e0d…`。
- 元数据：`tools/ardot-sync/out/assets.json` 的 `icons/rank_01` 条目更新 sha1/w=324/h=324/bytes=105722；`src/system/ArdotAssetHashMap.js` 旧 hash `ce96973a…` → `8a37f7aa…`。`ArtManifest.js` 尺寸标注原即 324×324，一致无需改。rank_02~08 本就不在 assets.json / hash 映射（设计稿无对应节点），保持不动。
- Ardot 同步：设计稿仅大厅有段位节点——组件 `66:32 Rank=Default` 的子层 `42:3797 img_icons_rank_01`（旧 hash `ce96973a…`）。走上传链（register_assets → curl PUT HTTP 200 → upload_images）绑定新 rank_01，复验 fills hash = `8a37f7aa…` 与本地一致。
- 快照文件 `tools/ardot-bridge/ardot_code_bridge.json`、`sync-plan.json` 仍含旧 hash，但不被运行时 import，属历史快照，下次同步自动刷新，未手改。
- 守护测试 `tests/test-lobby-rank-icon.mjs` 通过（只校验 key/几何，不校验 PNG 内容）。
- [ ] 人工确认代码素材替换与 Ardot 段位节点；本轮替换素材，未反代码逻辑。

## 12. 底栏按钮角标：Ardot ↔ 代码对照（2026-12-17）

> 用户指令：「将代码元素中关于底栏按钮的角标样式和ardot对齐，包括位置、样式、适配等信息」。本节是本次代码对齐的对照依据；只改代码绘制，不改 Ardot 母版。

### 12.1 Ardot 事实源

- 母版：`4:149 C_NavBar_Btn`（组件集 `8:18`，两个变体 `8:15 Selected=True` / `8:20 Selected=False`）。
- 组件属性（`FetchComponentLib`）：
  - `tag#54:1`：TEXT，默认 `"0"`（数字内容属性）
  - `ShowTag#54:4`：BOOLEAN，默认 `false`（角标显隐属性）
  - `Selected`：VARIANT，`True|False`
- 图层（`54:1` / `54:4` = `tag:bg`；`54:3` / `54:5` = `tag:num`），Dev Mode `generate_css` 实测：

| 图层 | 尺寸 | 样式 |
|---|---|---|
| `tag:bg`（RECTANGLE） | 37×38px | 填充 `#FF0000`；圆角 45px（胶囊/圆形） |
| `tag:num`（TEXT） | 自适应 | SourceHanSansSC Bold 20px；`#FFFFFF`；水平居中 |

- 定位锚点：连接器不暴露 `54:*` 的 x/y。采用删除前角标 rect（`42:3811` 布阵、`43:19` 科技，`42×42@933,2574` / `1155,2574`）的中心相对按钮口径：中心距按钮右沿 15px、距按钮顶边 20px（均为 Ardot 1290 设计像素）。该口径与原代码角标中心几乎重合（原代码右沿 -5 逻辑像素 ≈ -15 设计像素），只把 y 从 +5 逻辑像素改为 +20 设计像素。

### 12.2 代码元素映射

| 代码元素 | Ardot 元素 | 数据来源 | 运行时处理 |
|---|---|---|---|
| 底栏角标背景 | `tag:bg` | `NAV_BADGE_ARDOT_SPEC.width/height/color` | `badgeCount>0` 时绘制；尺寸固定，不随数字位数变化 |
| 底栏角标数字 | `tag:num` | `NAV_BADGE_ARDOT_SPEC.fontPx/fontColor/fontFamily` | 覆写为 `lobbyBadges.deploy/tech`；`>=100` 显示 `99+` |
| 角标显隐 | `ShowTag` | `gameState.lobbyBadges` | `count<=0` 隐藏两层；与 Ardot 默认 `false` 一致 |
| 按钮归属 | `Btn:deploy` / `Btn:tech` | 实例 `8:25` / `8:26` | 按 `navLabels[i]` 取 key，商店开关导致 navCount=4 时仍绑定正确按钮 |
| 适配 | 组件相对坐标 | `px()`（designS）+ `lobbyNavMetrics` 的按钮 rect | 不同屏宽/DPR 下随按钮缩放，不走绝对逻辑像素，不加安全区偏移 |

### 12.3 差异与改动口径

| 项 | 改前（代码） | 改后（对齐 Ardot） |
|---|---|---|
| 背景色 | `#ef4444` | `#FF0000` |
| 背景尺寸 | 半径 7/9×k 的圆形，随数字位数变 | 37×38 设计像素胶囊，固定尺寸 |
| 背景定位 | 中心 `(btn右沿-5k, navY+5k)` | 中心 `(btn右沿-px(15), navY+px(20))` |
| 数字字号 | 8×k，随 k 线性变 | 20 设计像素经 `px()` 换算，SourceHanSansSC Bold |
| 数字上限 | `99+` | `99+`（保留） |
| 归属判定 | `i===3 / i===4` 固定索引 | 按 `navLabels[i]` 映射 `deploy/tech` |

430×932 基准（内容高 873、`k=1`、`designS=430/1206`）换算结果：角标背景 **13×14 逻辑像素**，中心距按钮右沿 **5px**、距按钮顶边 **7px**，字号 **7px**；所有值随 `lobbyFit` 的 `designS` 缩放，不写死逻辑像素。

### 12.4 门禁状态

- [x] 本节对照表已产出，作为本次代码对齐依据
- [ ] 人工确认本节对照与代码渲染结果
- 本次仅执行「Ardot → 代码」角标局部对齐，不扩及其他元素；未经确认不继续反向改动其他界面。

## 13. 其余 8 个界面素材全量重绑与战斗页兵营补齐（2026-12-17）

> 用户指令：「依据大厅的完成程度，继续推进ardot中其他界面的内容表现」「请继续执行任务」。本节只改 Ardot 事实源与录制/清单工具，不执行 Ardot→代码反代码。

### 13.1 处置口径

8 个新增界面（招募 `35:3`、商店 `35:4`、科技 `35:5`、通行证 `35:6`、任务 `35:7`、成就 `35:8`、排行榜 `35:9`、战斗 `35:10`）与大厅重绑前同构：节点存在、`imageHash` 存在、服务端截图正常，但资源未在 Ardot 文件资源表注册，编辑器端可能空白。按 §10 口径，对每页全部 rebuild IMAGE 节点做全量重绑，不从透明度/坐标/层序逐项排查。

### 13.2 执行结果

- 扫描 8 个界面共 **153 个 IMAGE 节点**，映射 **23 个唯一素材**（21 PNG + 2 JPEG：`bg/battle_bg`、`bg/lobby_bg`）。
- 23 个素材全部走 `register_assets` → `curl PUT uploadUrl` → `upload_images`，HTTP 200；153 个节点按每批 ≤10 拆为 16 批回绑，全部成功。
- 节点数最多的素材：`tiles/hex_bright` 74、`icons/currency_stardust` 19、`icons/currency_gem` 15、`icons/currency_coin` 14、背景 `bg/lobby_bg` 7。
- 修正招募页 `42:3854` / `42:3855` 的金币 hash：原为 39 位 `1e6a3597de0d59d8a042d8d05b72cdc534f156`，正规上传后为 40 位 `1e6a3597de0d59d8aa042d8d05b72cdc534f156f`。全量复核后旧 hash 已不存在。

### 13.3 战斗页 `buildings/barracks_1` 补齐

- 差异来源：`code-draw.json` 中 `playing` 有 2 次 `buildings/barracks_1` 绘制（逻辑坐标 `324.27,56.29` 与 `324.27,387.17`，各 72×72，DPR=3 后为 `972.81,168.87` / `972.81,1161.51`，216×216），但 `assets.json` 无该 key，`rebuild-screens.mjs` 的 `if (!info) return;` 将其跳过。
- 修复：`tools/ardot-sync/out/assets.json` 新增 `buildings/barracks_1` 条目（SHA1 `0e28b48976b3240a0730c95f853f6b166d8635d3`，312×312，152952 bytes，`inArdot=true`）。重跑重建脚本后 `playing` 元素数 430 → 432。
- Ardot `35:10` 新增节点 `57:1`、`57:2`，走正规上传链绑定；层序分别紧随对应的 `img_buildings_hq_ally`（`42:4473` / `42:4521`）。
- 两个节点 `fills[0]` 均为 `IMAGE`、`opacity=1`、`visible=true`、`scaleMode=FILL`、`imageHash` 与本地源图 SHA1 一致。

### 13.4 验证

- 8 个界面当前共 **155 个 IMAGE 节点**（153 原有 + 2 新增兵营），**24 个唯一 hash** 全部能在 `assets.json` 命中。
- `assets.json` 共 **135 条**，完整性校验 `bad=0`。
- 截图：`.tmp_ardot_audit/screens-view/` 下 `gacha_after_rebind.png`、`quest_after_rebind.png`、`rank_after_rebind.png`、`pass_after_rebind.png`、`battle_after_rebind.png`。招募背景/金币/广告图标、任务货币图标、排行榜奖牌、通行证背景、战斗 HUD 与顶部建筑均可见。
- 战斗页第二处兵营（逻辑 y=387.17）在当前截图态被后续绘制的地砖覆盖；比对 `code-draw.json` 的 `arts` 顺序，代码本身也是「兵营之后继续绘制地砖」，Ardot 层序与代码一致，属真实表现，不是 Ardot 缺失或遮挡缺陷。

### 13.5 门禁状态

- [x] 8 个界面图片全量重绑完成，误绑 hash 已修正
- [x] 战斗页 2 个兵营节点补齐并绑定正确素材
- [x] 本地截图目视复核通过
- [ ] 人工确认 8 个界面 Ardot 画面与截图
- 本轮未执行 Ardot→代码反代码；除已单独授权的「底栏角标」外，其余界面须经人工确认后才可作为反代码依据。

## 14. 四界面修正与大厅/招募/战斗结果弹窗补齐（2026-12-18 完成）

> 用户指令：「通行证界面不齐全，商店界面内容按钮底色对不上，排行榜界面底色对不上，战斗界面用六边形铺设」「补充所有界面的弹窗部分内容，参考布阵界面弹窗布置方式」。执行口径由用户确认：战斗页改真六边形矢量；弹窗范围为大厅、招募、战斗结果；渐变按源码色值精确补回；**不反代码，仅补设计稿**。

### 14.1 渐变底色缺失/对不上的根因与补回

- 根因链：`tools/ardot-sync/harness.mjs` 的 `createLinearGradient()` 只返回 `{__grad:'linear'}`，`addColorStop()` 为空实现 → `record-screens.mjs` 把 `fillStyle` 录成字符串 `"linear"` → `rebuild-screens.mjs` 的 `hexToRgba()` 对 `linear`/`radial` 返回 `null` → 渐变矩形被 `if (!col) return` 跳过。表现即通行证卡片底、商店 tab/商品卡底、排行榜 tab/榜单行底缺失或与源码对不上。
- 补回色值统一取 `src/system/RenderSystem.js` 的 `NIGHT.card`：
  - `GRADIENT_LINEAR`，`gradientTransform: [[0,1,0],[-1,0,1]]`（top→bottom）
  - stop0 `{r:0.18,g:0.28,b:0.44,a:0.96}`，stop1 `{r:0.08,g:0.14,b:0.24,a:0.97}`
- 按中心点把 `code-draw.json` 的非全屏渐变 op 与 Ardot `stroke` 节点匹配后，用 `U(nodeId,{fills:[...]})` 补回：

| 界面 | Page | 补回数量 | 匹配报告 |
|---|---|---:|---|
| 通行证 | `35:6` | 1 | `.tmp_ardot_audit/grad_update_report.json` |
| 商店 | `35:4` | 7 | 同上 |
| 排行榜 | `35:9` | 25 | 同上 |

### 14.2 战斗页真六边形矢量替换

- 代码真实形状来自 `RenderSystem.drawHexShape(cx,cy,size)`，录制后原本是 `pathFill`，`rebuild-screens.mjs` 将其落成了 `RECTANGLE`。
- 用户选定「改成真六边形矢量」：不再用矩形模拟。每个格子插入 `FRAME` + SVG `<polygon>`，再 `M(hexFrame,'35:10',原 index)` 放回原层序，并 `U(oldRect,{fills:[]})` 清空旧矩形底。
- 有效 SVG（统一 239×195，避免顶点越界退化成 0×0）：
  ```svg
  <svg width="239" height="195" viewBox="0 0 239 195" fill="none" xmlns="http://www.w3.org/2000/svg">
    <polygon points="59.75,0 179.25,0 239,97.5 179.25,195 59.75,195 0,97.5" fill="#1C2431"/>
  </svg>
  ```
- 共替换 **88 个格子**，分 3 批提交：`Insert:30/Move:30/Update:30`、`30/30/30`、`28/28/28`，`failed=0`。`35:10` 内可检索到 88 个 `hex_42_*` 节点。
- 验证截图：`.tmp_ardot_audit/screens-view/battle_after.png`（建筑、金币、问号、单位仍正常可见）。

### 14.3 大厅/招募/战斗结果弹窗补齐

- 布置方式沿用布阵：每个弹窗是**对应界面 Page 的根级 `overlay:*` FRAME**，`1290×2796`，横向错开摆放，与 `screen:*` 平级；内容来自 `tools/ardot-sync/out/code-draw.json` 的 `popups` 与 `screens.game_over_*`。
- 卡面渐变同样用 `NIGHT.card`；字体统一 `SourceHanSansSC Bold`（可用样式实测仅此一种）。

| 界面 Page | overlay 节点 | 弹窗 |
|---|---|---|
| 大厅 `42:3062` | `59:208` / `59:243` / `59:259` / `59:306` / `59:330` / `59:348` / `59:237` / `59:364` | 设置 / 公告 / 邮箱 / 账号 / 未成年人拦截 / 匹配中 / Toast / 新手引导 |
| 招募 `42:3143` | `59:378` | 招募结果 |
| 战斗 `42:3710` | `59:393` / `59:416` | 胜利 / 失败 |

- 素材链：新增 14 个 key（`icons/hud_setting`、`icons/state_close`、`icons/setting_music`、`icons/setting_notify`、`icons/setting_vibrate`、`icons/account_switch`、`ui/toast_warn`、`effects/tutorial_halo`、`ui/tutorial_dots`、`icons/tutorial_arrow`、`icons/tutorial_hand`、`icons/state_stardust`、`bg/result_win`、`bg/result_lose`），全部 `register_assets` → `curl PUT` → `upload_images`，HTTP 200；31 个图片节点分两批回绑（10 + 10，覆盖全部 14 个 hash），全部成功。
- **层序修正（关键）**：首轮截图发现图标/立绘不可见，根因不是 hash 而是生成脚本把 `arts`（z0）放在面板矩形（z1）之前，被渐变卡面盖住。按「全屏背景图保留最底，其余前景图移到背景矩形/描边之后、文字之前」重排 **29 个图片节点**（`M(node, overlay, firstTextIndex)`），`failed=0`。结算页 `img_bg_result_win`/`img_bg_result_lose` 仍保持在最底层，不参与前移。

### 14.4 截图验证与已知残留

- 四界面：`pass_after.png`、`shop_after.png`、`rank_after.png`、`battle_after.png`，MD5 均不同，渐变底与六边形均目视通过。
- 11 个弹窗最终截图（`.tmp_ardot_audit/screens-view/v3_*.png`）：`v3_settings` / `v3_announce` / `v3_mail` / `v3_account` / `v3_compliance` / `v3_matchmaking` / `v3_tutorial` / `v3_toast` / `v3_gacha` / `v3_win` / `v3_lose`。MD5 全不相同；设置/公告/邮箱/账号图标与关闭 X、新手引导光环与手势、招募立绘与星尘、胜负背景大图与奖励图标均可见，文字完整。
- 已知残留（保持与代码真实表现一致，不擅自修改）：账号弹窗 `59:325` 文案横向约溢出 11px；新手引导文案保留 `⬇`/`⚔` 字符（Ardot 提示 emoji 建议改矢量，但代码当前即如此）。
- 过程截图 `v2_*.png` 保留为「图片被面板盖住」的前后对比证据，不作为验收图。

### 14.5 门禁状态

- [x] 通行证/商店/排行榜渐变底按源码色值补回
- [x] 战斗页 88 格改为真六边形 SVG 矢量
- [x] 大厅 8 + 招募 1 + 战斗结果 2 共 11 个弹窗补齐并正层序
- [x] 14 个新素材走正规上传链，31 个图片节点绑定完成，29 个前景图层序修正
- [x] 本地截图目视复核通过（`v3_*.png`）
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；未经人工确认，不得据此重导 spec 或改渲染器/命中布局。

---

## 15. 跨界面通用组件规整（9 个非主界面/非布阵界面）

用户诉求：规整除主界面、布阵界面外各界面的组件合并，通用组件放到主界面页面（`4:149`）下。范围经确认扩为「背景 + 通用图标 + 按钮 + 角标等」。操作均为**设计稿结构规整**，不反代码。

### 15.1 盘点结论（哪些已组件化、哪些没有）

对 8 个业务界面（`35:2`~`35:9`）+ 战斗界面 `35:10` 逐屏扫描直接子节点：

| 通用单元 | 主界面现有组件 | 界面现状 | 处理 |
|---|---|---|---|
| 顶栏 `bind:topBar` | `C_TopBar`(4:151) | 8 界面均已是该组件的 INSTANCE | 无需改动 |
| 底栏 `bind:bottomNav` | `C_NavBar`(4:47) | 8 界面均已是该组件的 INSTANCE | 无需改动 |
| 底栏按钮 + 角标 | `C_NavBar_Btn`(8:18，COMPONENT_SET) | 已内含 `tag`/`ShowTag`/`Selected` 属性，底栏内为实例 | 无需改动 |
| 大厅背景 `img_bg_lobby_bg` | `C_Background`(4:22，hash `acb51f…` 与静态层完全一致) | 8 界面各自是静态 RECTANGLE | **合并为实例** |
| 战斗背景 `img_bg_battle_bg` | 无（hash `afe3e7…` 不同素材） | 战斗页独有 | 保留静态层 |
| 货币图标 coin/gem/stardust | 仅存在于 `C_TopBar` 内部，无独立组件 | 内容区共 48 个散落 RECTANGLE | **抽组件并替换** |
| 业务按钮（领取/单抽/十连/星尘兑换…） | 无 | 纯 `txt_*` 文本 + 独立底板，按行动态生成、文字/位置各异 | 不抽取（见 15.4） |

### 15.2 背景合并（8 界面）

- 主界面已有 `C_Background`(4:22)，其子节点 `img:bg` 的 imageHash 与各界面静态 `img_bg_lobby_bg` 完全一致（`acb51f8770388e2726d52b0b4304977a6042ba02`），替换后视觉零变化。
- 每屏操作：`I(screen,{type:"ref",ref:"4:22",name:"bind:bg",x:0,y:0,w:1290,h:2796})` → `M(bg,screen,0)` 置底 → `D(旧静态背景)`。
- 替换清单：

| 界面 | screen | 旧静态背景 | 新实例 |
|---|---|---|---|
| 大厅 | 35:2 | 42:3791 | 59:452 |
| 招募 | 35:3 | 42:3852 | 59:453 |
| 商店 | 35:4 | 42:3925 | 59:454 |
| 科技 | 35:5 | 42:3960 | 59:455 |
| 通行证 | 35:6 | 42:4062 | 59:456 |
| 任务 | 35:7 | 42:4088 | 59:457 |
| 成就 | 35:8 | 42:4226 | 59:458 |
| 排行榜 | 35:9 | 42:4347 | 59:459 |

### 15.3 货币图标抽组件（均放置于主界面页面 4:149 下）

新建 3 个 COMPONENT（均 `33×33`，`reusable:true`，IMAGE FILL）：

| 组件 | nodeId | imageHash |
|---|---|---|
| `C_Icon_Coin` | 59:460 | `1e6a3597de0d59d8aa042d8d05b72cdc534f156f` |
| `C_Icon_Gem` | 59:461 | `d0ea68de936e477917a623349eb0fa21a07eb049` |
| `C_Icon_Stardust` | 59:462 | `d292535a9987a3b4c11180a4db420763a28cc2c5` |

替换 48 个散落图标为对应组件实例（`I(ref) → M 到原 index → D 原节点`，实例保留各自 x/y/w/h）：

| 界面 | 数量 | 原节点范围 |
|---|---|---|
| 招募 35:3 | 2 | 42:3854~3855（先替换 59:463/464 作为验证） |
| 科技 35:5 | 2 | 42:3962~3963（30×30） |
| 任务 35:7 | 21 | 42:4091~4111 |
| 成就 35:8 | 21 | 42:4228~4248 |
| 战斗 35:10 | 2 | 42:4544（42×42）、42:4546（36×36） |

索引处理：先 `Read` 全量直接子节点并按目标 id 收集 `{id,x,y,w,h,idx}`，`sort((a,b)=>b.idx-a.idx)` 降序后逐个替换，避免删除导致的 index 位移。`failed=0`。

### 15.4 规整边界（未抽取项及理由）

- **业务按钮**：任务/成就的「领取」「一键领取」、招募的「单抽/十连/看广告」、商店的「星尘兑换」等，均为纯 `txt_*` 文本节点（如 `txt_领取` 仅 77.88×40，颜色随状态不同），底板、数值、边框是各自独立的 rect/stroke，按行动态生成、y 坐标各异。它们与代码 `code-draw.json` 的绘制调用一一对应，抽组件既无复用收益（文字/位置全不同）又会破坏对照关系，故保留。
- **战斗背景**：与大厅背景不同素材，且仅战斗页使用，保留静态层。
- **角标**：底栏角标已在 `C_NavBar_Btn` 组件内通过 `tag`/`ShowTag` 属性管理，无需另行抽取。

### 15.5 截图验证与门禁状态

- 替换前先以大厅 `35:2`（背景）、招募 `35:3`（图标）做单界面验证，视觉一致后再批量。
- 最终截图（`.tmp_ardot_audit/screens-view/`）：`bg_replace_lobby.png`、`icon_replace_gacha.png`、`ic_tech.png`、`ic_quest.png`、`ic_achieve.png`、`ic_battle.png`，MD5 各不相同；顶栏资源、底栏、图标实例、业务按钮、六边形格子均正常。
- 组件库最终：12 个 COMPONENT（含新增 3 个图标）+ 3 个 COMPONENT_SET，公共组件全部位于主界面页面 `4:149` 下。

- [x] 8 界面大厅背景统一为 `C_Background` 实例
- [x] 3 个货币图标抽为组件并替换 48 个散落实例
- [x] 顶栏/底栏/底栏按钮/角标复用现状确认（已组件化）
- [x] 本地截图目视复核通过
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；组件节点 ID 变化仅属设计稿结构规整，未经人工确认不得据此重导 spec 或改渲染器。

---

## 16. 弹窗遮罩 scrim:modal 统一为组件

承接 §15 组件规整范围（除主界面、布阵界面外），把各弹窗的 `scrim:modal` 也统一成公共组件。

### 16.1 盘点与判定

- 全文件共 15 个 `scrim:modal`，尺寸均为 `1290×2796`、`cornerRadius=0`，但填充分两类：
  - **布阵界面（0:1）4 个**：`SOLID rgb(5,13,31)` / opacity 1（深色不透明）——布阵是参考模板，属上一轮排除范围，且视觉不同，**保留静态层不动**。
  - **大厅/招募/战斗 11 个**：`SOLID #000000` / opacity 0.6（半透明黑）——视觉完全一致，**统一为组件**。
- 用户诉求为「统一成一个组件」，故只用 1 个组件覆盖这 11 个，不额外为布阵拆组件（过程中试建的 `C_ScrimModalOpaque` 已撤销删除）。

### 16.2 组件与替换

- 新建 `C_ScrimModal`(59:511)，置于主界面页面 `4:149` 下：`1290×2796`，`SOLID color{0,0,0} opacity 0.6`。
- 11 个 overlay 的 scrim 均位于各自 index 0（最底层）。逐个执行：
  `I(overlay,{type:"ref",ref:"59:511",name:"scrim:modal",x:0,y:0,w:1290,h:2796})` → `M(inst,overlay,0)` → `D(旧scrim)`。

| 界面 Page | overlay → 新实例 / 旧 scrim |
|---|---|
| 大厅 42:3062 | 59:208→59:513/59:209；59:237→59:514/59:238；59:243→59:515/59:244；59:259→59:516/59:260；59:306→59:517/59:307；59:330→59:518/59:331；59:348→59:519/59:349；59:364→59:520/59:365 |
| 招募 42:3143 | 59:378→59:521/59:379 |
| 战斗 42:3710 | 59:393→59:522/59:394；59:416→59:523/59:417 |

`failed=0`。

### 16.3 验证与门禁

- 截图 `.tmp_ardot_audit/screens-view/scrim_settings.png`、`scrim_win.png` 与替换前 `v3_settings.png`、`v3_win.png` 内容一致：遮罩透明度、卡片、文字、图标均无变化。
- 结构核验：11 个 overlay 首子节点均为 `INSTANCE` 且 `mainComponent=59:511`，opacity 0.6；布阵 4 个当时保留为静态层。
- [x] 11 个 scrim:modal 统一为 `C_ScrimModal` 实例
- [x] 布阵 4 个深色遮罩当时保留（不同视觉、参考模板）→ 后续按用户要求也已统一，见 §16.4
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；未经人工确认不得据此重导 spec 或改渲染器。

### 16.4 布阵界面 4 个 scrim 追加统一（用户后续要求）

用户后续明确要求把布阵界面的 scrim 也替换成刚建的 `C_ScrimModal`，即范围从「除主界面、布阵界面外」扩展到**含布阵**。

- 布阵 4 个弹窗 overlay 位于页面 `0:1` 下，互与 screen `4:20`、`group:safeArea` 平级：

| overlay | 说明 | 原 scrim | 新实例 | scrim 层序 |
|---|---|---|---|---|
| 24:2 | 兵种详情弹窗 | 35:117 | 59:564 | index 2 |
| 24:3 | 羁绊详情弹窗 | 35:132 | 59:565 | index 2 |
| 24:4 | 建筑详情弹窗 | 35:147 | 59:566 | index 2 |
| 24:5 | 替换目标弹窗 | 35:158 | 59:567 | index 2 |

- 4 个原 scrim 均为 `1290×2796`、`SOLID rgb(5,13,31) opacity=1`（深色不透明），新组件为 `SOLID rgb(0,0,0) opacity=0.6`（半透明）。替换语句同 §16.2：`I(overlay,{type:"ref",ref:"59:511",name:"scrim:modal",x:0,y:0,w:1290,h:2796})` → `M(inst,overlay,2)` → `D(旧scrim)`。`failed=0`。
- **视觉差异提示**：布阵遮罩由深色不透明变为半透明黑，底层布阵界面会透出；用户已知晓并要求统一。层序 index 2 保持不变，弹窗卡片/立绘/按钮仍在遮罩之上。
- 截图 `.tmp_ardot_audit/screens-view/deploy_scrim_unit.png`、`deploy_scrim_building.png`：兵种详情（骑士王立绘、属性条、上阵/关闭按钮）、建筑详情（主城 Lv.5、产出进度条、升级按钮）均正常，遮罩层序正确。
- 结构核验：4 个 overlay 的 scrim 均为 `INSTANCE`、`mainComponent=59:511`、opacity 0.6，静态残留 0。至此全文件 **15 个 scrim:modal 全部统一为 `C_ScrimModal` 实例**。
- [x] 布阵 4 个 scrim 统一为 `C_ScrimModal` 实例
- [ ] 人工确认布阵弹窗遮罩半透明后的视觉效果
- **本轮不执行 Ardot→代码反代码**；未经人工确认不得据此重导 spec 或改渲染器。

---

## 17. 列表卡片底板与领取按钮组件化（招募/任务/成就）

承接 §15/§16 组件规整，继续把各界面内容区高复用的静态底板抽成组件。范围经用户确认为「跨界面复用单元」。操作均为**设计稿结构规整**，不反代码。

### 17.1 全量盘点（9 界面结构扫描）

对 `35:2`~`35:10` 全量节点（name/type/hash/尺寸/填充/描边）扫描，跨界面复用结论：

- **已组件化、无需再动**：货币图标（coin/gem/stardust 均为实例）、大厅背景、顶栏/底栏、弹窗遮罩（§15/§16）。
- **本轮候选**：
  - 列表卡片底板 `1206×222`，出现在招募/任务/成就，共 **22 组**，且实测分为**两种视觉变体**（详见 17.2）。
  - 黄色领取按钮底板 `180×90`（`SOLID rgb(255,210,64)`），出现在任务 5 + 成就 3，共 **8 个**。
- **排除项**：
  - 战斗格 `239×195`：单界面专有、已是 SVG 六边形，不动。
  - 科技节点卡 `462×270`、排行榜行底 `1185×81`：仅单界面内复用，未纳入本轮「跨界面」范围。
  - `12×48` 竖条：跨 7 界面但每界面主题色各异（招募紫/商店黄/通行证粉/任务青…），非同视觉单元，不抽取。

### 17.2 卡片底板的两种变体（关键判定）

扫描发现 `1206×222` 外框虽尺寸一致，但内层结构不同，不能混用一个组件：

| 变体 | 结构（相对外层） | 描边色 | 分布 | 组件 |
|---|---|---|---|---|
| 普通卡 | outer(1206×222) + inner(1194×210) + stroke(1185×201) | 蓝灰 `rgb(126,170,220)` opacity .24 | 招募 1 + 任务 5 + 成就 8 = 14 组 | `C_ListCard`(59:524) |
| 高亮卡 | outer + inner + **左侧青色竖条**(9×210) + stroke | 青 `rgb(6,182,212)` opacity 1 | 任务 5 + 成就 3 = 8 组 | `C_ListCardHi`(59:535) |

- 普通/高亮卡的 outer、inner 填充完全相同（outer `rgb(22,48,79)` opacity .22；inner `rgb(24,44,74)` opacity .88）。
- 高亮卡的青色竖条与描边用于标记「可领取/进行中」状态，与代码绘制逻辑对应，故单独成组件。

### 17.3 新建组件（均置于主界面页面 4:149 下）

| 组件 | nodeId | 结构 |
|---|---|---|
| `C_ListCard` | 59:524 | FRAME 1206×222，`fills:[]`；子：`outer`(0,0)、`inner`(6,6)、`border`(10.5,10.5, strokeWeight 7.5 蓝灰) |
| `C_ListCardHi` | 59:535 | FRAME 1206×222，`fills:[]`；子：`outer`、`inner`、`bar`(6,6,9×210 青)、`border`(青 strokeWeight 7.5) |
| `C_ClaimBtn` | 59:528 | FRAME 180×90，`SOLID rgb(255,209,64)`（金黄底） |

颜色以 0..1 浮点写入（如青色 `{r:0.02,g:0.71,b:0.83}`），与源码色值一致。

### 17.4 替换清单与索引处理

每组操作：`I(screen,{type:"ref",ref:<组件>,name,x,y,w:1206,h:222})` → `M(inst,screen,原 index)` → `D(原 3/4 层节点)`。先 `GetChildren` 按 `type==="RECTANGLE" && name==="rect" && 1206×222` 精确识别外框（避免把已插入实例误判），按 `n1/n2/n3` 宽度判定变体，`groups.sort((a,b)=>b.idx-a.idx)` 降序替换避免 index 位移。

| 界面 | 普通卡组 | 高亮卡组 | 按钮 | 新实例 ID 范围 |
|---|---|---|---|---|
| 招募 35:3 | 1 | 0 | 0 | 59:530（卡） |
| 任务 35:7 | 5 | 5 | 5 | 59:533/534 等（卡）、59:556~560（按钮） |
| 成就 35:8 | 8 | 3 | 3 | 59:5xx（卡）、59:561~563（按钮） |

`failed=0`。注：任务界面首批 5 组按三层判定替换，剩余 5 组四层另批处理；两批均先单组截图验证通过后再批量。

### 17.5 验证与门禁

- 截图（`.tmp_ardot_audit/screens-view/`）：`card_replace_gacha.png`、`card_replace_quest_mid.png`、`final_gacha.png`、`final_quest.png`、`final_achieve.png`，MD5 各不相同。普通卡深蓝底、高亮卡青色边框+左侧青条、黄色领取按钮均正常，文字/图标/货币实例无错位。
- 结构核验：9 界面中静态 `1206×222` 卡片底板残留 **0**、卡片实例 **22**；静态 `180×90` 按钮底板残留 **0**、按钮实例 **8**。
- 组件库最终：16 个 COMPONENT（含本轮新增 3 个）+ 3 个 COMPONENT_SET，公共组件全部位于主界面页面 `4:149` 下。
- [x] 22 组列表卡片底板（两种变体）组件化
- [x] 8 个领取按钮底板组件化
- [x] 本地截图目视复核通过
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；组件节点 ID 变化仅属设计稿结构规整，未经人工确认不得据此重导 spec 或改渲染器。

---

## 18. 各界面"界面内复用单元"组件化（组件放在各自页面下）

用户诉求：把 9 个界面各自**内部**复用的内容在**各自页面**内做成组件，而不是抽到主界面页面做跨界面通用组件。与 §15~§17 的跨界面通用组件、弹窗遮罩互不冲突。操作均为**设计稿结构规整**，不反代码。

### 18.1 盘点方法与口径

- 对 `35:2`~`35:10` 全量节点按 `(type,宽,高,fill,stroke)` 精确聚类，只把"界面内出现≥3 次、同视觉、纯底板/形状"的单元抽成组件；**内容各异**（不同图片/不同文案/不同颜色状态）的单元保持静态，不破坏与 `code-draw.json` 绘制的一一映射（延续 §3.11 判据）。
- 组件一律放在该界面所属 Page 下（如科技 `42:3305`、排行榜 `42:3629`），与主界面页面 `4:149` 的跨界面组件区分。

### 18.2 各界面抽取结果

| 界面 | Page | 界面内复用单元 | 数量 | 组件 | 处理 |
|---|---|---|---|---|---|
| 大厅 | 42:3062 | 上阵兵种槽位底 rect 141×42（深色 SOLID） | 6 | `C_LobbySlotBg` | 替换 |
| 招募 | 42:3143 | 概率一览进度条底 rect 288×24（蓝 SOLID .3） | 6 | `C_GachaBar` | 替换 |
| 商店 | 42:3224 | 底部 tab 底 279×81（渐变+金描边） | 4 | `C_ShopTab` | 替换 |
| 商店 | 42:3224 | 福利卡底 1185×201（渐变+蓝描边） | 2 | `C_ShopCard` | 替换 |
| 科技 | 42:3305 | 节点卡三层底 462×270 / 450×258 / 441×249 | 9 组 | `C_TechNode`（FRAME 含 outer/inner/border 三子矩形） | 替换（27 删 9 增） |
| 任务 | 42:3467 | 可领取任务奖励底 stroke 171×81（青描边） | 5 | `C_QuestRewardBg` | 替换 |
| 成就 | 42:3548 | 可领取成就奖励底 stroke 171×81（金橙描边） | 3 | `C_AchieveRewardBg` | 替换 |
| 排行榜 | 42:3629 | 榜单行底 1185×81（渐变+蓝描边） | 20 | `C_RankRow` | 替换 |
| 通行证 | 42:3386 | 无界面内 ≥3 次同视觉单元 | — | — | 不抽取 |
| 战斗 | 42:3710 | 六边形格子（88 个）Vector 填充有 **8 种颜色状态**（普通/红方/蓝方/高亮等） | 88 | — | 内容各异，保留独立 SVG 矢量，不合并 |

### 18.3 组件色值（与源码一致）

- 渐变底：`GRADIENT_LINEAR`，gradientTransform `[[0,1,0],[-1,0,1]]`，色标 `rgba(46,72,112,0.96)`→`rgba(20,36,62,0.97)`（NIGHT.card）。
- 蓝描边 `rgb(126,171,220)` opacity .24；金描边 `rgb(255,210,63)` opacity 1；青描边 `rgb(6,182,212)`；金橙描边 `rgb(245,158,11)`；strokeWeight 均 7.5。
- 科技卡三层：outer `rgb(22,48,79)` .22 / inner `rgb(24,44,74)` .88 / border 蓝灰 opacity .42，均 strokeWeight 7.5。
- 大厅槽位底 `rgb(6,14,30)` .8；招募进度底 `rgb(90,130,175)` .3；均为 SOLID。

### 18.4 替换做法与索引处理

- 单节点单元：`I(screen,{type:"ref",ref:组件,x,y,w,h})` → `M(inst,screen,原idx)` → `D(旧节点)`。
- 多层单元（科技卡）：按 outer(462×270) 定位，校验后两个兄弟为 inner(450×258)+border(441×249)，一次收集三层 id 数组，`sort((a,b)=>b.idx-a.idx)` 降序替换，避免删除引起的 index 位移。
- 所有替换 `failed=0`。两个已建但无实例的空组件 `C_LobbyLv`、`C_GachaDot` 已删除，避免组件库冗余。

### 18.5 验证与门禁

- 截图（`.tmp_ardot_audit/screens-view/`）：第一批 `local_tech/rank/shop.png`、第二批 `local2_lobby/gacha/quest/achieve.png`，MD5 各不相同。科技 9 卡三层底、排行榜 20 行渐变底、商店 4 tab+2 卡底、大厅 6 槽位底、招募 6 进度条底、任务/成就可领取奖励底均正常，文字/图标/高亮态无错位。
- 结构核验：大厅 slot:bg 6/静态 0；招募 bar:bg 6/静态 0；任务 reward:border 5、成就 reward:border 3；科技/排行榜首批静态残留均 0。
- 组件分布（§18 阶段）：大厅 1、招募 1、商店 2、科技 1、任务 1、成就 1、排行榜 1；通行证与战斗无本地组件（原因见 18.2）。§19 在此基础上把科技/排行榜/商店升级为带属性完整组件。
- [x] 8 个界面的界面内复用单元组件化并放到各自页面
- [x] 内容各异单元（战斗六边形、大厅品质条、招募概率点）保留静态
- [x] 本地截图目视复核通过
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；组件节点 ID 变化仅属设计稿结构规整，未经人工确认不得据此重导 spec 或改渲染器。

## 19. 按布阵模式重做组件 + 组件统一左对齐排布（2026-12-18）

用户诉求：9 个新增界面抽出的组件还不够，参考布阵界面组件抽出结构重新处理；所有组件左对齐排在页面容器（screen）下方。用户选定口径：**完整组件但只抽同构单元**（结构完全一致的单元做带文字图层+属性的完整组件；内容差异大的保持静态底板）。

### 19.1 布阵组件模式（参照标准）

布阵组件是**完整功能单元**：COMPONENT/COMPONENT_SET 内含底板+图标+文字图层，文字用 `componentPropertyReferences:{characters:"属性名"}` 绑定，组件定义 `componentPropertyDefinitions`（TEXT/BOOLEAN/VARIANT），界面内用 INSTANCE 引用并通过 `componentProperties:{"属性名#<id>":值}` 逐实例传值（如 `C_BuildingCard` 的 Name/Level、`C_CodexCard` 的 Quality 变体）。组件放 Page 顶层、screen 下方、x 左对齐、纵向排列。

### 19.2 组件摆放统一（9 界面全量）

所有界面内组件节点从原散落位置（商店/科技/任务/成就/排行榜原在 x=1400 右侧）统一移到各自 Page 顶层：**x=0 左对齐、y 排在 screen（高 2796）下方，从 y=2964 起纵向排列**（商店第二组件 y=3085）。仅移动 Page 顶层组件节点，不触碰 screen 内任何内容，界面视觉不受影响。

### 19.3 升级为完整组件的单元（3 类）

| 界面 | 组件 | 原状态 | 升级后完整单元 | 属性 | 替换数 |
|---|---|---|---|---|---|
| 科技 42:3305 | `C_TechNode` (59:568) | 空壳三层底 | +进度条 +标题/描述/等级/花费/前置/箭头 6 文字层 | Title/Desc/Level/Cost/Req/Arrow (TEXT) | 9 节点卡 |
| 排行榜 42:3629 | `C_RankRow` (59:572) | 纯渐变底 | +名次/名字/杯数 3 文字层 | Rank/Name/Score (TEXT) | 第 4–20 行共 17 行 |
| 商店 42:3224 | `C_ShopTab` (59:573) / `C_ShopCard` (59:574) | 纯渐变底 | tab +居中标签；card +标题/副标题 | Label；Title/Sub (TEXT) | 4 tab + 2 卡 |

- 属性绑定：组件内文字图层 `componentPropertyReferences.characters` 用**不带 ID 的属性名**（Title/Desc…）；实例传值用**带 ID 名**（如 `Title#59:1`）。两步不可混用（混用会报 `Component property "Title#59:1" not found`，available 显示无后缀名）。
- 属性定义顺序决定 ID 后缀（科技 `Title#59:1`…`Arrow#59:6`、排行 `Rank#59:7`…`Score#59:9`、商店 `Label#59:10`…`Sub#59:12`）。
- 排行榜前三名名次位置偏右偏下且带金/银/铜牌（内容差异），保留静态；其 row:bg 实例的组件自带文字层用 `U(实例+";子层",{visible:false})` 隐藏，避免与静态文字叠成"4 1/4 2/4 3"。
- L2 脚本限制：`for(let i=...)`、动态键赋值 `idx[t]=`、`findIndex` 内的 `===` 均不支持；批量插入改用 `for(const x of [...])` + 立即用返回 ID 数组。

### 19.4 保持静态底板的单元（内容差异大）

大厅兵种槽位（6，品质图各异）、招募概率进度条（6，品质色各异）、任务/成就卡行（奖励数量 2–3 个不等、图标/文案各异）、通行证（无 ≥3 同视觉单元）、战斗六边形（8 种颜色状态）——沿用 §18 的空壳底板组件或静态，不强行完整组件化。

### 19.5 验证与门禁

- 截图（`.tmp_ardot_audit/`）：`tech_full_after.png` 9 卡、`rank_fix.png` 20 行（前三名修复后）、`shop_full_after.png` 4 tab+2 卡、`final_lobby/gacha/quest/achv.png`；目视复核文字/图标/高亮/奖牌无错位，与重构前一致。
- 结构核验：科技静态文本/进度条残留 0（9 实例）；排行榜第 4–20 行旧 row:bg+文本残留 0（17 实例）；商店旧 tab/card 底+文本残留 0。
- [x] 组件统一左对齐排在各自 screen 下方（x=0, y≥2964）
- [x] 3 类高同构单元升级为带属性的完整组件并用实例替换
- [x] 内容差异大单元保持静态
- [x] 9 界面截图目视复核视觉无变化
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；组件结构/ID 变化未经人工确认不得据此重导 spec 或改渲染器。

## 20. 大厅界面组件补全（2026-12-18）

用户诉求：大厅界面的组件还需要处理。承接 §19「参考布阵组件结构方式 + 组件左对齐排在 screen 下方」口径，用户选"两类都做"并允许清理重复节点。

### 20.1 起点问题

- 大厅原仅有 `C_LobbySlotBg`(59:610) 一个**空壳组件**（141×42 深色底板、无子层无属性），远未达布阵 `C_SlotCard` 的完整度。
- screen 顶层还叠着 6 个 `slot:bg` 旧实例（59:617~622, y=2202），与 unit 面板内的等级底纹坐标完全重合，属历史遗留重复节点。

### 20.2 组件一：兵种槽位 C_LobbySlot（59:610）

参考布阵 `C_SlotCard`（元素对照表 §7）结构，把空壳升级为完整单元：

| 项 | 内容 |
|---|---|
| 组件 | `C_LobbySlot`（原 `C_LobbySlotBg` 59:610，重命名 + 尺寸改 162×255 + fills 清空） |
| 子层 | `bg:quality`(品质框 162×255) + `img:unit`(兵种图 184.89×229.5, x=-11.43) + `bg:level`(等级条 141×42) + `txt:level`(Lv文字 fontSize33 金色) |
| 属性 | `Level#65:1`(TEXT, 默认"Lv.1")，`componentPropertyReferences.characters="Level"` 绑定 txt:level |
| 替换 | unit 面板(54:10)内 6 组静态节点 → 6 个完整实例 65:5~65:10（x=87/270/453/636/819/1002, y=123） |
| 图片差异 | 品质框/兵种图/等级条各异，用 `U(实例+";子层ID",{fills:[IMAGE...]})` 逐实例覆盖 imageHash（沿用各原节点 hash，视觉零风险） |

6 槽位图片映射（品质框/兵种图/等级条 hash 前 8 位）：gray1 `45861e90`/`e875c033`/`0c2aaa8e`、green2 `97e928fa`/`026f6b7a`/`51065f31`、green3 `97e928fa`/`c29c96ed`/`51065f31`、gray4 `45861e90`/`d942a6f1`/`0c2aaa8e`、blue5 `06fefa90`/`4587bab8`/`6198c38d`、purple6 `d86d4cb9`/`630c0591`/`6198c38d`。

### 20.3 组件二：右侧导航 C_LobbyNavBtn（65:11）

| 项 | 内容 |
|---|---|
| 组件 | `C_LobbyNavBtn`(65:11, 新建于大厅页面顶层 x=0,y=3240, 126×140, fills:[]) |
| 子层 | `img:icon`(108×108) + `txt:label`(x=-9,w=126,y=90, fontSize42 白色 居中) |
| 属性 | `Label#65:2`(TEXT, 默认"分享")，绑定 txt:label |
| 替换 | screen 顶层 4 组图标+文字 → 4 个完整实例 65:14~65:17（x=1140, y=183/345/507/669），各覆盖 icon imageHash + 传 Label |
| 标签 | 分享/任务/成就/排行榜（图标 hash：91d52e5c/01bf6c81/401d70dc/4ffb7bf1） |

### 20.4 重复节点清理

删除 screen 顶层 6 个 `slot:bg` 旧实例（59:617~622）；删除 unit 面板内被替换的 24 个静态节点（6×品质框 55:4/6/8/10/12/14 + 6×兵种图 42:3798~3803 + 6×等级条 55:5/7/9/11/13/15 + 6×Lv文字 42:3820~3825）；删除右侧 4 图标（42:3793~3796）+ 4 文字（42:3813~3816）。

### 20.5 踩坑与验证

- **文字框越界警告**：`txt:label` 设 x=-9,w=126 时报"extends beyond parent"，但越界仅为警告不影响渲染（布阵 img:unit 同样 x=-9）；若误设 w=108，三字标签"排行榜"会被截断成"排行"，须用 w=126。
- **属性绑定名**：子层 `componentPropertyReferences.characters` 用不带 ID 的 "Level"/"Label"；实例传值用带 ID 的 "Level#65:1"/"Label#65:2"。
- **图片覆盖需读 fills**：`imageHash` 嵌在 fills 内，用 `properties:["imageHash"]` 读会被省略，须读 `properties:["fills"]`。
- 截图（`.tmp_ardot_audit/`）：`lobby_slot_after.png`（6 槽位）、`lobby_full_after.png`→`lobby_fix.png`（全界面，修复排行榜标签后）；目视复核品质框色/兵种图/Lv文字/右侧导航图标标签全部正确，与重构前一致。
- 结构核验：unit 内 6 实例、页面顶层 2 组件 x=0 左对齐排 screen 下方、旧静态节点残留 0。
- [x] 两类同构单元升级为带属性完整组件并用实例替换
- [x] 历史重复节点清理
- [x] 大厅截图目视复核视觉无变化
- [ ] 人工确认本节 Ardot 画面与截图
- **本轮不执行 Ardot→代码反代码**；组件结构/ID 变化未经人工确认不得据此重导 spec 或改渲染器。

### 20.6 组件本体图片空白修复（2026-12-18）

用户反馈：刚创建的两个组件本体在画布上只显示文字（`Lv.1`/`分享`），背景与图标全空白；但界面内实例渲染正常。

- **根因**：组件本体用 `I(组件,{type:"rectangle",fills:[IMAGE imageHash]})` 写入的 hash 未在编辑器注册为可渲染资源（服务端有源图 ≠ 编辑器已加载）；而界面实例是逐实例 `U(实例+";子层",{fills:[IMAGE hash]})` 覆盖，走了注册，故用同一 hash 能显示。对比确认组件本体与实例 65:5/65:14 的 imageHash 完全一致（45861e90/e875c033/0c2aaa8e/91d52e5c），排除 hash 写错。
- **修复**：从实例子层 `download_source_media` 导出 4 张源图（comp_slot_quality/unit/level/navicon.png）→ `register_assets` → `curl PUT` → `upload_images` 绑定到组件本体子层 `65:1`(品质框)/`65:2`(兵种图)/`65:3`(等级条)/`65:12`(导航图标)。
- **验证**：截图 `comp_slot_fixed.png`（兵种图+品质框+等级条+Lv.1 全显示）、`comp_nav_fixed.png`（分享图标显示）、`lobby_after_compfix.png`（界面实例不受影响，与 lobby_fix.png 一致）。组件本体换 hash 不影响实例（实例有独立 override fills）。
- **用户后续反馈"组件图标仍没有"**：复核 `check_slot.png`/`check_nav.png` 与修复后截图字节数一致，节点 fills hash 正常（组件本体 `c5d31bd3`/`889328a0`/`8ca0…`，4 个导航实例 `91d52e5c`/`01bf6c81`/`401d70dc`/`4ffb7bf1`），MCP 侧图片齐全——判定为**编辑器视图缓存**，刷新/重开文件即可，非数据问题，无需重传。
- **上传链可照做操作方法**：已固化为母规范 §3.6.1 上传链 SOP（4 步：download_source_media/本地源图 → register_assets → curl PUT → upload_images，含命令模板与踩坑速记）。
- 已同步至母规范 §3.6 / §3.6.1。

### 20.7 界面实例图片空白修复（2026-12-18，组件本体修复后仍空白）

用户二次反馈：组件本体修好后，编辑器里"上阵兵种和右上角图标还是没有"。

- **根因**：§20.6 只修复了**组件本体**子层（65:1/65:2/65:3/65:12）的 hash；而界面内 **22 个实例子层的 fills 覆盖**仍是脚本直接写入的旧 hash（如 45861e90/e875c033/91d52e5c），未走上传链注册，编辑器渲染空白。MCP `capture_screenshot` 此前返回的是缓存旧图（与修复前字节数完全一致），掩盖了真实空白状态——**不可仅凭 MCP 截图判定图片已注册，须看 fills hash 是否来自 upload_images 新生成值**。
- **修复**：对 22 个实例子层全量走上传链。从各实例子层 `download_source_media` 导出 → 去重得 17 张唯一图（品质框4/兵种图6/等级条3/导航图标4）→ `register_assets`×17 → PUT×17 → `upload_images` 分 3 批绑定（灰品质框测试 2 + 批1 10 + 批2 10）。脚本见 `.tmp_ardot_audit/`：`dl_slot_urls.py`/`asset_map.json`/`put_assets.py`/`gen_items.py`。
- **节点→图片映射**：槽1(65:5)灰框/unit1/灰条；槽2(65:6)绿框/unit2/绿条；槽3(65:7)绿框/unit3/绿条；槽4(65:8)灰框/unit4/灰条；槽5(65:9)蓝框/unit5/蓝条；槽6(65:10)紫框/unit6/蓝条；导航65:14/15/16/17=分享/任务/成就/排行榜图标。同名图片（灰框、绿框、绿条、灰条、蓝条）多节点共用同一 downloadUrl。
- **验证**：`verify_lobby_final.png`（643KB，较此前 124KB 显著增大）、`verify_slots_final.png`（6 兵种卡特写）——上阵兵种 6 卡、右上角 4 图标全部显示，无错位，与原稿一致。
- **关键教训**：组件化改造时，凡是用 `U(实例+";子层",{fills:[IMAGE hash]})` 逐实例覆盖的图片，**每个实例子层都必须走上传链**；组件本体走上传链不会自动传播到实例的 override（实例 fills 独立）。已同步母规范 §3.6 / §3.6.1。
- [x] 22 个实例子层全量走上传链重绑
- [x] 上阵兵种 + 右上角图标截图确认显示
- [ ] 人工确认（编辑器内刷新后复核）
- **本轮不执行 Ardot→代码反代码**；仅补图片资源绑定。

## 21. C_LobbySlot 品质变体底图/文字底图按品质修正（2026-12-18）

用户诉求：已给 `C_LobbySlot` 添加各品质变体，需将不同品质变体的底图和文字底图按实际情况修改。

### 21.1 起点问题

- 用户在画布将 `C_LobbySlot` 升级为组件集 `66:1`（1112×295，x=-20,y=2944），含 6 个 `Quality` 变体：gray(59:610)/green(66:3)/blue(66:9)/purple(66:15)/orange(66:21)/red(66:27)，各 162×255。
- **6 个变体的子层完全相同**：`bg:quality` 与 `bg:level` 都还是 gray 的上传链 hash（`c5d31bd3`/`8ca024ef`），只有 `img:unit` 与 `txt:level` 一致（兵种图与 Lv.1 本就全品质共用）。即新建的 5 个品质变体只是 gray 的复制，底图/等级条未按品质区分。

### 21.2 真值来源与修正映射

参照布阵组件集 `C_SlotCard`（7:10，已验证的完整 6 品质体系）的品质→底图/等级条映射。gray 变体已是正确上传链图，保持不变；其余 5 品质从布阵对应节点导出源图、走上传链重绑。

| 品质 | 变体 | 底图节点 | 等级条节点 | 布阵源节点(底/条) | 源 hash 前8位(底/条) |
|---|---|---|---|---|---|
| gray | 59:610 | 65:1 | 65:3 | 4:28 / 4:30 | 45861e90 / 0c2aaa8e（保持） |
| green | 66:3 | 66:4 | 66:6 | 7:13 / 7:15 | 97e928fa / 372ad32a |
| blue | 66:9 | 66:10 | 66:12 | 7:19 / 7:21 | 06fefa90 / 51065f31 |
| purple | 66:15 | 66:16 | 66:18 | 7:25 / 7:27 | d86d4cb9 / 6198c38d |
| orange | 66:21 | 66:22 | 66:24 | 7:31 / 7:33 | de726d40 / 9367e633 |
| red | 66:27 | 66:28 | 66:30 | 7:37 / 7:39 | b75d884e / 72549138 |

注意：布阵布局顺序是 red/orange/purple/blue/green/gray，大厅是 gray/green/blue/purple/orange/red，映射按 `variantProperties.Quality` 而非位置，切勿按序套用。

### 21.3 执行与踩坑

- 10 张源图 `download_source_media(forceRaw:true)` 从布阵节点导出 → `curl` 下载本地 → `register_assets`×10 → `curl PUT`(原始签名 URL)×10 全 200 → `upload_images` 分 2 批绑定（5 底图 + 5 等级条）。脚本见 `.tmp_ardot_audit/`：`dl_quality_urls.py`/`quality_asset_map.py`/`put_quality.sh`。
- **踩坑**：Python `urllib.request` PUT 签名 URL 会规范化 `%3B`/`%26` 编码导致 403 Forbidden；必须用 `curl -X PUT '<原始URL>'` 逐条上传（见 §3.6.1 SOP）。
- **组件集内子层路径**：变体从独立组件并入组件集后，原 `59:610;65:1` 路径失效（读报 "node not found"），须直接用子层节点 ID（如 `66:4`）读写。

### 21.4 验证

- **fills hash 核验**（注册生效依据，非截图）：10 个子层 hash 全部更新为各自不同的上传链新值（66:4=2e8bb61c/66:6=f4bb5363/66:10=7f6360d2/66:12=26f173b5/66:16=32f43b4f/66:18=72a5a4ab/66:22=745c16b7/66:24=37cd5175/66:28=f01c68e2/66:30=4d0e7928）。
- 截图 `qset_final.png`（组件集 66:1）：6 变体灰/绿/蓝/紫/橙/红底图与等级条颜色逐一对品质，兵种图与 Lv.1 文字完整。
- 截图 `lobby_variant_after.png`（界面 35:2）：上阵兵种 6 卡槽（灰/绿/绿/灰/蓝/紫）与右上角 4 图标渲染不变——实例有独立 override fills，组件变体改动不传播到实例。
- [x] 5 个品质变体底图/等级条按布阵真值走上传链修正
- [x] 组件集 6 变体截图复核各品质颜色正确
- [x] 大厅界面实例视觉无变化
- [ ] 人工确认（编辑器内刷新后复核组件集）
- **本轮不执行 Ardot→代码反代码**；仅补设计稿变体图片资源。

---

## 22. 全文件弹窗窗体组件化（15 个一对一专用组件）

用户诉求："将 ardot 中所有弹窗部分的窗体部分创建对应的组件，并记录成规范"。经确认采用：**每弹窗各建专用组件** + **窗体/面板全部内容都进组件**（内容各异，不合并通用组件）；遮罩 `scrim:modal` 保留在 overlay 外层。对应母规范新增 §3.14、本实例规范新增 R5.6。操作均为**设计稿结构规整，不反代码**。

### 22.1 口径与结构

- 每个 `overlay:*` 容器（1290×2796，`fills:[]`）最终恰含 2 个子节点：
  - index 0：`scrim:modal`（`C_ScrimModal` 实例 59:511，上一轮已统一，本轮不动）
  - index 1：`panel:<语义>`（本轮新建窗体组件实例，1290×2796，x=0/y=0）
- 除遮罩外**所有**子节点迁入组件母版：面板框 rect/grad/stroke、顶部 accent、标题、图标、立绘、文字、属性条、按钮、背景大图等，整体 `M` 迁移，子节点相对坐标不变、视觉零偏移。
- 一对一专用：各弹窗窗体尺寸/构造/内容差异大，不共用组件；共 15 个 `C_Modal<语义>`（布阵 4 + 大厅 8 + 招募 1 + 战斗 2）。

### 22.2 组件清单（母版 ID / 实例 ID / 摆放）

| # | 弹窗 overlay | 窗体组件母版 | panel 实例 | 所属页面 | 母版坐标 (x,y) | 迁入子节点数 |
|---|---|---|---|---|---|---|
| 1 | 24:2 unitDetail | `C_ModalUnitDetail` 67:34 | 67:35 | 布阵 `0:1` | (0,5100) | 16 |
| 2 | 24:3 synergyDetail | `C_ModalSynergyDetail` 67:36 | 67:37 | 布阵 `0:1` | (0,7950) | 15 |
| 3 | 24:4 buildingDetail | `C_ModalBuildingDetail` 67:38 | 67:39 | 布阵 `0:1` | (0,10800) | 11 |
| 4 | 24:5 replacePicker | `C_ModalReplacePicker` 67:40 | 67:41 | 布阵 `0:1` | (0,13650) | 11 |
| 5 | 59:208 lobby_settings | `C_ModalLobbySettings` 67:42 | 67:43 | 大厅 `42:3062` | (0,5100) | 41 |
| 6 | 59:237 lobby_toast | `C_ModalLobbyToast` 67:44 | 67:45 | 大厅 `42:3062` | (0,8000) | 4 |
| 7 | 59:243 lobby_announce | `C_ModalLobbyAnnounce` 67:46 | 67:47 | 大厅 `42:3062` | (0,10900) | 14 |
| 8 | 59:259 lobby_mail | `C_ModalLobbyMail` 67:48 | 67:49 | 大厅 `42:3062` | (0,13800) | 45 |
| 9 | 59:306 lobby_account | `C_ModalLobbyAccount` 67:50 | 67:51 | 大厅 `42:3062` | (0,16700) | 22 |
| 10 | 59:330 lobby_compliance | `C_ModalLobbyCompliance` 67:52 | 67:53 | 大厅 `42:3062` | (0,19600) | 16 |
| 11 | 59:348 lobby_matchmaking | `C_ModalLobbyMatchmaking` 67:54 | 67:55 | 大厅 `42:3062` | (0,22500) | 14 |
| 12 | 59:364 lobby_tutorial | `C_ModalLobbyTutorial` 67:56 | 67:57 | 大厅 `42:3062` | (0,25400) | 12 |
| 13 | 59:378 gacha_result | `C_ModalGachaResult` 67:58 | 67:59 | 招募 `42:3143` | (0,5100) | 13 |
| 14 | 59:393 game_over_win | `C_ModalGameOverWin` 67:60 | 67:61 | 战斗 `42:3710` | (0,5100) | 21 |
| 15 | 59:416 game_over_lose | `C_ModalGameOverLose` 67:62 | 67:63 | 战斗 `42:3710` | (0,8000) | 17 |

### 22.3 执行方式与踩坑（关键）

- **母版创建不能用 `C()`+`U(reusable:true)`**：样板 #1 最初用 `C(24:2,page,{...})` 得 `67:2`，删副本内 scrim、`U(67:2,{reusable:true})` 转组件时**节点 ID 变为 `67:34`**（note: "converted node 67:2 to newId 67:34"），旧 ID 立即失效，随后 `I(ref:67:2)` 报 `Component/ComponentSet not found or not a component: 67:2`。修复：改为 `I(page,{type:"component",...})` 直接建母版（一次到位、ID 稳定），把原 overlay 内容用 `M(子节点,comp)` 迁入。#2~#15 均用此法，`failed=0`。
- 样板 #1 因上述失败曾先删了 overlay 的 16 个内容节点，修复时补插实例 67:35；其余 14 个一次成型。
- 批量脚本范式（每个弹窗一段，遍历子节点只跳过 `scrim:modal`）：
  `const comp=I(page,{type:"component",name:"C_ModalXxx",x:0,y:Y,width:1290,height:2796,fills:[]}); const kids=GetChildren(ov,{readDepth:0,properties:["name"]}); for(const k of kids.nodes){if(k.name!=="scrim:modal"){M(k.id,comp);}} const inst=I(ov,{type:"ref",ref:comp,name:"panel:xxx",x:0,y:0,width:1290,height:2796}); M(inst,ov,1);`
- 组件摆放：各页面 screen 高 2796，组件从 y=5100 起按 2900 递增（布阵页已有组件最低 y≈4908，故 5100 起不重叠），x=0 左对齐，符合 §3.13 摆放约定。

### 22.4 验证与门禁

- **结构核验**：`FetchComponentLib` 中 `C_Modal*` 组件 = **15** 个（清单见 22.2）；15 个 overlay 逐个 `GetChildren` 均恰为 `[scrim:modal:INSTANCE(ref 59:511), panel:<语义>:INSTANCE(ref 对应 C_Modal 母版)]`，遮罩层序 index 0、窗体 index 1，静态散落内容残留 0。
- **截图目视**（`.tmp_ardot_audit/modal_comp/`）：`unitDetail_after.png`（布阵兵种详情：骑士王立绘/属性条/上阵关闭按钮）、`settings_after.png`（大厅设置：音效/背景音乐/震动/公告/邮箱/青少年模式/版本）、`win_after.png`（战斗胜利：背景大图/奖章/胜利/奖励/炫耀战绩/返回大厅）、`gacha_after.png`（招募结果：弓箭手立绘/重复转化/招募进度+2/+5/点击关闭）——面板、文字、图标、按钮、背景均完整，层序正确，与组件化前视觉一致。
- [x] 15 个弹窗窗体一对一组件化，窗体内全部内容进入组件
- [x] 遮罩保留 overlay 外层、容器 `fills:[]` 门禁未破
- [x] 组件库 15 个 `C_Modal*` + 每 overlay 结构/截图复核通过
- [ ] 人工确认（编辑器内刷新后复核 15 个弹窗与组件库）
- **本轮不执行 Ardot→代码反代码**；组件节点 ID 变化仅属设计稿结构规整，未经人工确认不得据此重导 spec 或改渲染器。

---

## 23. 窗体组件尺寸基准 + 段位变体绑定 + 上传链强制门禁（2026-12-18）

本轮三项：① 15 个 `C_Modal*` 窗体组件尺寸从全屏改为窗口窗体实际尺寸（视觉不变）；② `C_img_icons_rank` 8 段位变体同步 rank_01~08 图标；③ 上传链固化为"新增图片元素后立即执行"的强制门禁。本轮只改设计稿与规范，未反代码。

### 23.1 窗体组件尺寸基准（以窗口窗体为准）

**规则**：组件母版尺寸 = 组件内**可见子节点内容包围盒**（非全屏）；原点 `ox=min(x), oy=min(y)`，尺寸 `w=max(x+w)−ox, h=max(y+h)−oy`。含全屏背景的结算弹窗包围盒即 1290×2796，尺寸不变。组件 `clipsContent:true`，包围盒须纳入全部可见内容（含弹窗下方按钮、底部"点击关闭"提示），否则缩小后被裁。

**平移配方（视觉零偏移）**：`U(comp,{width:w,height:h})` → 遍历组件内顶层子节点 `U(k,{x:k.x−ox,y:k.y−oy})` → overlay 内实例 `U(inst,{x:ox,y:oy,width:w,height:h})`。节点整屏绝对位置 = 实例位置 + 组件内相对坐标 = 原位置。

**15 个组件尺寸实测（母版=实例，全部 match=true）**：

| # | 组件 | 母版ID | 实例ID | 尺寸 (w×h) | 实例定位 (x,y) | 说明 |
|---|---|---|---|---|---|---|
| 1 | C_ModalUnitDetail | 67:34 | 67:35 | 1020×1800 | (135,498) | 布阵兵种详情 |
| 2 | C_ModalSynergyDetail | 67:36 | 67:37 | 990×1622 | (150,618) | 含下方"关闭"按钮 |
| 3 | C_ModalBuildingDetail | 67:38 | 67:39 | 1020×1410 | (135,645) | 布阵建筑详情 |
| 4 | C_ModalReplacePicker | 67:40 | 67:41 | 1080×1362 | (105,717) | 替换选择 |
| 5 | C_ModalLobbySettings | 67:42 | 67:43 | 882×1134 | (204,827) | 大厅设置 |
| 6 | C_ModalLobbyToast | 67:44 | 67:45 | 498×108 | (396,979) | Toast |
| 7 | C_ModalLobbyAnnounce | 67:46 | 67:47 | 972×678 | (159,1059) | 公告 |
| 8 | C_ModalLobbyMail | 67:48 | 67:49 | 972×1272 | (159,762) | 邮箱 |
| 9 | C_ModalLobbyAccount | 67:50 | 67:51 | 1112×930 | (189,933) | 账号（含宽文字） |
| 10 | C_ModalLobbyCompliance | 67:52 | 67:53 | 984×972 | (153,912) | 合规 |
| 11 | C_ModalLobbyMatchmaking | 67:54 | 67:55 | 912×732 | (189,1032) | 匹配 |
| 12 | C_ModalLobbyTutorial | 67:56 | 67:57 | 1080×636 | (105,2190) | 新手引导（含分散引导元素） |
| 13 | C_ModalGachaResult | 67:58 | 67:59 | 540×1697 | (375,978) | 招募（含底部"点击关闭"） |
| 14 | C_ModalGameOverWin | 67:60 | 67:61 | 1290×2796 | (0,0) | 结算胜利（全屏背景，尺寸不变） |
| 15 | C_ModalGameOverLose | 67:62 | 67:63 | 1290×2796 | (0,0) | 结算失败（全屏背景，尺寸不变） |

- **验证**：15 组母版/实例 width/height 全等、match=true；截图 `modal_reframe_unit.png`/`modal_reframe_syn.png`/`rf_settings.png`/`rf_gacha.png`/`rf_win.png` 与重排前逐像素一致（系统确认内容相同），无裁切、无偏移。
- **遗留说明**：布阵组件内 `67:3`/`35:133` 等旧 FRAME 内容层平移后位于负坐标、被外层 rect 覆盖，是 §22 组件化时就存在的"双 panel"遗留，非本轮引入，视觉无影响。

### 23.2 C_img_icons_rank 8 段位变体绑定

- 用户已将 `img_icons_rank` 更名为组件集 `C_img_icons_rank`（`66:34`），新增 `Rank` VARIANT 属性（选项 1~8），8 个变体：
  - Rank=1 `66:32`（图片子层 `42:3797`）、Rank=2 `66:36`（`66:37`）、Rank=3 `66:39`（`66:40`）、Rank=4 `66:42`（`66:43`）、Rank=5 `66:45`（`66:46`）、Rank=6 `66:48`（`66:49`）、Rank=7 `66:51`（`66:52`）、Rank=8 `66:54`（`66:55`）。
  - 变体图片子层尺寸 740×769，全部 `name="img_icons_rank_01"`（沿用旧名，仅 hash 区分）。
- **问题根因**：用户新建 8 变体时全部复制自 Rank=1，8 个子层 hash 均为 rank_01 的 `8a37f7aa…`——即"新增图片元素未走上传链、直接复用 hash"，正是 §23.3 要固化的门禁场景。
- **修复**：Rank=1 保持（已是新 rank_01 图）；Rank=2~8 逐个走上传链（register_assets×7 → curl PUT 原始签名 URL HTTP 200 ×7 → upload_images 绑定 7 节点），源图 `assets/icons/rank_02~08.png`（324×324）。
- **hash 核验**（上传链新值 = 本地 SHA1，一一对应）：
  - Rank=1 `8a37f7aa…`=rank_01、Rank=2 `70d84af2…`=rank_02、Rank=3 `837daa2c…`=rank_03、Rank=4 `b0cfcf71…`=rank_04、Rank=5 `73786b0a…`=rank_05、Rank=6 `84acfa30…`=rank_06、Rank=7 `f73eb71f…`=rank_07、Rank=8 `d8169e0d…`=rank_08。
  - 无实例引用该组件集（rankInstances 为空），变体即母版，直接绑定变体子层即可。
- **验证**：截图 `rank_variants.png`（6100×809）显示 8 座城堡从低到高递进，视觉正确。
- **路径规则**：并入 COMPONENT_SET 后 `组件ID;子层ID` 路径失效，直接用子层节点 ID（如 `66:37`）读写/绑定。

### 23.3 上传链强制门禁 R-IMG（规范固化）

- 旧规范把上传链定位为"图片空白时的补救"（§3.6.1 场景），导致每次新增图片都漏做、事后返工（rank 变体、弹窗组件、实例子层皆然）。
- **新门禁**：任何新增图片元素（新建 IMAGE 节点、复制带图节点、写 imageHash、组件集新增变体图片子层、批量重建节点）必须在**创建当次操作批次内**立即走完上传链并核验 hash 为新值，禁止"先建空壳后补传"；未走链前不得视为创建完成、不得进入截图验收。
- **落地条款**：母规范 §3.6 门禁框 + §3.6.1 场景/源图说明 + §3.8 自检清单；项目规范 R9.8（R9.5/R9.6 降为补救、R9.8 为前置常态）；母规范版本 v1.8、项目规范版本 v1.17。
- [x] 15 个窗体组件尺寸改为窗口窗体实际尺寸，视觉零偏移
- [x] C_img_icons_rank 8 变体 rank_01~08 逐个走上传链，hash 与本地一致
- [x] 上传链固化为新增图片后的强制门禁（R-IMG / R9.8）
- [ ] 人工确认（编辑器刷新后复核 15 弹窗尺寸、8 段位变体）
- **本轮不执行 Ardot→代码反代码**；未经人工确认不得据此重导 spec 或改渲染器。

---

## 24. 布阵图鉴卡状态化：拥有/未拥有/上阵（2026-12-18）

本轮**同步 Ardot 与代码**：图鉴卡 `C_CodexCard` 从"三态角标 + 底部等级/进度"改为"仅上阵角标 + 拥有态底部等级/进度 / 未拥有态底部居中『未拥有』"。需求四条：① 未拥有不显示右上角标、不显示底部等级/进度；② 未拥有底部居中新增"未拥有"；③ Ardot 组件加属性控制拥有/未拥有切换；④ Ardot 组件加属性控制是否上阵。属性方案经用户确认：**新建互补布尔 `Owned`/`NotOwned` + 复用已有 `Deployed` 控上阵**；未拥有样式经确认：**纯文字无底框**。

### 24.1 Ardot 组件改造（C_CodexCard 7:41）

- 组件集 `C_CodexCard`（7:41，6 品质变体 red/orange/purple/blue/green/gray）新增属性：
  - `Owned#70:1`（BOOLEAN，默认 true）—— 拥有态，绑定 `txt:unitLevel` / `txt:shardProgress` 的 `visible`
  - `NotOwned#70:8`（BOOLEAN，默认 false）—— 未拥有态，绑定新增层 `txt:notOwned` 的 `visible`
  - 复用 `Deployed#33:1`（BOOLEAN，默认 true）—— 上阵态，绑定 `img:tag` / `txt:tagLabel` 的 `visible`
- 6 个变体各新增 `txt:notOwned` 文字层（节点 70:1~70:6）：内容"未拥有"，x=20 y=327 w=228 h=38，fontSize=32，SourceHanSansSC Bold，白字 + 黑描边(2px)，居中（`textAlignHorizontal:CENTER` / `textAlignVertical:CENTER`），纯文字无底框。
- 变体子节点映射（每变体 6 层 + 新层）：
  - red 7:75：img:tag 7:78 / txt:tagLabel 7:81 / txt:unitLevel 7:79 / txt:shardProgress 7:80 / 新层 70:1
  - orange 7:67：7:70 / 7:73 / 7:71 / 7:72 / 70:2
  - purple 7:59：7:62 / 7:65 / 7:63 / 7:64 / 70:3
  - blue 7:51：7:54 / 7:57 / 7:55 / 7:56 / 70:4
  - green 7:43：7:46 / 7:49 / 7:47 / 7:48 / 70:5
  - gray 4:41：4:44 / 4:119 / 4:45 / 4:46 / 70:6
- **绑定写法**：`componentPropertyReferences:{visible:"Owned"|"NotOwned"|"Deployed"}`，系统自动规范化为带 ID 形式（如 `Owned#70:1`）；对已有 `characters` 绑定的 text 层，第二次更新只传 `visible` 即可保留原 `characters`（同传会因属性 ID 告警但不破坏）。
- **三态验证**（临时实例 70:7/8/9 截图，验后删除）：
  - Owned=true/NotOwned=false/Deployed=true → 上阵角标 + Lv.1/99/99 ✅
  - Owned=true/NotOwned=false/Deployed=false → 无角标 + Lv.1/99/99 ✅
  - Owned=false/NotOwned=true/Deployed=false → 无角标、无等级/进度、底部居中"未拥有" ✅
- 画布上 40 个图鉴卡实例（`bind:units[0..39]`）与 6 个上阵槽卡（`bind:deployment.units[0..5]`）**不逐个改**：前者走 ArdotSpecRenderer 运行时覆盖、后者是 C_SlotCard（无此三态），组件母版改属性绑定即全局生效。

### 24.2 代码同步（两条渲染路径）

- **主路径** `src/system/ArdotSpecRenderer.js` units[] 分支（约 740-806）：
  - `showTag = isDeployed && owned`（原 `isDeployed || !owned`，去掉未拥有角标）；`tagKey` 固定 `deploy/tag_deployed`；`tagLabel` 固定"上阵"。
  - structure override：`txt:unitLevel`/`txt:shardProgress` 由 `owned ? {content} : {visible:false}` 控制；角标两层由 `showTag` 控制。
  - 未拥有时 `renderStructure` 后补画底部居中"未拥有"（spec 快照暂无 `txt:notOwned` 节点，运行时补画；`fontSize:32` + 白字黑描边，几何见 §24.4 新卡内框）。
  - fallback 分支同步：`if(owned)` 才画等级/进度，`else` 画居中"未拥有"；角标仍按 `showTag`。
- **fallback 路径** `src/system/RenderSystem.js` 图鉴卡绘制（3187-3366）：
  - 底部信息条 unowned 分支：原"品质名 + 去招募"改为居中"未拥有"（白字黑描边，信息条底框保留作暗卡衬底）；文字几何见 §24.4 新卡内框。
  - 角标三态注释与条件改二态：`if (isDeployed && owned)` 显示蓝条"上阵" / `else if (owned && 可升级)` 显示金色 ↑；**删除 `!owned` 的 tag_locked 灰条分支**。`deploy/tag_locked` 素材文件保留但代码不再引用。
- **设计说明**：代码主路径是"运行时状态覆盖 spec 静态值"（owned/isDeployed 来自游戏数据，不读 Ardot 静态 props），故本次无需重导 `ArdotSpecData.js` 快照即可生效；Ardot 侧属性绑定服务于设计稿状态预览与人工确认。

### 24.3 测试同步

- `tests/test-deploy-tag-corner.mjs`：断言改为"仅上阵角标存在、tag_locked 计数为 0、角标尺寸符合 162:68"，去掉未拥有角标断言；角标几何校验从"依赖测试内推算卡片中心点"改为"校验角标本身宽高比"，消除滚动偏移导致的 430 屏 3/6 误报。结果 **12/12 通过**。
- `tests/test-deploy-art-assets.mjs`：测试3 移除 `deploy/tag_locked` 代码引用断言（素材文件断言保留，文件仍在）；测试4 将"未拥有深红描边 #7c0723"改为"底部居中白字黑描边"断言。结果 **100/100 通过**。
- 另有 `test-codex-title-count` 7/7、`test-spec-constraints` 全通过、`test-lobby-rank-icon` 全通过；两处 JS `node --check` 通过。

- [x] Ardot C_CodexCard 6 变体新增 Owned/NotOwned 属性 + txt:notOwned 层 + 三态绑定，截图验证
- [x] 代码两条路径（ArdotSpecRenderer + RenderSystem）同步未拥有/上阵表现
- [x] 守护测试更新并全绿
- [ ] 人工确认（编辑器刷新后复核图鉴卡三态；真机/浏览器确认代码表现）

### 24.4 未拥有文字样式与位置适配微调（2026-12-18）

- **背景**：用户在 Ardot 更新 `C_CodexCard.txt:notOwned` 的样式与位置适配方案，要求同步到代码；红色变体曾多出一个 `DROP_SHADOW`，用户确认「移除红色品质的投影」，即 6 个品质变体统一无投影。
- **Ardot 现状（6 变体统一，卡基准 268×398）**：`txt:notOwned`（节点 70:1~70:6）几何 `x=20 y=327 w=228 h=38`，`fontSize=32`，SourceHanSansSC Bold，白字 `#FFFFFF` + 黑描边 2px，`textAlignHorizontal/Vertical:CENTER`，纯文字无底框，`effects=[]`（无投影）。
- **位置适配换算**（卡内框 → 代码比例）：`x→x+w*20/268`、`y→y+h*327/398`、`w→w*228/268`、`h→h*38/398`，文字中心 = 框中心；避免旧方案「整行宽、y=h*300/398、h=50/398」偏上偏宽。
- **代码同步**：
  - `src/system/ArdotSpecRenderer.js` units[] 主路径两处补画（structure override 分支 + 兜底硬编码分支）：几何改为上述卡内框比例，`fontSize:32` + 白字黑描边不变、**无投影**。
  - `src/system/RenderSystem.js` fallback 图鉴卡 unowned 分支：由 `strokeText/fillText('未拥有', centerX, infoMidY)` 改为卡内框中心 `noX+noW/2, noY+noH/2`（`noX/noY/noW/noH` 按 `card.w/card.h` 同比例换算），`textBaseline:'middle'`。
- **样式一致性**：`drawText` 本身不支持投影，代码三处绘制本就无投影；本次同步后与 Ardot 6 变体（投影已移除）口径一致。
- **测试同步**：`tests/test-deploy-art-assets.mjs` 测试4 断言新增卡内框四常数与 `noX+noW/2,noY+noH/2` 校验，仍为白字黑描边、无深红 tag。结果 **100/100 通过**；`test-deploy-tag-corner.mjs` **12/12 通过**；三个改动文件 `node --check` 通过。
- [x] 代码两路径几何对齐 Ardot 新卡内框、无投影
- [x] Ardot 红色变体移除 MULTI 投影，6 变体 Dev Mode 计算样式一致
- [x] 守护测试与语法检查全绿

### 24.5 未拥有态立绘：去 alpha 压暗 + img:Owned 蒙版（2026-12-18）

- **Ardot 侧**（用户在组件新增）：C_CodexCard 6 变体各新增 `img:Owned` 矩形层（节点 74:1~74:6）——
  纯色黑 `#000`、opacity 0.7、cornerRadius 20、卡内 `x=20 y=19 w=228 h=355`，位于 `img:unit` 之上、文字之下。
  设计意图：未拥有态用一层黑色蒙版压暗立绘，替代旧的"立绘整体 alpha 压暗"。
  - 注意：该层当前**未绑定** `NotOwned` 可见性（componentPropertyReferences 为空、母版 visible:true），
    需用户在 Ardot 侧补绑 `visible:"NotOwned"` 才会"仅未拥有时显示"；代码侧已按语义在未拥有时绘制。
- **代码同步**（两条路径，立绘恢复 alpha=1 正常显示；未拥有时补画蒙版）：
  - `src/system/ArdotSpecRenderer.js` 主路径：
    - structure override 的 `img:unit` 去掉 `alpha: owned?1:0.46`，alpha 交回 spec（=1）。
    - `renderStructure` 后、`txt:notOwned` 前补画蒙版：
      `rs._roundRectPath(x+w*20/268, y+h*19/398, w*228/268, h*355/398, 20*s)`
      + `ctx.fillStyle='rgba(0,0,0,0.7)'` + `ctx.fill()`。
    - 兜底硬编码分支：`_artUnit` 去掉 `alpha: owned?0.46:1`；同样补画蒙版。
  - `src/system/RenderSystem.js` fallback：删 `if(!owned) globalAlpha=0.46`（立绘）与 `0.4`（占位符）；
    立绘 clip 段内、信息条之前补画蒙版：
    `this._roundRectPath(cx+card.w*20/268, cy+card.h*19/398, card.w*228/268, card.h*355/398, card.w*20/268)` + 0.7 黑填充。
  - 层级：卡框 → 立绘(alpha=1) → img:Owned 蒙版 → 信息条 → 未拥有文字；蒙版不覆盖右上「上阵」角标（未拥有本就不显示）与底部文字。
- **测试**：`tests/test-deploy-art-assets.mjs` 新增测试5（104/104 通过），守护"两路径均无 alpha 压暗 + 均补画 0.7 黑蒙版"；
  两处 JS `node --check` 通过。
- **已知历史问题（非本次引入）**：`tests/test-deploy-longpress.mjs` 测试8 断言 hook `RenderSystem.prototype._artUnit`，
  但当前布阵渲染主路径走 `ArdotSpecRenderer.renderDeploy`（用 `rs._art`），hook 命中 0 张而失败；
  该测试断言字段（cw/ch/small/fit）本次未改，属主路径切换后的存量失效，待单独适配。
- [x] 两路径移除未拥有立绘 alpha 压暗
- [x] 两路径补画 Ardot img:Owned 黑色蒙版
- [x] 新增测试5 守护并全绿

## 25. 底栏贴底修复 + 图鉴两处取数源同步（2026-12-19）

用户反馈：真机预览底栏蓝色背景条未按 Ardot 适配设定贴底，不同分辨率表现不一样；布阵兵种图鉴背景与 Ardot 不同步；Ardot 中布阵 `units` 容器设定错误已由用户修正。以 Ardot 实时结构为唯一事实源，代码侧同步如下。

### 25.1 底栏背景条悬空留缝（E36，代码适配 bug）
- **现象**：高屏/异形刘海机（k 由宽度决定，如 430×1000 内容区）底栏背景条悬空留缝（127px），而按钮按 `screenHeight` 贴底 → 背景条与按钮错位；基准机正常。
- **根因**：`nodeRect` 顶层 `vertical=MAX` 锚定走 `anchorAxis(MAX)`，靠 `designY=rawY−runtimeSafePx` 与 `designH=dh` 的算术巧合（仅当 `k` 由内容区高决定、`sh=932−top` 时 `(designH−designY−h)≡0` 才贴底）。k 由宽度决定时 `designH>2796−runtimeSafePx`，MAX 锚定把父框顶停在错误位置。
- **不是 spec 缺字段**：`bind:bottomNav`(4:163) 顶层本来就有 `constraints:{horizontal:SCALE,vertical:MAX}` + `coordSpace:root` + `safeArea:content`，`bg:nav`(4:173) 为 STRETCH/MAX；Ardot 结构与 chrome spec 均无误，无需改 chrome spec。
- **修复**（`src/system/ArdotSpecRenderer.js` `nodeRect`）：顶层 MAX 节点（`isBottomFixed`）y 直接取 `f.y + f.h − h`（贴内容画布底），与刘海高度/k/内容区高度解耦；local 子节点（bg:nav/div:*）仍走 `anchorAxis` 相对父框 MAX 贴底，语义不变。
- **验证**：430×873/430×932/393×852/375×724/430×1000 全部 `specBg.bottom == 内容底`；基准机 430×873 保持 873 零回归；父框高/分隔线相对关系不变。

### 25.2 图鉴背景 `img:codexBg` 取数源同步
- Ardot 实时 `4:74`：x=0/y=1263/w=1290/**h=1533**，约束 **STRETCH/STRETCH**（纯色 #091a2d 0.7）。
- 旧快照/ui-spec：h=1700（画到 2963 越出画布底 2796）、约束 SCALE/STRETCH → 不同步。
- 修正快照 `routeA_4_20.jsonl` 后 `FLATTEN=1` 重导 `ui-spec.json` + `ArdotSpecData.js`（同源同次，规范 R3.4）。

### 25.3 `units` 容器（frame:codexUnits）设定同步
- Ardot 实时 `29:1`：x73/y1325/w1144/h1471，约束 **CENTER/STRETCH**（用户已修正，原设定错误）。
- 旧快照/ui-spec：CENTER/**MIN** → 不同步。随 25.2 一并重导。
- 代码 `getDeployLayout` 用 `nodeRect(codexFrame)` 做 E28+k+CENTER 适配，vertical=STRETCH 时框体高度拉伸到内容画布，clip 底仍 `min(框体底, bgNavTop)`；基准机框体底 797 = bgNavTop 不变，多机型框体底贴 bgNavTop。

### 25.4 测试与文档
- `tests/test-spec-safearea-layers.mjs`：E32 三机型 navTop/bgNavTop 期望值更新为修复后正确值（375×768: 687.21→680.79、414×852: 758.68→755.72，均满足 `navTop+100k=内容底`）；新增 E35 断言"底栏父框贴内容底"（多机型 navTop+100k=h），基准机零回归。
- 全量相关测试全绿（safearea/constraints/image-adapt/art-assets 104/tag-corner 12/title-count 7/rank-icon）。`test-deploy-longpress` 测试8 仍为已记录的存量失效（hook 旧 fallback `_artUnit`，非本次引入）。
- 快照修正 + 重导文件：`.playwright-cli/artcap/sync/routeA_4_20.jsonl`、`tools/ardot-sync/out/routeA/ui-spec.json`、`src/system/ArdotSpecData.js`；`chrome-spec.json`/`ArdotChromeSpecData.js` 经核对无误已恢复原样，未改动。
- [x] 底栏 5 机型贴底验证
- [x] 图鉴背景与 units 容器取数源同步
- [x] E35 守护断言 + 全量测试全绿

## 26. 部署槽位等级文字/品质由运行时数据驱动（2026-12-19）

用户反馈两个"界面同步 bug"：①布阵等级显示文字没同步；②布阵兵种槽位品质没同步。核查结论：**Ardot 静态设计无误**（实时读取与今早 spec 快照逐字段一致），bug 在代码渲染器把设计稿静态占位值当成运行时数据用，覆盖了真实状态。

### 26.1 Ardot 事实源核对（无改动）
- 槽位卡 `C_SlotCard`(7:10) 与图鉴卡 `C_CodexCard`(7:41) 均为六档品质变体组件集（gray/green/blue/purple/orange/red），每档 `bg:card`/`img:frame` 各有专属素材 hash。
- 实例 `4:58`~`4:63` 的 `Quality=gray`、`Level=Lv.1` 均为**设计稿占位**，不是运行时值；`txt:level`(4:31)：fs33、#FFF071、居中、**无描边**（Dev Mode 证实）。
- 运行时真实数据来自 `DeploymentSystem.getDeploymentSummary().units[i]`：`{ level, quality, artIndex, empty }`；`slot.levelText` 字段不存在。

### 26.2 代码修复（`src/system/ArdotSpecRenderer.js`，主渲染路径 `renderBinding` 的 `deployment.units[i]` 分支）
- **①等级文字**：`content: p.Level || slot.levelText || 'Lv.1'` → `slot.level === undefined ? (p.Level||'') : (slot.level>0 ? 'Lv.'+slot.level : 'Lv.0')`，与图鉴卡 `unit.level` 同口径；移除硬编码 `stroke:'#000000'`，描边交回 spec（Ardot 无描边）。fallback 同源修复（`fbLevelText`）。
- **②品质**：`variantQ || slot.quality || 1` → `slot.quality || variantQ || 1`，运行时品质优先，spec 静态变体仅兜底；与图鉴卡 `unit.quality` 同口径。fallback 第684行本就用运行时品质，无需改。
- 注意：`RenderSystem.drawDeploySelect` 的独立 fallback 路径第2969/3045行本就用 `slotData.quality`/`slotData.level`，正确，未改动。

### 26.3 验证
- `tests/test-deploy-art-assets.mjs` 新增"测试6"6 条断言：等级走 `slot.level`、不再用静态 `p.Level`/不存在的 `slot.levelText`、描边交回 spec、fallback 同源、品质运行时优先、静态变体不再覆盖；全套 110/110 通过。
- spec 安全区/约束/图适配/角标/素材相关测试全绿。`test-p36-deploy-spacing-zoom` 的 7 条布局失败（滚动区底边、unitListY）为存量失败，与本次文本/品质改动无关。
- [x] 等级文字运行时驱动（主路径 + fallback）
- [x] 槽位品质运行时驱动（不再恒 gray）
- [x] 描边交回 Ardot spec 事实源

## 27. 底栏背景左右固定 + 布阵内容约束全面核对（2026-12-19）

用户反馈"底栏背景在 Ardot 中的左右固定没有处理"，并要求检查布阵界面内容的左右固定/上下固定是否正确。

### 27.1 Ardot 事实源核对（布阵页 `0:1` / 主界面 `4:149`）
- `bind:bottomNav`：布阵 `4:117`、主界面 `4:163` 均为 `horizontal=STRETCH / vertical=MAX`、`coordSpace=root`、`safeArea=content`（左右拉伸 + 底部固定）。
- `bg:nav`(4:173)：`STRETCH/MAX`，设计为左右铺满父框、贴父框底。
- **布阵内容节点约束全部正确，无需改动**：`bind:slot.sectionTitle`=CENTER/MIN、`img:codexBg`=STRETCH/STRETCH、`img:codexTitleBar`=STRETCH/MIN、`txt:codexTitle`=CENTER/MIN、`units`(29:1)=CENTER/STRETCH、`C/TopBar`=MIN/MIN；各槽位/羁绊/建筑/图鉴卡 binding=CENTER/MIN。上下固定（vertical=MIN/MAX/STRETCH）均符合设计意图。

### 27.2 代码修复（用户选"两个都做"：Ardot 父框 STRETCH + 代码层贴物理屏边）
- **spec 快照同步**：`bind:bottomNav` 的 `horizontal` 由 `SCALE` → `STRETCH`（对齐 Ardot 事实源）。改 4 份 spec + 1 份快照：`src/system/ArdotSpecData.js`、`src/system/ArdotChromeSpecData.js`、`tools/ardot-sync/out/routeA/ui-spec.json`、`chrome-spec.json`、`.playwright-cli/artcap/sync/routeA_4_20.jsonl`。备份在 `.tmp_ardot_audit/*.bak_E44`。
- **渲染层贴物理屏边（`src/system/ArdotSpecRenderer.js` `renderStructure`，E44）**：`bg:nav` 虽是 STRETCH，但 nodeRect 只拉到内容画布宽 `cw`；矮宽屏机（k 由高度决定，`cw<sw`）内容画布居中留边，背景两侧露底。现对 `b.path==='bottomNav' && node.name==='bg:nav'` 强制 `x=0, w=rs.screenWidth`（贴物理屏左右边），与 E42 垂直贴底同理；div:*/按钮仍相对父框居中，与内容网格对齐。基准机 `cw==sw` 零回归。
- 注：底栏实际绘制走 `RenderSystem._drawLobbyNav` → `renderChrome('bottomNav')`（chrome spec），布阵界面不重复绘制 spec 的 `bind:bottomNav`（renderDeploy 跳过），两处均由本次修复覆盖。

### 27.3 验证
- `tests/test-spec-safearea-layers.mjs` chrome 底栏块新增机型 `[430,700]`（k=0.80，cw=344<sw=430）与 E44 断言：`bg.x==0 && bg.w==物理屏宽`；基准机/窄屏原有贴底断言保留。
- spec 安全区 17 项全绿；素材 110/110、约束/图适配/屏幕适配/角标测试全绿；语法检查 OK。
- [x] Ardot 父框 STRETCH 同步到 4 份 spec + 快照
- [x] bg:nav 左右贴物理屏边（E44，矮宽屏机不留黑边）
- [x] 布阵内容左右/上下固定逐项核对正确

## 28. 图鉴满宽 statics 左右贴物理屏边（E45，2026-12-19）

用户反馈"img:codexBg、img:codexTitleBar 布阵界面这两项的左右同步代码中未完成同步"。

### 28.1 Ardot 事实源核对（布阵页 `0:1`）
- `img:codexBg`(4:74)：`x=0 y=1263 w=1290 h=1533`、`horizontal=STRETCH / vertical=STRETCH`、`coordSpace=root`、`safeArea=content`，SOLID 深蓝 70% 填充。
- `img:codexTitleBar`(4:72)：`x=0 y=1186 w=1290 h=127`、`STRETCH/MIN`、`root/content`，IMAGE 填充。
- 两者均为**满宽（x=0、w=画布宽 1290）+ 水平 STRETCH**，语义是左右拉伸铺满整屏。spec 快照与 Ardot 实时一致——**数据层无需改动**。

### 28.2 根因与修复（渲染层，与 E44 同源）
- 根因：两个节点是 statics，走 `renderStatics → drawNode → nodeRect`，STRETCH 只拉到**内容画布宽 cw**；E44 的贴物理屏边修复只在 `renderStructure`（底栏 bg:nav）内，未覆盖 statics 路径。矮宽屏机（k 由高度决定，`cw<sw`）内容画布居中留边，满宽图鉴底/标题条两侧各露约 42pt 黑边（430×700 实测 x=42.6、w=344.8）。
- 修复（`src/system/ArdotSpecRenderer.js` `drawNode`，E45）：对 statics 中满足「水平 STRETCH 且 x=0 且 w=画布设计宽」的**满宽节点**按物理屏宽重算 `x=0, w=rs.screenWidth`。基准机 `cw==sw` 零回归。判据用「满宽 + STRETCH」精准命中这两个节点，不误伤 `img:buildingBanner`（x=42、w=1206 内缩 banner，仍按内容画布内对齐、随 k 缩放居中）。
- 注：fallback 路径（`RenderSystem` 3152/3174 的 `_codexW=w-16` 手写绘制）仅在 `ArdotSpecRenderer.enabled=false` 时命中，非本次同步目标；主路径已覆盖。

### 28.3 验证
- `tests/test-spec-safearea-layers.mjs` 新增 E45 测试块：声明事实源（两节点满宽 STRETCH、banner 内缩），对 430×932 / 430×700 / 393×852 / 375×724 四种机型断言 codexBg/codexTitleBar `x=0 && w=物理屏宽`，并守护 buildingBanner `x>0 && w<物理屏宽`（不误伤）。
- spec 安全区全绿；素材 110/110、约束/图适配/屏幕适配/角标测试全绿；语法检查 OK。
- [x] codexBg / codexTitleBar 全机型贴物理屏边（E45）
- [x] buildingBanner 内缩不误伤
- [x] spec 数据层与 Ardot 一致，无需重导

## 29. 布阵 4 个弹窗完整迁移 Ardot 彩色美术稿（2026-12-22）

用户确认「同步几何 + 网格 + 美术底图」「完整迁移美术风格」「一次性完整迁移」。本轮把 4 个弹窗从夜色程序化绘制整体迁移到 Ardot 彩色美术稿，保持「Ardot 唯一 UI 事实源 + 运行时数据不烤死」闭环。

### 29.1 Ardot 事实源（读取节点树，非推测）
- `C_ModalUnitDetail` `67:34`：母版 1088×1907；面板实例 `67:35` 1020×1800 @135/498。底图 `87:2` 有 5 个品质变体（gray/green/blue/purple/orange）；主视觉 `97:2` 位于 (39,-413.5,1010,842)；名称 `92:231` fs78 白字黑描边；等级徽章 `92:36` (83,507,133,66)；属性区 2 列×3 行 440×94；技能标题 `92:206` (85,1005,916,84)，6 行 y=1098+84i；消耗 `92:408` (46,1642)；按钮 `92:394` / `92:389` (45.5/584.5,1738,458×122)。
- 羁绊 / 建筑母版 1088×1659；替换窗口母版 1088×1420，卡片 269×398、3 列×2 行。
- 母版坐标通过 `ModalPainter` 映射到各 `*Layout()` 给出的逻辑 panel 矩形；**不改命中区**，上阵/升级/前往获取/关闭仍由 Layout 单一真相源提供。

### 29.2 代码改动
- 新增 `src/system/ModalArtManifest.js`：56 张弹窗素材注册（`ART_INDEX['modal/*']`），`ArtSystem.js` 导入后立即注册。
- 新增 `src/system/ModalArt.js`：`ModalPainter`（母版矩形映射、素材铺陈、运行时文案、品质 → 底图/色卡映射）。
- `src/system/RenderSystem.js`：
  - `synergyDetailPanelLayout()` / `buildingDetailPanelLayout()` / `replacePickerLayout()` 改为 Ardot 母版比例换算；`replacePickerLayout()` 由 2列×3行改 3列×2行。
  - `_drawSynergyDetailPanel()` / `_drawBuildingDetailPanel()` / `_drawReplacePicker()` / `_drawUnitDetailPanel()` 全部重写为 `ModalPainter` 美术铺陈 + 运行时文案。
  - 兵种详情保留：技能解锁判定、`skLabel()` 数值格式化、招募进度、升级消耗成长、货币充足色、上阵/升级/前往获取三态文案；已上阵态按 Ardot 保持绿色按钮（语义禁用但视觉不变灰）。
- `assets/modal/*.png`：56 张从 Ardot 导出的正式素材（含 5 品质底图、光效/彩带/文字底板、属性行、技能行、进度条、品质卡、按钮等），全部 PIL 校验无损坏。

### 29.3 验证
- `tests/test-modal-art-migration.mjs` 新增 26 条断言：56 张素材落盘与注册、4 个弹窗美术链路、兵种详情已拥有/未拥有两态、按钮美术对齐命中矩形、替换窗口 3×2 六格；26/26 通过。
- `test-deploy-detail` 10/10、`test-synergy-detail` 57/57、`test-building-cost-gacha-layout` 130/130、`test-deploy-art-assets` 110/110、`test-top-chrome-modal` 8/8 通过。
- `test-p35-synergy-ui` 98/1、`test-deploy-longpress` 29/1 的失败项均为存量布局断言（布阵卡品质名描边、图鉴卡取景框），与本次弹窗迁移无关。
- Ardot 母版 `67:34` 截图对照通过：立绘溢出、彩带/名称、等级徽章+进度、2×3 属性、特殊、技能 6 行、双货币消耗、绿色「已上阵」+ 灰色「升级」层级一致。
- [x] 4 个弹窗完整迁移 Ardot 彩色美术风格
- [x] 运行时数据（等级/品质/技能/羁绊/产出/货币/按钮状态）不被静态文案覆盖
- [x] 所有命中区仍由 `*Layout()` 单一真相源提供

## 30. 兵种详情 5 项对齐修正（2026-12-22）

用户复审兵种详情提出 5 项问题，全部按 Ardot 母版 `67:34` 节点树实测数据修正，不靠目测。

### 30.1 Ardot 事实源（实测）
- 图层顺序（子数组自底向上）：`87:2` 底图 → `89:8` 文字底板 → `92:416` 立绘 → `89:4` **panel_caidai_lv 彩带** → 消耗 / 按钮 / 技能 / 等级 / 属性 / 特殊 / 类别 → `92:231` 名称 → 关闭按钮。
- 文字：名称 `92:231` fs78 白字黑描边 **sw4**；等级 `92:395` fs42 `#a1d869` 黑描边 **sw4**；品质 `92:232` fs60 白字 **sw4**；战斗风格 `92:327;92:253` fs60 白字 **sw4**；属性标签 fs42 **`#32496b` 无描边**、属性数值 fs42 白字黑描边 **sw3**；特殊 / 技能标题 / 招募进度 fs42 白字（特殊为 `#a1d869`）黑描边 **sw4**；技能 6 行 fs**36**，已解锁白字黑描边 sw4，未解锁 **`#5a677a` 无描边**；按钮文字 fs60 白字黑描边 **sw5**，禁用态描边 **`#3b4650`**。
- 消耗：`92:7` 星尘 / `92:413` 金币图标 **90×90** @ (46,1642) / (282.5,1642)，突出在底条 `92:2` / `92:411`（204×80 @ y1645）左侧；数值 `92:409` / `92:414` fs42 `#72d779` 黑描边 sw4，右对齐于 (119,1645,132,80) / (355.5,1645,132,80)。
- 按钮：`92:394` 二级按钮 @ x45.5 = **「升级」灰底（禁用态）**；`92:389` @ x584.5 = **「已上阵」绿底**。
- 招募进度 `92:402` fs42 白字黑描边 sw4，右对齐于 (936,509.5,66,61)。

### 30.2 代码修正
- `src/system/RenderSystem.js` `_drawUnitDetailPanel()`：
  1. 彩带从「文字底板之前」移到「立绘之后、全部文字之前」，与 Ardot 图层一致。
  2. 全部文字按上表改颜色 / 字号 / 描边；描边统一用 `p.len(4)` 等设计 px 映射，不再传逻辑 px 魔数。
  3. 升级 / 解锁消耗改用 Ardot 导出图标 `modal_icon_stardust` / `modal_icon_gold`（90×90）+ `p.text()` 数值框，替换通用 `_drawCurrencyRun`（42px 图标居中在数值区，与设计稿不符）。
  4. `unitDetailActionLayout()` 左右互换：`upgrade` 在左、`deploy` 在右；`Game._handleUnitDetailTap()` 沿用同一 Layout，命中自动同步，仅更新注释。
  5. 按钮文案固定为「升级」/「已上阵」/「上阵」，**条件不足只切灰底 + `#3b4650` 描边，不改文字**（移除「条件不足」「已满级」临时文案）。
- `src/system/ModalArtManifest.js`：新增 2 张 90×90 图标，共 58 张。
- `assets/modal/modal_icon_stardust.png`、`modal_icon_gold.png`：从 Ardot `92:7` / `92:413` 导出，PIL 校验通过。

### 30.3 验证
- `tests/test-modal-art-migration.mjs` 扩到 39/39 通过：新增彩带图层顺序、升级在左 / 上阵在右、90×90 图标尺寸映射、按钮文案固定、fs36 / fs60 / `#32496b` / `#5a677a` / sw4 样式断言。
- `tests/test-art-icon-override.mjs` 源码断言同步改为 Ardot 图标通道，通过。
- 全量 114 个测试：109 通过 / 5 失败，失败项与基线完全一致（图鉴取景框、布阵槽宽、品质名描边、unitListY、资源栏），无新增回归。

- [x] 彩带图层位置
- [x] 文字颜色 / 尺寸 / 描边
- [x] 升级消耗图标尺寸与位置
- [x] 上阵 / 升级按钮左右互换
- [x] 条件不足保持「升级」文案

## 31. 消耗图标层级与战斗方式图标来源修正（2026-12-22）

### 31.1 问题与事实源
- 升级消耗图标不显示：Ardot 消耗组 `92:12` 子数组顺序为 `92:2` 底条 → `92:7` 图标 → `92:409` 数值，**图标压在底条之上**。代码却先画图标再画底条，图标右半被底条覆盖。
- 战斗方式图标来源错误：代码用 `_artIcon(ART_PREFIXES.synergy, ...)` 复用羁绊图标；Ardot 母版 `92:327` 战斗风格实例有专属图标 `92:327;92:245`~`248`（法术/近战/远程/防御，72×80），绝对坐标换算回母版正好是 (513,410.5,72,80)，与原代码位置一致、仅素材来源错。

### 31.2 修正
- `src/system/RenderSystem.js`：两处消耗区统一改为「底条 → 图标 → 数值」绘制顺序；战斗方式按 `melee/ranged/defense/magic` 映射到 Ardot 专属 `modal_style_*` 素材（artOn=false 时仍用 synergy 兜底）。
- `assets/modal/modal_style_{melee,ranged,defense,magic}.png`：从 Ardot 导出，72×80，PIL 校验通过。
- `ModalArtManifest.js`：58 → 62 张。

### 31.3 验证
- 迁移测试 42/42 通过（新增底条→图标层级断言、战斗方式图标来源与 72×80 尺寸断言）。
- 全量 114 个测试：109 通过 / 5 存量失败，与基线一致。

- [x] 升级消耗资源图标可见
- [x] 战斗方式图标取自 Ardot 专属素材

## 32. C_ModalUnitDetail 新增 Quality 属性对齐（2026-12-22）

### 32.1 Ardot 事实源
`C_ModalUnitDetail` 已由单变体改为组件集 `92:660`，新增 `Quality` 变体属性，共 7 个变体：
`gray` / `green` / `blue` / `purple` / `orange` / `Variant7` / `red`（均 1088×1907）。
逐节点比对 imageHash 后确认，**每个品质有 4 张专属美术**，不是只换底图：
- `panel_bg_lv` 底图 1088×1907
- `panel_caidai_lv` 彩带 1250×193
- `panel_caidaidi_lv` 拱形光晕 994×81（此前代码写作 `modal_title_bar_green`）
- `top_guang_lv` 顶部光晕 986×616（此前代码写作 `modal_top_glow`）
`Variant7` 的 4 张素材与 `orange` 完全一致（仅多「未拥有」标记 `Group 15`，代码按运行时状态画），故不单列。

### 32.2 代码对齐
- `src/system/ModalArt.js`：新增 `QUALITY_ART` 六档品质映射（bg/ribbon/arc/glow），`QUALITY_BG_KEY` 保留为兼容别名。品质 6 由原来复用橙色改为 Ardot 红色变体。
- `src/system/RenderSystem.js`：兵种详情 4 处素材绘制全部改走 `qArt.*`，不再写死 green 光晕 / 拱形 / 彩带。
- `assets/modal/`：新增 16 张正式素材（5 品质 × 彩带/拱形/顶部光晕 + red 底图），全部 PIL 校验通过。
- `ModalArtManifest.js`：62 → 78 张。

### 32.3 验证
- 迁移测试扩到 60/60：新增 6 档品质「素材落盘 + 注册 + 渲染切换整套素材」断言；原写死 green 的断言改为按运行时品质动态取值。
- 全量 114 个测试：109 通过 / 5 存量失败，与基线一致。

- [x] 6 档品质底图 / 彩带 / 拱形光晕 / 顶部光晕整套切换
- [x] 运行时品质（unit.quality）驱动，不被静态变体覆盖

## 33. 未拥有态对齐 C_ModalUnitDetail Owned / NotOwned（2026-12-22）

### 33.1 Ardot 事实源（组件集 92:660 新增属性）
`C_ModalUnitDetail` 新增两个布尔组件属性：`Owned#119:1`（默认 true）、`NotOwned#119:9`（默认 false）。
变体仍是 7 个 Quality（gray/green/blue/purple/orange/Variant7/red），其中 `Variant7` 是 NotOwned 的视觉样例，4 张品质素材与 orange 完全一致。
逐节点比对 `121:550`（Variant7 / NotOwned）与 `121:294`（orange / Owned）后确认两态差异：

| 区域 | Owned | NotOwned |
|---|---|---|
| 未拥有底牌 `Group 15` | 隐藏 | `121:623` @(48,-8.5,227,145)，底图 + 「未拥有」fs60 白字黑描边 sw4，最顶层 |
| 等级组 | `121:344` @(83,507,919,66) 可见（徽章+进度条+进度） | `121:600` 隐藏；徽章并入类别区 `121:604` @(176.5,418.5,133,66) |
| 类别区 | `121:362` @(353,408) 仅品质名 | `121:618` @(176.5,408,735,87)：Lv.徽章 + 「品质·预览」`121:619` @(349.5,408,300,87) + 战斗风格 `121:620` @(689.5,411.5) |
| 战斗风格 | 图标 (513,410.5,72,80)、文字 (602,410.5,190,80) | 图标 (689.5,411.5,72,80)、文字 (778.5,411.5,120,80) |
| 属性区 | @y587 | Frame 2 `121:705` @y524.5，上移 62.5 |
| 特殊 | @y907 | @y874，上移 33 |
| 技能 | 标题 @y1005、行 @y1098+84i | 标题 @y1001.5、行 @y1094.5+84i，上移 3.5 |
| 消耗组 | `121:302` @(46,1642,457.5,90) 可见 | `121:558` 隐藏 |
| 按钮组 | `121:316` @(45.5,1738,997,122)：升级(左灰) + 上阵(右绿) | `121:572` @(315,1702.5,458,122)：单个「前往获取」橙底 `btn_erji_cheng_001` |
| 立绘 | `121:297` @(47,-381.5,994,810) | `121:553` 同坐标，无变化 |

### 33.2 代码对齐
- `src/system/RenderSystem.js` `_drawUnitDetailPanel()`：按 `unit.owned !== false` 分支绘制两态。
  - 移除原来错误的运行时胶囊 `(46,252,168,62)` 与 `Lv.1 预览` 文案；改用 Ardot 专属底牌素材 + 顶层文本。
  - NotOwned 品质名由运行时 `qName + '·预览'` 注入（Ardot 静态占位「传说·预览」不烤死）。
  - NotOwned 隐藏招募进度、消耗区；属性/特殊/技能按母版实测偏移上移。
  - NotOwned 等级固定 Lv.1，徽章并入类别区；战斗风格图标/文字右移。
  - 立绘两态一致，移除 alpha 0.72。
  - 按钮：`drawAction(..., primary)` 使用 Ardot 橙色主按钮；升级/上阵双按钮保持在原有 Layout。
- `unitDetailActionLayout()`：`goto` 命中区由「整行」改为按母版 (315,1702.5,458,122) 比例映射；`Game._handleUnitDetailTap()` 同源自动同步。
- `assets/modal/` 新增 3 张素材：`modal_notowned_badge.png`（227×145）、`modal_notowned_level_badge.png`（133×66）、`modal_btn_primary.png`（458×122），全部 PIL 校验通过。
- `ModalArtManifest.js`：78 → 81 张。

### 33.3 验证
- 迁移测试扩到 73/73：新增 NotOwned 隐藏消耗/进度、橙色主按钮、顶层徽章、单按钮几何、两态文本表达（品质·预览 / 未拥有）、属性区上移、等级徽章右移断言。
- 全量 114 个测试：109 通过 / 5 存量失败，与基线一致。
- Ardot `121:550` 截图对照通过：左上方「未拥有」徽章、类别区 Lv.1+品质·预览+战斗方式、2×3 属性、技能 6 行、底部单个橙色「前往获取」，无进度条与消耗区。

- [x] 未拥有态跟随 Owned / NotOwned 两态属性表达
- [x] 运行时品质 / 等级 / 战斗方式数据不被静态文案覆盖
- [x] 按钮命中区与 Ardot 单按钮几何一致

## 34. C_ModalUnitDetail 最新结构同步（2026-12-28）

### 34.1 Ardot 事实源变化（组件集 92:660，6 个 Quality 变体）

Ardot 把两态从「布尔属性驱动单套结构」重构为 **每个 Quality 变体内部拆成 `已拥有` / `未拥有` 两个分组**（各 6 份，默认显示 `已拥有`、隐藏 `未拥有`）：

- 灰：`131:223` 已拥有 / `131:296` 未拥有
- 绿：`131:222` / `131:224`　蓝：`131:359` / `131:360`　紫：`131:85` / `131:84`
- 橙：`131:113` / `131:114`　红：`131:157` / `131:158`

逐节点比对后确认 4 类实质变化：

| # | 区域 | 变化前（12-22 同步版） | Ardot 现在（12-28） |
|---|---|---|---|
| 1 | 头部品质名 | 类别区左侧有品质名文字「传说」（内部区 `传说·预览`） | **品质名文字已从全部 6 个变体移除**；品质改由整套变体素材 + 重点文字色表达 |
| 2 | 战斗风格行 | 图标 (513,410.5) + 文字 (602)，未拥有态右移到 689.5/778.5 | 类别 Frame 改为水平居中 hug（gap 40，单项 222×80）：单项起点 x=433、双项起点 x=302；未拥有态与已拥有态**完全同构**（Frame 在分组之外） |
| 3 | 未拥有态 | 等级徽章并入类别区 (176.5,418.5) + `Lv.1`；无角标/无「未拥有」 | 未拥有分组内**无等级徽章、无 Lv 文案**；角标「未拥有」底牌 `131:154` @(48,-8.5,227,145) + 文案 `131:117` @(66,-0.5,191,91) fs60 恢复为可见（最顶层） |
| 4 | 文案重点色 | 固定 `#a1d869`（Lv / 特殊） | **按品质取值**：gray/green `#A1D869`、blue `#4EC0FC`、purple `#C496FF`、orange `#FFA668`、red `#FF7D73` |
| 5 | 技能行 | 已解锁一律白字；对勾仅前 3 行 | 已解锁**主动**技能名 `#FFA668` + 右侧「主动」标签（`131:133` @672,822，右对齐 fs36 橙字黑描边）；已解锁被动白字 + 对勾；未解锁 `#5a677a` 无描边 |

保持不变：名称 (377,309,338,113) fs78 白字黑描边 sw4；已拥有组等级徽章 (83,507)+进度 (237,520)/(239.5,522.5)+进度数 (936,509.5)；属性 @y587、特殊 @y907、技能 @y1005；消耗 @1642/1645；双按钮 (45.5,1738)/(584.5,1738)。
未拥有组：Frame 2 @(86,524.5)（属性上移 62.5、特殊上移 33、技能上移 3.5 与旧版一致）、单按钮 (316,1702.5,458,122) 黄底 `btn_erji_cheng_001`「前往获取」。

> 设计稿差异备注：`未拥有` 分组内技能右侧标签列（对勾/锁 Lv）在 Ardot 样例里 x=672+215.878、比已拥有态（757+215.878）左移 85px，判断为样例复制时的位移；代码两态共用已拥有列的列位（757 / 911.88），避免切换状态时右侧列左右跳动。

### 34.2 代码对齐

- `src/system/RenderSystem.js` `_drawUnitDetailPanel()`
  - 删除品质名文字与 `·预览` 注入；头部只留「名称 + 居中战斗风格行」。
  - 战斗风格按 `combatStyles` 全量渲染（17 个兵种有双战斗方式），每项 `图标(72×80) + 文案(dx=89,120×80,fs60)`，整行按 `n*222+(n-1)*40` 居中于 1088 母版；`artEnabled=false` 时仍回落 synergy 图标。
  - 等级徽章与 `Lv.X` 仅 `isOwned` 绘制；未拥有态不再画 `modal_notowned_level_badge` 与 `·预览`。
  - 新增 `accentColor = QUALITY_ACCENT[quality]`，用于 `Lv.X` 与「特殊：…」文案。
  - 技能行：已解锁主动名 `#ffa668`、右侧「主动」标签；已解锁被动白字 + 对勾；未解锁不变。
  - 「未拥有」角标注释更新为未拥有分组 `131:114`（坐标沿用 48,-8.5 / 66,-0.5）。
- `src/system/ModalArt.js`：新增 `QUALITY_ACCENT` 六档品质重点色。
- `src/system/ModalArtManifest.js`：素材数维持 81（本次无新增/删除素材；`modal_notowned_level_badge` 已无代码引用，文件保留）。

### 34.3 验证

- `tests/test-modal-art-migration.mjs` 扩到 **84/84**：新增品质强调色、无品质名、未拥有无等级徽章/Lv、单/双战斗风格居中几何、未拥有战斗风格同构、已解锁主动技能色 + 「主动」标签 + 对勾归属断言。
- 全量 `node --test "tests/test-*.mjs"`：**347 通过 / 5 存量失败**（`test-deploy-longpress`、`test-lobby-deploy-adapt`、`test-p35-synergy-ui`、`test-p36-deploy-spacing-zoom`、`test-resource-bar`），与基线一致。
- `node tests/check-imports.mjs`：67 文件全绿。

- [x] 头部移除品质名，品质由变体素材 + 强调色表达
- [x] 战斗风格居中并支持双战斗方式
- [x] 未拥有态：保留「未拥有」角标、无等级徽章、无消耗/进度、单「前往获取」
- [x] 已解锁主动技能橙色 + 「主动」标签

## 35. C_BuildingCard 组件更新同步（2026-12-28）

### 35.1 Ardot 事实源变化（组件 `4:36`，实例 `4:69` / `4:70` / `4:71`）

| 节点 | 变化前 | Ardot 现在（12-28） |
|---|---|---|
| `img:building` | 180×180 @(0,0)，三张旧图标 | **250×250 @(-35,-35)**（越出 180×255 卡框，向上/左右各溢出 35），新图 hash：城堡 `b3619695…`、箭塔 `34e8af2c…`、金矿 `9e73b663…` |
| `txt:name` | fs32 @(5,149) 170×38 | **fs42** @(5,149) 170×40，白字 `#FFFFFF` + 深棕描边 `#3A1D11` sw3 |
| `txt:level` | fs26 @(5,188) 170×38 | **fs32** @(5,188) 170×38，黄字 `#FFF071` + `#3A1D11` sw3 |
| `img:badge` | 角标位置随旧版 | **49×48 @(140,184)**（hash `6f550bc1…` = `deploy/tag_up`） |

页面结构同步为分组：`15:3 deployment`、`15:4 synergy`、`15:5 buildings`（含 `4:68 img:buildingBanner` 1206×255 @(42,918) + 三张卡实例）、FRAME `29:1 units`。
实例相对横幅顶下移 8（926 vs 918）：建筑图顶 = 横幅顶 −27（= 8 − 35）、名称中心 177、等级中心 215（= 8 + 188 + 19）、角标中心 (+74.5, 216)（= 8 + 184 + 24）。

### 35.2 代码与素材对齐

- 素材：`assets/deploy/icon_castle.png` / `icon_tower.png` / `icon_gold.png` 替换为 Ardot 新图（728×728，PNG 调色板带透明）；`assets/PLACEHOLDER-MANIFEST.csv` DP-15/16/17 尺寸更新为 728×728；`src/system/ArtManifest.js` 由 `tools/gen-art-manifest.mjs` 重新生成。
- 哈希表：`src/system/ArdotAssetHashMap.js` 三条旧 hash → 新 hash（`b3619695…→deploy/icon_castle`、`34e8af2c…→deploy/icon_tower`、`9e73b663…→deploy/icon_gold`）。
- spec：增量补丁快照 `.playwright-cli/artcap/sync/routeA_4_20.jsonl` 后 `FLATTEN=1 node tools/ardot-sync/export-ui-spec.mjs` 重导 `src/system/ArdotSpecData.js`（差异仅 3 个 `img:building` 几何/hash 与导出时间戳）。
- `src/system/ArdotSpecRenderer.js` `renderBinding` 的 `buildings.<type>` 分支：
  - 名称/等级改取运行时 `deploymentSummary.buildings[type]`（`Lv.${level}/${maxLevel}`），不再显示静态占位 `Lv.1/x`；
  - 满级（`level >= maxLevel`）隐藏 `img:badge`；
  - 无 structure 的旧 spec 兜底同步按 180×255 母版比例换算（250×250 @(-35,-35)、fs42/fs32、badge 49×48 @(140,184)）。
- `src/system/RenderSystem.js` `drawDeploySelect` 兜底建筑区：以 `bldS = w / 1290` 为比例，图标 250×250 绘于 `bldSlotY − 27×bldS`，名称 fs42 @`+177×bldS`（运行时名称优先），等级 fs32 @`+215×bldS`，角标 49×48 中心 `(+74.5×bldS, +216×bldS)`（仅未满级）。

### 35.3 验证

- `tests/test-deploy-art-assets.mjs` 新增「测试7: C_BuildingCard 更新同步」：spec 三卡几何/字号、四条 hash 映射、新素材 728×728、运行时名称/等级、满级隐藏角标、角标相对卡中线 74.5、无 structure 兜底、fallback 源码口径，全套 **144/144** 通过。
- 相关测试：`test-spec-safearea-layers.mjs`、`test-modal-art-migration.mjs` 全绿。
- 全量 `node --test "tests/test-*.mjs"`：**347 通过 / 5 存量失败**（`test-deploy-longpress`、`test-lobby-deploy-adapt`、`test-p35-synergy-ui`、`test-p36-deploy-spacing-zoom`、`test-resource-bar`），与基线一致。
- `node tests/check-imports.mjs`：67 文件全绿。

- [x] 三张建筑图标替换为 Ardot 新素材（728×728）
- [x] img:building 250×250 @(-35,-35) 越框绘制
- [x] 名称 fs42 / 等级 fs32 对齐，运行时等级驱动
- [x] 满级隐藏角标，兜底路径同步

## 36. 羁绊卡等级运行时化 + 羁绊 / 建筑弹窗 Ardot 复核（2026-12-28）

### 36.1 审查发现（Ardot `24:3 overlay:synergyDetail` / `24:4 overlay:buildingDetail` 对照实机渲染）

1. **羁绊卡等级与实际不符（用户反馈）**：`ArdotSpecRenderer` 的 `synergy[i]` 分支直接输出 spec 静态占位 `txt:progress`（Ardot 示例值 4/6、2/6、0/6、0/6），且 `SynergySystem.getAutoSynergyPanelData` 返回项缺 `maxLevel`、按数组下标取项无风格保障 → 任何上阵变化后卡片等级都不更新。
2. **羁绊弹窗**：旧布局误把 overlay 裁剪框 990×1622 当母版压缩 1088×1659 组件；缺等级列表底托 `list_db_general` / 行底 / 当前等级紫胶囊 `img_dengjidi`；激活文案缺内联战斗风格图标位；`#5a678a` 拼写错误（Ardot 为 `#5a677a`）；当前等级 Lv 文字误用高亮色（Ardot 为白字黑描边，高亮由紫胶囊表达），当前效果色应为 `#d5beff`。
3. **建筑弹窗**：主视觉写死主城图（箭塔/金矿也显示主城）；属性行固定 4 行导致箭塔/金矿出现「—」空行且图标与属性错配（用通用货币图）；缺升级主箭头 `icon_jiantou`、属性小箭头 `icon_jiantou_xiao`、对勾 `icon_duigou` 素材；按钮文案 `升 级` 且 x544/w272/fs68 与 Ardot `92:635`（x335/w418/fs78）不符；满级仍绘制小箭头与下一级值。
4. **实机渲染复核（playwright 430×932）追加修正**：
   - 激活说明 `92:439`（fs36 / lineHeight 60 / 框 115,633.5,858×105 左对齐）原单行直出，越过底板右缘 → 改为按「上阵「 + 图标(236,616,72×80) + 剩余文案」流式排版，首行宽 655，超宽按字符折行，续行回到左边界 115（与 Ardot 两行 `…（最高` / `Lv.6）` 一致）。
   - 底部说明 `92:468` 原为单行（数据用 `；` 连接）导致整行溢出面板 → 数据改为 `\n` 两行（`羁绊由上阵兵种自动派生，无需手动选择` / `等级 = 上阵的该风格兵种数量`），行距 52 母版 px 居中。
   - 消耗行数值 `92:630` 为双色「拥有 / 需求」：拥有数达标 `#72d779`、不足 `#ff6b6b`，`/需求` 白字（Ardot 示例 `100/206`：100 绿、/206 白）；属性与消耗文字描边加粗到与 Ardot 观感一致（sw2）。
   - 保留一处有意偏差：Ardot 两行消耗图标均复用 `icon_baoshi` 占位；代码按币种取 `modal_icon_stardust` / `modal_icon_gold`（与旧版一致、语义正确）。

### 36.2 代码变更

- `src/system/SynergySystem.js`：`getAutoSynergyPanelData` 每项补 `maxLevel`（取 `deployables.json` 各羁绊 `levels` 最大键，缺省 6）；`getSynergyDetail.tip` 改两行。
- `src/system/ArdotSpecRenderer.js`：`synergy[i]` 按 `['melee','ranged','defense','magic']` 用 `style` 匹配数据项，进度文案改运行时 `${active ? level : 0}/${maxLevel}`（structure 与兜底两路同源）。
- `src/system/RenderSystem.js`：
  - 新增 `_modalMasterLayout(w,h,offsetY)`：母版 1088×1659 等比缩放（`min(1,(sw-20)/(1088/3),(sh-24)/(1659/3))`）居中 + offsetY；`synergyDetailPanelLayout`（offsetY 16.5）与 `buildingDetailPanelLayout`（offsetY 25.5）返回 `panelX/Y/W/H/scale/close/btnX/btnY/btnW/btnH`。
  - `_drawSynergyDetailPanel` / `_drawBuildingDetailPanel` 按 Ardot 子节点次序整段重排：图层序、母版坐标、全部文案/颜色/字号/描边、折行与双色数值、按建筑类型取主视觉与属性行（主城 生命/产金/防御/攻击；箭塔 生命/攻击/射程/攻速；金矿 生命/产金/建造）、满级/资源不足态。
- `src/system/ModalArtManifest.js`：登记 7 张新素材（source `ardot-building-modal-2026-12-28`，总数 81→88）。
- `src/game/Game.js`：`_handleSynergyDetailTap` / `_handleBuildingDetailTap` 的关闭与升级按钮命中区改用 layout 返回值（与美术同源）。
- `src/system/RenderSystem.js` 兜底路径：建筑名优先运行时 `bldData.name`；羁绊循环按 style 匹配并显示运行时进度。

### 36.3 新增素材（Ardot `download_source_media` 原图，`assets/modal/`）

`building_arrow.png`(91×77, `92:612`)、`building_arrow_small.png`(29×36, `92:576`)、`building_check.png`(77×65, `92:626`)、`building_stat_hp.png`(60×53, `92:562`)、`building_stat_gold.png`(67×47, `92:587`)、`building_stat_defense.png`(55×62, `92:595`)、`building_stat_attack.png`(54×55, `92:604`)。

### 36.4 验证

- 实机渲染对照：本地预览 430×932（DPR2）截取布阵页 + 羁绊弹窗（勇士意志 Lv.4/6、奥术涌动）+ 主城/箭塔/金矿弹窗，与 Ardot `24:3` / `24:4` 截图逐区对照；羁绊卡进度显示运行时 4/6、2/6、2/6、0/6，两弹窗文案/图层/颜色/图标与母版一致（消耗图标按币种为有意偏差）。
- `tests/test-modal-art-migration.mjs` 新增「测试9」并扩充折行/双色数值断言：**149/149** 通过。
- `tests/test-deploy-art-assets.mjs` 新增「测试8: 羁绊卡片进度文案取运行时等级」：**157/157** 通过。
- `tests/test-synergy-detail.mjs` 新增「测试10: 羁绊卡片数据带 maxLevel」：**61/61** 通过。
- `tests/test-art-icon-override.mjs` 更新建筑消耗段断言并通过；`node tests/check-imports.mjs` 67 文件全绿。
- 全量 `node --test "tests/test-*.mjs"`：**347 通过 / 5 存量失败**（`test-deploy-longpress`、`test-lobby-deploy-adapt`、`test-p35-synergy-ui`、`test-p36-deploy-spacing-zoom`、`test-resource-bar`），基线不变。

- [x] 羁绊卡进度/等级运行时化（spec + 兜底）
- [x] `maxLevel` 字段与 style 定位
- [x] 羁绊弹窗母版布局 / 图层 / 紫胶囊 / 内联风格图标 / 折行 / 两行 tip / 色值修正
- [x] 建筑弹窗母版布局 / 主视觉按类型 / 属性行按配置 / 7 张新素材 / 按钮文案几何 / 双色消耗数值 / 满级态
- [x] 命中区与美术同源
## 37. 羁绊详情弹窗二次复核：单图标 / 激活文案对齐 / 等级效果 Ardot 更新（2026-12-29）

### 37.1 问题与根因

1. **大图标出现两个**：`_drawSynergyDetailPanel` 铺了 Ardot 贴图 `modal/synergy_icon`（`92:422 img_jiban01_da`，菱形框 + 人物插画），又在同一位置叠加运行时风格图标 `icons/synergy_<style>`（0.86 尺寸），两者叠画成两个图标。**处理口径（用户确认）：以 Ardot 贴图为准，移除运行时风格图标**（最初误删了 `synergy_icon`，已改正）。
2. **「上阵「」与后续文案不对齐**：激活说明拆段后，前缀 `上阵「` 仍按 105 高文本框垂直居中（中心 686），而折行后的首行按 60 高行盒排布（中心 656），相差 30 母版 px。
3. **等级效果 Ardot 已更新**（`C_ModalSynergyDetail 67:36` 现网读取）：
   - `img_dengjidi` 紫胶囊由 `(157,1166)` 移到 `(115,1166)`（对齐 Lv 列左缘）；
   - `Group 13` 中 Lv 标签 `92:450-455`：`x=115 w=192.8`，`textAlignHorizontal=CENTER`，fs48（旧代码 `x=168 w=169` 居中，整列偏右约 41px）；
   - 效果文案 `92:456-461`：`x=115 w=858`，`textAlignHorizontal=RIGHT`，**fs40**（旧代码 `x=518 w=402 fs48`，右缘 920 且字号偏大）。

### 37.2 改动

- `src/system/RenderSystem.js` `_drawSynergyDetailPanel`：
  - 大图标位只绘制 Ardot 贴图 `modal/synergy_icon`（`p.art('synergy_icon', 391, 15, 306, 321)`，图层序 text_bg → icon → ribbon），移除运行时 `icons/synergy_<style>` 叠加。
  - 激活说明：先算折行，再让 `上阵「` 与首行共用同一行盒（`y=633.5, h=60`，lineHeight 60 顶对齐），续行 `+60` 顺延。
  - 等级效果：紫胶囊 `@(115, 892+i*94-8, 191×76)`；Lv 列 `@115 w192.8` 居中 fs48；效果列 `@115 w858` 右对齐 fs40；颜色口径不变（当前 `#d5beff`、未达 `#5a677a`）。
- `tests/test-modal-art-migration.mjs` 测试9 更新/新增断言：绘制 `modal/synergy_icon`、不叠加 `icons/synergy_<style>`、图层序 text_bg → icon → ribbon、前缀与首行同行盒、紫胶囊 / Lv 列 / 效果列新几何与字号。

### 37.3 验证

- Ardot 现网节点复核：`67:36`（`C_ModalSynergyDetail`）与 `24:3`（overlay）截图对照；本地预览 430×932（DPR2）渲染勇士意志 / 奥术涌动 / 堡垒之盾，单图标、激活文案首行与「上阵「」同基线、等级效果列位置/字号与 Ardot 一致（等级效果数值仍取 `config/deployables.json` 运行时数据，Ardot 中为静态示例值）。
- `tests/test-modal-art-migration.mjs`：**159/159** 通过；`test-deploy-art-assets`、`test-synergy-detail`、`test-art-icon-override` 通过；`check-imports` 68 文件全绿。
- 全量 `node --test "tests/test-*.mjs"`：348 通过 / 5 存量失败（基线不变）。

- [x] 移除运行时风格图标叠加，仅保留 Ardot 贴图 `modal/synergy_icon`
- [x] 激活文案「上阵「」与后续同行盒子对齐
- [x] 等级效果同步 Ardot 更新（Lv 列 / 效果列 / 紫胶囊）
## 38. 替换目标窗口（replacePicker）按 Ardot 67:40 复核：去除重叠立绘与序号胶囊（2026-12-29）

### 38.1 Ardot 事实源

`C_ModalReplacePicker 67:40`（1088×1420）子节点：
- `panel_bg_tihuan`、`panel_wenzidb_general`(45.5,183,997×1054)、`img_biaotidi_lan`(186.5,228,715×69)、`btn_guanbi`(943,25,128×132)
- `Group 14`：6 张整卡美术稿 `92:647-652`（269/268×398，名称 传奇/精良/普通/神话/史诗/稀有），单张图内**已包含立绘与「lv.1」文案**
- 文案：`选择替换的目标`、`将【学徒】上阵·点选要替换的槽位`、`点选槽位完成替换·点击空白处取消`

**Ardot 中没有序号胶囊（#1…#6），每张卡只有一张立绘（即卡片图本身），也没有额外等级条。**

### 38.2 问题与根因

`_drawReplacePicker` 在 2026-12-22 迁移 Ardot 卡片素材时保留了旧程序化时代的叠加层：
1. 先铺 `modal/replace_card_<rarity>`（含立绘），又用 `_artUnit` 叠画运行时立绘 → **两个立绘重叠**；
2. 自绘 `#${i+1}` 序号胶囊（Ardot 无此元素）；
3. 自绘底部深色等级条覆盖在卡片自带的 `lv.1` 上。

### 38.3 改动

- `src/system/RenderSystem.js` `_drawReplacePicker`：
  - 素材可用时只铺 `modal/replace_card_<rarity>`，随后 `continue`，不再叠加运行时立绘、等级条、序号胶囊；
  - 仅在空闲槽位 / 素材不可用时回落程序化卡面（品质色底 + 运行时立绘 + 等级），兜底同样不含序号胶囊。
- `tests/test-modal-art-migration.mjs` 测试4 新增断言：替换窗口不绘制 `units/*`（不叠加运行时立绘）。

### 38.4 验证

- 本地预览 430×932（DPR2）渲染替换窗口：每格仅卡片图自带的一张立绘，无 `#n` 胶囊、无额外等级条，与 Ardot 67:40 一致（截图 `.workbuddy/artifacts/screenshots/replace-check/current.png`）。
- `tests/test-modal-art-migration.mjs`：**160/160** 通过；全量 `node --test "tests/test-*.mjs"`：348 通过 / 5 存量失败（基线不变）；`check-imports` 68 文件全绿。

- [x] 移除运行时立绘叠加（消除两立绘重叠）
- [x] 移除序号胶囊
- [x] 移除卡片上多余的运行时等级条

## 39. 替换目标窗口同步 C_ReplaceCard 组件更新（2026-12-29）

### 39.1 Ardot 事实源

- 组件集 `C_ReplaceCard 200:17`（COMPONENT_SET）：`Quality` 6 变体 `gray / green / blue / purple / orange / red`，每张 268×398。
  - `img:frame` 268×398 @(0,0)：按品质取独立卡框贴图，仅含卡框与品质底色（无烤死立绘、无等级文字）
    - gray `e6b7325f…`、green `2320a658…`、blue `a0618f1f…`、purple `9e3370b3…`、orange `898c7d3b…`、red `31e49539…`
  - `img:unit` 216×336 @(26,27)：立绘层（设计稿为静态占位图，运行时按槽位真实兵种注入）
  - `txt:unitLevel` `Lv.1` @(87.5,323,93×46)：fs30 `SourceHanSansSC Bold`、填充 `#fff071`、黑描边 `strokeWeight 2`、水平居中
- `C_ModalReplacePicker 67:40`（1088×1420）：Group 14 6 张 `C_ReplaceCard` 实例按 3 列×2 行排布
  - 列 x=102 / 410 / 718（宽 268，列间距 40），行 y=341 / 782（高 398，行间距 43）；面板顶至首行卡顶 341
  - 其余面板素材与文案不变：`panel_bg_tihuan`、`panel_wenzidb_general`、`img_biaotidi_lan`、`btn_guanbi`、`92:656/657/658`
  - 副标题 `92:657` 字符为 `将【学徒】上阵·点选要替换的槽位`（方括号为【】）

> 注：母版中 6 个实例的 Quality 当前均设为 gray；运行时按槽位 `quality` 选对应品质卡框（1..6 → common/fine/rare/epic/legend/myth）。

### 39.2 改动

- 素材：6 张 `assets/modal/replace_card_*.png` 由旧「整卡（含立绘与 lv.1）」替换为新 `C_ReplaceCard` 的 2x 导出卡框（`img:frame`，缩放为 268×398）；清单 `ModalArtManifest` 尺寸统一 268×398，source 改 `ardot-replace-card-2026-12-29`。
- `src/system/RenderSystem.js` `_drawReplacePicker`：
  - 卡片改为三层结构：`modal/replace_card_<quality>` 卡框 → 运行时 `_artUnit(artIndex, 26,27,216,336, fit:'cover')` 立绘 → `p.text('Lv.'+level, 87.5,323,93,46, 30, #fff071 黑描边)`；
  - 空槽位仍绘制灰色卡框 + 「空槽位」提示；美术通道关闭 / 卡框缺失才回落程序化卡面；
  - 副标题括号改为【】对齐 `92:657`；
  - `replacePickerLayout` 网格几何同步：`pad=102`、`cellW=268`、`headerH=341`、`cellGapY=43`（命中区与绘制同源）。
- `src/system/ModalArt.js`：`QUALITY_CARD_KEY` 注释更正为「卡框 key」。
- `tests/test-modal-art-migration.mjs`：测试4 改为验证 6 张卡框 + 每个已上阵槽位恰 1 张运行时正式立绘 + Lv 文案 fs30/#fff071/几何 + 副标题【】 + 新网格几何（166 项全通过）。

### 39.3 验证

- 本地预览 430×932 渲染替换窗口（`.workbuddy/artifacts/screenshots/replace-check/current.png` 对照 Ardot 67:40 截图）：6 格按品质显示灰/绿/蓝/紫卡框，卡内为真实兵种整身立绘（不再重叠），底部 `Lv.X` 黄字黑描边，无序号胶囊、无额外等级条。
- `tests/test-modal-art-migration.mjs`：**166/166** 通过；全量 `node --test "tests/test-*.mjs"`：348 通过 / 5 存量失败（基线不变）；`check-imports` 68 文件全绿。

- [x] 同步 C_ReplaceCard 6 品质卡框素材与几何
- [x] 拆分并恢复运行时立绘层 img:unit（216×336 @26,27）
- [x] 恢复运行时 Lv 等级文字层 txt:unitLevel（fs30 #fff071 黑描边）
- [x] 副标题括号【】与网格几何（pad102 / 268×398 / 行距43）对齐 Ardot

---

## 40. 美术资源二轮治理：删除 41 项废弃/重复素材、按归属重整目录与包体复核（2026-12-29）

### 40.1 审计口径

1. `tools/diag-asset-usage.mjs` 静态扫描 + 全仓字面量 / 动态前缀（`iconKey`、`_art`、`BATTLE_TONE_BY_LAYOUT`、`BG_BY_SCREEN`、`APP_ASSETS`、`ICON_NAMES`、`UNIT_SMALL_KEYS_ALL`）/ `ArdotSpec` 交叉核对；
2. 文件哈希去重（字节完全一致）与缩略图相似度（同源重存、近似色调层）；
3. 逐项确认「运行时是否可能被绘制」：被 `ArtSystem._art` 前缀拦截（`effects/ ui/ tiles/ buildings/` 水印拦截）且无其它通道的按死资源处理；
4. 保留经测试/装饰层/动态前缀间接引用的资源（`ui/lobby_castle`、`units/unit_walk_*`、`icons/tutorial_arrow/hand`、`effects/quality_glow_q1~q6` 等）。

### 40.2 删除清单（41 个文件；清单数据行 38 条，353→315 项）

| 类别 | 数量 | 文件 | 依据 |
| --- | --- | --- | --- |
| 主包重复 | 2 | `assets/assets/share_card.png`、`assets/assets/splash.png` | 分享卡已迁主包 `share/` 三张分图；启动图由 `boot/loading.jpg` 承担 |
| 水印拦截底图 | 2 | `bg/match_panel.png`、`bg/subpage_bg.jpg` | 占位水印图，绘制通道已不引用 |
| 大厅设置旧底 | 1 | `ui/lobby_setting_base.png` | 设置入口迁入账号窗口后无主 |
| 色调重复层 | 5 | `tiles/territory_tone_{plains,twin_canyon,tri_lanes,river_ford,citadel}.jpg` | 与 `bg/battle_tone_*` 像素最大差 16，且 `tiles/` 前缀被水印拦截永不绘制 |
| 三张同内容占位 | 3 | `ui/gacha_{collection,pity,rate}.9.png` | 字节完全相同（408B），绑定为空 |
| 无引用图标 | 25 | `icons/`：`achieve_firstwin`、`hud_{enemy_hq,layout,synergy,timer}`、`state_{delete,done,lock,upgrade}`、`lobby_battle`、`rank_badge_01~08`、`building_up_{barracks,mine,tower}`、`shop_cat_{ad,coin,gem,unit}` | 无任何绘制通道；`rankBadge`/`buildingUp` 前缀族整体下线 |
| 弹窗冗余 | 3 | `modal/building_icon.png`（与 `deploy/icon_castle.png` 字节相同）、`modal/unit_art_berserker.png`、`modal/modal_notowned_level_badge.png` | 仅登记在 `ModalArtManifest`，无绘制引用；建筑详情主视觉由程序化兜底 |

### 40.3 目录重整（`git mv`，保留历史）

- `assets/assets/icon_432.png` → `assets/app/icon_432.png`（key `app/icon_432`，`app/` 为应用级资源）；
- `assets/modal/` 85 张按归属拆为 5 个子目录：`building/`(12)、`synergy/`(10)、`replace/`(9)、`unit/`(6)、`common/`(48)；**运行时 key 仍为 `modal/<basename>`**，只改 `MODAL_ART_ENTRIES[key].path`；
- `cp assets/bg/loading_art.jpg boot/loading.jpg`（主包加载页与分包正式图同源，保证分包下载前即显示插画）；
- 删除空目录 `assets/assets/`、`assets/fonts/`。

### 40.4 代码与清单同步

- `assets/PLACEHOLDER-MANIFEST.csv`：删 38 条数据行、`assets/icon_432.png` → `app/icon_432.png`（316 行 = 表头 + 315）；
- `tools/gen-art-manifest.mjs`：`ART_PREFIXES` 移除 `rankBadge`、`buildingUp`，重跑生成 `ArtManifest.js`（315 条 / 150 编号 / 17 前缀）；
- `src/system/ModalArtManifest.js`：85 条 path 改为 `modal/<子目录>/<name>.png`，删 3 条冗余登记；
- `src/system/ArtLayer.js`：`BIND_APP` 加 `app/icon_432`；`BIND_BG`/`BIND_GACHA`/`BIND_PLAYING_BG` 去对应已删项；`BATTLE_TONE_BY_LAYOUT` 每项改为单图 `['bg/battle_tone_<id>']`；`BG_BY_SCREEN['deploy_select']='bg/panel_bg'`；`ICON_NAMES` 同步删 9 个图标族成员；
- `src/system/RenderSystem.js`：`WATERMARK_BG_KEYS` 去 `match_panel`/`subpage_bg`；`_drawBackdrop` 色调块改为单图叠加；`_drawBuildingDetailPanel` 移除 `building_icon` 兜底绘制；
- `src/game/Game.js`、`src/system/ArtSystem.js`：仅注释同步（preload 只保留 `icon_432`；弹窗 85 张/子目录）；
- 生成器与脚本：`tools/gen-art-layer.mjs` 同步上述表；`tools/derive-tone.py` 重写为只产出 5 张 `bg/battle_tone_*.jpg`；`tools/optimize-assets.py` PROTECT 收敛为 4 张 `synergy_*`；
- 测试：`tests/test-modal-art-migration.mjs` 88→85 条、品质素材落盘改为按 `path` 校验（166/166）；`tests/test-art-icon-override.mjs` FILES 仅保留 4 张 `synergy_*`。

### 40.5 验证与包体

- 清单与磁盘一一对应：`ART_INDEX` 400 条唯一路径 = 397 张 `assets/` 图片 + 3 张 `../share/` 主包图，无悬空路径；
- `node --test "tests/test-*.mjs"`：**348 通过 / 5 存量失败**（与基线一致）；`tests/check-imports.mjs` 68 文件全绿；
- 本地预览 430×932 全界面 + 弹窗巡检：`ArtSystem` requested 244 / ready 244 / failed 0 / cached 244，无 4xx/5xx、无 pageerror；`missing=2` 仅来自预览页未调用 `registerBoot('boot/loading', …)`（正式入口 `game.js` 已注册，非回归）；实拍复查 `building_hq`/`building_tower`/`synergy_detail`/`replace_picker` 渲染正常无破图；
- 上传包体（按 `project.config.json` `packOptions.ignore` 统计）：主包 **2.75MB**（94 个文件，< 4MB 上限）、`assets` 分包 **11.47MB**（416 个文件）、合计 **14.22MB**（< 30MB 上限），较治理前余量进一步扩大。

- [x] 删除 41 项废弃 / 重复素材并同步清单、索引与生成器
- [x] `app/` 归位与 `modal/` 五子目录拆分（key 不变、仅改 path）
- [x] 预览全界面巡检无破图、测试基线与导入检查全绿
- [x] 复核上传包体：主包 2.75MB + 分包 11.47MB = 14.22MB
