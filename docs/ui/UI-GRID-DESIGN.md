# 占地之王 · 全量 UI 栅格图设计文档

> 版本：v2（2026-11-30 重建）。v1 设计稿与方案稿已归档至 `docs/archive/ui/`（`layout-grid.html`、`battle-grid.html`、`component-grid.html`、`UI-LAYOUT-PLAN.md`）。
> **真值口径**：本文所有坐标/尺寸以 `src/` 当前代码为准；归档 HTML 是可视化参考，若与代码冲突，以代码为准。素材编号见 `UI-ART-REQUIREMENTS.md`，风格语言见 `docs/art/ART-STYLE.md`。

---

## 0. 结论先行

1. 全游戏有 **两套纵向栅格**：子界面用 `L_SCALE`（静态三段），战斗用 `B-SCALE`（相机视口 + HUD 带）；大厅独立用「0–72% 可见窗口」模型，不套前两者。
2. 所有子界面共用同一条基线：`STATUS 8→60 / CONTENT 72→h-80 / FOOTER h-80→h-16`，安全底 16；标题胶囊按资源栏簇宽动态左限，禁止各屏自填顶边。
3. 微信安全区采用**方案 B**：图片零变形（scaleY 恒 1），逻辑屏高 = 物理高 − top − bottom；`applySafeArea()` 同步 Game / Render / Input 三方。加载页是唯一例外，用物理高铺满。
4. 绘制与点击命中共用 `RenderSystem` 的 `static *Layout()` 函数；改几何必须同时改渲染与命中，且跑对应测试，否则会出现"看得见点不到"。
5. 左上角资源栏只显示**金币 / 钻石 / 星尘**三项；奖杯属于天梯段位信息，不在资源栏出现，只在段位徽章、榜单和结算变化提示中保留。

---

## 1. 坐标系与安全区

| 概念 | 真值 | 代码位置 |
| --- | --- | --- |
| 逻辑屏 | `screenWidth × screenHeight`（已扣除安全区） | `Game.applySafeArea` |
| 微信安全区 | top≈44 / bottom≈34（iPhone 灵动岛典型值） | 入口 `game.js` 读 `wx.getWindowInfo().safeArea` |
| 方案 B | scaleY 恒 1，图片零变形；逻辑高 = 物理高 − top − bottom | `Game.applySafeArea({top,bottom,left,right}, physH)` |
| 三方同步 | 同一次调用同步 Game / RenderSystem / InputSystem 的高度 | `Game.applySafeArea` |
| 渲染 translate | 所有屏幕内容绘制前 `ctx.translate(0, safeAreaTop)` | `RenderSystem.renderScreen` |
| 命中反算 | `(screenY − safeAreaTop) / safeAreaScaleY` 反推逻辑坐标 | `InputSystem`、`Game.handleScreenClick` |
| 加载页例外 | `renderLoadingScreen()` 直绘全屏，用 `physScreenHeight`，底部提示 `safeAreaBottom + 24` | `Game.renderLoadingScreen` |

> 浏览器预览验证必须显式调用 `window.__game.applySafeArea({top:44,bottom:34,left:0,right:0}, 物理高)`；直接调 `renderSystem.setSafeArea` 会漏同步高度，导航会画进黑底区被裁。

---

## 2. 子界面统一栅格 `L_SCALE`

源码：`RenderSystem.L_SCALE(w, h)`（`src/system/RenderSystem.js:503`），纯计算、不依赖 ctx，渲染与命中共用。

```
┌───────────────────────────────────┐ y=0
│ ▣资源栏(左上)      ┌─标题胶囊─┐   │ 状态带 y=8, h=52
│ ▣▣                 └──────────┘   │
├───────────────────────────────────┤ y=72  内容区顶（唯一滚动区）
│  SIDE=16                    SIDE=16│
│                                   │
├───────────────────────────────────┤ y=h-80 内容区底
│ ┌返回┐            ┌──主CTA──┐    │ 操作带 h=56，距底 16
└───────────────────────────────────┘ y=h
```

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `STATUS_Y / STATUS_H` | 8 / 52 | 状态带：资源栏与标题胶囊同一水平线 |
| `CONTENT_TOP` | 72 | 8 + 52 + 12 呼吸位 |
| `CONTENT_BOTTOM` | `h − 80` | `h − 16 − 56 − 8` |
| `FOOTER_H / FOOTER_GAP` | 56 / 16 | 底部操作带 / 距底 |
| `SIDE` | 16 | 内容区左右安全边 |
| `ctaRect` | x=`BACK_BTN.x + 80 + 12 = 108`，w=`max(80, w−108−16)`，h=48，y=`h−16−48` | 主 CTA 与返回按钮同一操作带 |
| `tier` | S: `w≤360 或 h≤640`；M: `360<w≤400`；L: `w>400` | S 档区块间距 24→12、标题 18→16、隐藏非关键图示 |

`BACK_BTN = { x:16, w:80, h:35, bottom:16 }`（`RenderSystem.js:31`）。标题胶囊左限由 `headerLeftLimit(values, w)` 按资源栏簇宽 + 8 呼吸位动态计算，不用 320 屏硬编码 104。

**共用框架的 8 个界面**：`deploy_select / gacha / shop / tech_panel / battle_pass / quest / achievement / leaderboard`。这些界面共用同一套顶部状态带、内容区和底部操作带。新增子界面时要一起登记，否则背景会显示成临时深色面板。

---

## 3. 战斗栅格 `B-SCALE`

源码：`RenderSystem.drawHUD()` 注释与实现（`RenderSystem.js:2679` 起），基准 430×932。

```
y=0      ┌──────────────────────────────┐
         │ 状态带A：金币/兵力/计时/敌资源  │ 0–55
y=55     ├──────────────────────────────┤
         │ 对战态势带：双方HP/羁绊/布局    │ 55–112
y=120    ├──────────────────────────────┤
         │      棋盘视口（相机，不滚动）   │ 120–h-96
y=h-96   ├──────────────────────────────┤
         │ 手势提示带（非按钮）           │ h-96–h-16
y=h-16   └──────────────────────────────┘ 安全底
```

- 棋盘是相机视口：`HEX_FLATTEN=0.707`、`hex.size=52`、`fitScale` 默认 1.5（钳制 0.5~2.0）；本栅格只重排 HUD，不动棋盘几何与命中。
- 标题右端不得越过敌资源左缘：`titleMaxW = max(96, w−234)`，用 `measureText` 逐字截断昵称。
- S 档（w≤360/h≤640）：状态带压到 36、对战带 48、操作带图标省略文字；L 档棋盘视口左右限宽避免地块被拉扁。
- 战斗界面无实体按钮；唯一实体入口是设置（大厅保留，战斗中已移除）。

---

## 4. 共用组件与视觉契约

| 组件 | 绘制方法 | 关键参数 / 约束 |
| --- | --- | --- |
| 界面底 | `_screenBg(bgKey, artAlpha)` | 复用 `bg/lobby_bg`；压暗层 `0.52/0.24/0.34/0.58`；底图缺失退化夜景渐变，不露白 |
| 标题 | `_screenHeader(title, opts)` | `{cy, accent}`；按 `headerLeftLimit` 让开资源栏 |
| 区块标题 | `_sectionLabel(text,x,y,opts)` | `{accent, hint, hintRight}`；默认按"压背景"取浅色，卡内传 `onLight:true` |
| 内容卡 | `_cardBg(rect, opts)` | 圆角 14、厚底 4px、投影 blur8；弱面用 `flat:true` |
| 列表行 | `_listRow(rect, opts)` | 高 32/64 双档；任务/成就/排行/账号通用 |
| 进度条 | `_progressBar(rect, ratio, opts)` | ratio 自动夹 0~1 |
| 页签 | `_tabs(rect, labels, activeIndex, opts)` | 返回各段命中框；商店/科技/排行榜底部分页带 |
| 主按钮 | `_primaryButton(rect, label, opts)` | 明黄 `#FFD23F` → 橙 `#FF8C42`，圆角 14，白描边 2 |
| 空状态 | `_emptyState(cx,cy,text,opts)` | 云白卡 + 灰蓝说明 + 主 CTA |
| 返回 | `_drawBackButton(ctx)` | 与 `BACK_BTN` 同源，SHELL 屏自动切云白胶囊 |

**两套文字色阶不可混用**：云白卡内主 `#16304F` / 次 `#2B4A6F` / 弱 `rgba(22,48,79,0.45)`；直接压夜景用 `ON_DARK.title #EAF8FF` / body `0.88` / hint `0.55`。背景明度 ≤ L130，云白卡 ≈ L227，卡片是全屏唯一亮面。老基础库缺 `arcTo/clip/arc` 时必须降级可画且不抛错，由 `tests/test-ui-shell.mjs` 锁定。

---

## 5. 逐屏栅格

### 5.1 加载页 `loading`

- 入口：冷启动 / 分包加载中；渲染方法 `Game.renderLoadingScreen()`，**不走** `renderScreen` 的 translate 包裹。
- 真值：背景用 `physScreenHeight` 铺满物理屏（误用内容区高会在真机底部露出纯色空缺）；进度条 / 提示文字底部留 `safeAreaBottom + 24`。
- 验收：真机安全区下底部无空缺、无文字被顶到手势区。

### 5.2 大厅 `lobby`

- 入口：启动完成、各子屏返回；渲染 `RenderSystem.drawLobby()`（`RenderSystem.js:4792`）。
- 窗口模型：**UI 可见窗口仅 0–72% 屏高**（背景构图按此分层），下设底部导航；导航几何 `Game.lobbyNavY/navX/navItemW`。
- 背景：`bg/lobby_bg` 三层景深（夜空 L17 / 远山 L78 / 雾面 L19，mean L41），渲染侧只叠上下暗角（中 45–80% 完全通透）；段位城堡融合见 `ART-STYLE.md` 5.2。
- 功能入口：底部 5 项（商店 / 招募 / 布阵 / 科技 / 排行榜），左上玩家卡 → 账号面板，右上设置 → 设置面板，另有任务 / 成就 / 通行证 / 开战。
- 验收：320/375/430 宽导航不重叠；引导层 `_drawTutorialOverlay` 目标矩形与按钮命中同源。

### 5.3 对战准备 `deploy_select`

- 入口：大厅「布阵」；渲染 `drawDeploySelect()`（`:2841`）；布局 `RenderSystem.deployLayout(w,h)`（`:3542`）。
- 真值：`SECTION_GAP = h≥780?24 : h≥680?20:16`；上阵槽 `titleY=25 / slotLabelY=62 / slotY=72 / slotH=DEPLOY_UNIT_SLOT_H / count=6 / gap=5`；羁绊 4 卡 `autoSynergyCardLayout()`；建筑卡 `h=78 / count=3 / gap=8 / w=min(105,(w-32)/3)`；兵种图鉴 **4 列 / card 174:216 取景框、卡高 108 / gap 8 / perRow=4**；提示带 `y=h-64, h=48, x=104`，滚动区底 `h-72`。
- 兵种卡信息条：高 18px、圆角 7、左右内边距 10；已拥有单行 `Lv.X`（左）+ `X/Y`/`MAX`（右），未拥有单行 `品质`（左）+ `去招募`（右）；文字垂直居中。
- 覆盖层（同一 screenState 内）：招募面板 `_showRecruitPanel`、兵种详情 `_unitDetailId`、建筑详情 `_buildingDetailType`、羁绊详情 `_synergyDetailId`，分别对应 `_drawRecruitPanel/_drawUnitDetailPanel/_drawBuildingDetailPanel/_drawSynergyDetailPanel`。
- 滚动：`deployMaxScroll()` clamp；命中与绘制共用 `scrollAreaBottom`。

### 5.4 兵种招募 `gacha`

- 入口：大厅「招募」；渲染 `drawGacha()`（`:6627`）、结果演出 `_drawGachaResult()`（`:6915`）、法阵 `_drawSummonCircle()`（`:6826`）。
- 结构：图鉴收集卡 + 概率/保底卡（`UI-25` 三项为深底细长条，水印守卫豁免）+ 界面内直接显示的召唤法阵 + 单抽/十连按钮；矮屏法阵缩小不压说明文字。
- 已落地取舍：概率明细常驻（方案稿曾建议折叠，未采纳）；结果卡改云白厚底。

### 5.5 商店 `shop`

- 入口：大厅「商店」；渲染 `drawShop()`（`:5751`）；布局 `RenderSystem.shopLayout(w, tabCount, h)`（`:5694`）。
- 真值：`SIDE=16`，页签底部分带 `tabY=subpageTabY(h)`、`tabH=SUBPAGE_TAB_H`、`tabGap=4`、`tabW=max(38, (w-32-(n-1)*4)/n)`；商品 `itemW=w-32 / itemH=70 / gap=8`，列表起点 `SUBPAGE_CONTENT_TOP=88`；购买按钮 60×30。
- 滚动上界 `shopMaxScroll()`：最后一张卡底边贴可视区底停止；短分类含「每日福利日历」说明卡，计入上界。
- 页签顺序：免费 / 星尘兑换 / 训练物资 / 特惠（由 `ShopSystem.getShopItems()` 决定，不硬编码）；免费页默认第一页。

### 5.6 科技树 `tech_panel`

- 入口：大厅「科技」；渲染 `drawTechPanel()`（`:5306`）。
- 真值：节点 **2 列**（配置层所有节点 `col≤1`），节点高 86（旧 70）、内边距 10；分支标签 4 个，宽 77.8~80（随屏宽），起始 x≥8；裁剪顶 `topY=90` 为命中契约原值。
- 美术：节点三态（锁/可升/满级）用 `_nodeCard`；未解锁用弱面修对比度，分支色保留为边框/等级条强调。

### 5.7 通行证 `battle_pass`

- 入口：大厅「通行证」；渲染 `drawBattlePass()`（`:6361`）、奖励格 `_drawRewardCell()`（`:6439`）。
- 结构：赛季卡用 `_statStrip`（赛季名 / Lv 胶囊 / EXP 条）；奖励列表三列（Lv 标签 + 免费格 + 高级格），行高 50 / 行间 4；一键领取与任务 / 成就共用 `claimAllButtonLayout()` = `{x:w−116, y:h−48, w:100, h:32}`，绘制在滚动裁剪之后，保持原有常显行为。
- 状态：奖励格四态（可领顶条 / 已领弱字 / 未解锁 / 需高级）；高级锁用明黄小锁。

### 5.8 任务 `quest` 与成就 `achievement`

- 入口：大厅「任务」/「成就」；渲染 `drawQuest()`（`:6250`）/ `drawAchievement()`（`:6317`），共用 `_drawQuestItem()`（`:6198`）与 `_drawClaimAllButton()`（`:6179`）。
- 真值：列表起点 68（旧 60，修首行卡顶被裁剪），裁剪顶 `h-59`；任务行高 64（紧凑档 32）；一键领取同 5.7 的 `claimAllButtonLayout()`，绘制必须在 `_endScrollClip` 之后。
- 成就复用同一列表皮肤，顶部统计条按「已获得 x/13」口径（由 `QuestSystem` 数据决定）。

### 5.9 排行榜 `leaderboard`

- 入口：大厅「排行榜」；渲染 `drawLeaderboard()`（`:6473`）。
- 真值：4 榜单页签，与商店共用 `_tabs` 底部分带；行 `_rankRow` 云白卡 + 前三金银铜 + 自己行明黄竖条；底部「你的排名」胶囊避开返回按钮（`tests/test-ui-pagination.mjs` 守护）。
- 遗留：320 屏第 4 页签右缘裁切，因 `tabW=80` 命中公式被 `tests/test-ladder.mjs` 硬编码守护，需单独改命中与测试，不属于纯栅格调整。

### 5.10 结算 `gameOver`

- 入口：战斗结束（胜/负）；渲染 `drawGameOver()`（`:4343`）；布局 `RenderSystem.gameOverLayout(w,h)`（`:4329`）。
- 真值：`back {x:cx−100, y:cy+104, w:200, h:48}`；`share {x:cx−75, y:cy+60, w:150, h:34}`；结果卡 `w=min(w−40,360) / top=cy−100`。
- 背景：先铺不透明 `#050914` 再叠 `RESULT_BG` alpha 0.7（防战斗粒子透出成暗斑）；结算界面不再叠加装饰层，奖牌保留，其余 `result_star/promote/summary` 低透明度叠层及对应资源已于 2026-11-30 清理。
- 按钮几何是 `defeat-click` 测试守护契约，改栅格不得动。

### 5.11 战斗 HUD `playing`

- 见第 3 节 `B-SCALE`；渲染 `drawHUD()`（`:2679`）、地图 `drawMap()`（`:2028`）。HP 条 `drawUnitHPBar()`、进度条 `drawProgressBar()`。
- P10「HUD 整屏重制」仍未排期；目前战斗界面按 B-SCALE 分区显示，`UI-30` HUD 四件套还没有换成正式图片素材。

### 5.12 覆盖层（浮层，跨屏共用）

| 覆盖层 | 状态字段 | 绘制方法 | 说明 |
| --- | --- | --- | --- |
| 设置 | `_settingsOpen` | `_drawSettingsOverlay()` | 大厅右上齿轮触发；6 行（公告/邮箱并排于第 3 行） |
| 账号 | `_accountOpen` | `_drawAccountOverlay()` | 左上玩家卡触发；账号行两态 |
| 公告 | `_announceOpen` | `_drawAnnounceOverlay()` | 每日首登自动弹 + 设置入口；仅内置静态公告（平台公告消息属消息系统，暂不接入） |
| 邮箱 | `_mailOpen` | `_drawMailOverlay()` | 设置入口；系统邮件列表 + 附件一次性领取 |
| 适龄提示 / 合规 | `ComplianceSystem` | `_drawComplianceOverlay()`（`:7507`） | 首次确认 + 青少年模式 + 时长管控 |
| 匹配中 | `drawMatchOverlay` | `RenderSystem.drawMatchOverlay()`（`:7054`） | 异步匹配面板底 `BG-07` |
| Toast | `gameState.toast` | `drawToast()`（`:7582`） | `UI-09` 三态，短时浮现 |
| 新手引导 | `_buildTutorialState()` | `_drawTutorialOverlay()`（`:4485`） | 4 步：布阵 → 返回 → 开战 → 翻格 |
| 兵种/建筑/羁绊详情、招募 | 见 5.3 | 见 5.3 | 只在 `deploy_select` 内出现 |

覆盖层共用面板皮肤 `BG-08`/`UI-02`，但 P9「覆盖层统一收口」尚未排期；新增覆盖层须自行处理返回键消费（`Game.handleBack` 优先级见 `Game.js:591`）。

### 5.13 公告界面 `announce`（2026-12-02 布局优化）

从设置第 3 行左半进入，每日首次登录自动弹出；数据源为 `Game.ANNOUNCEMENTS` 内置静态内容。平台「公告消息」属于消息系统，不是本公告界面；游戏暂无消息系统，暂不接入平台公告消息。

**面板栅格**（逻辑屏 430×932，安全区 top44/bottom34）：

| 元素 | 几何 | 设计口径 |
| --- | --- | --- |
| 面板 | 宽 320、高按内容自适应（封顶 560） | 居中；与邮箱面板同宽 |
| 标题带 | 面板顶 +28，17px 亮色 | 图标 + "公告" + 右上关闭钮 |
| 内容区 | 左右内边距 16（8px 基线 ×2） | 与面板等宽的列表区 |
| 日期徽标 | 行高 16，11px 弱提示色 | 独立一行，不再与标题挤在一行 |
| 公告标题 | 行高 20，14px 亮色粗体 | 与日期形成两级视觉层级 |
| 正文要点 | 行高 18，12px 正文色 | 对比度 ≥ 4.5:1，每行 "· " 引导；按内容像素宽度折行，续行缩进一个全角空格，断点优先落在箭头/标点后 |
| 条目间距 | 12px + 发丝分隔线 | 多条公告边界清晰 |

**单一真相源**：几何在 `Layout.js` 的 `ANNOUNCE_UI` / `announcePanelLayout()` / `wrapAnnounceText()`，布局按折行后实际行数自适应面板高度，渲染与点击命中共用同一份折行结果。不再用字符数截断（中文/emoji 宽度差异会让文字画出面板）；`_clipTextByWidth()` 按真实 `measureText` 做最后兜底。正文过多时面板封顶并显示"另有 N 条公告"提示，保持点击契约不变（点面板外/关闭钮关闭）。

### 5.14 邮箱界面 `mail`（2026-12-02 布局优化）

从设置第 3 行右半进入；系统邮件列表，附件一次性领取。

**面板栅格**：

| 元素 | 几何 | 设计口径 |
| --- | --- | --- |
| 面板 | 320×420 居中 | 与公告面板同宽 |
| 标题带 | 面板顶 +28，17px 亮色 | 图标 + "邮箱" + 右上关闭钮 |
| 邮件卡片 | 每封高 66、间距 8，一屏 4 封 | 未读=明黄描边 + 左侧 4px 强调条 + 圆点 |
| 列表滚动 | 连续像素滚动（触摸拖动 / 滚轮） | 不再有翻页按钮；右侧 3px 金色滚动条指示位置；最后一张贴可视区底即停 |
| 卡片标题行 | 卡片顶 +19，13px 粗体 | 未读圆点 + 标题；日期缩为 MM-DD 右对齐 |
| 卡片摘要行 | 卡片顶 +42，12px 正文色 | 右边界避开领取按钮，防文字压按钮 |
| 领取按钮 | 62×28，卡片右下 | 金色主行动 / 已领取弱化态 |
| 底部双按钮 | 各 145×30，面板底并排，间距 10 | 左「⚡ 一键领取（N）」主行动金色，右「✕ 删除已读（N）」次要行动；无可操作项时弱化但保持占位，布局不跳 |

**空态**：图标 + "暂无邮件" + 副说明"活动奖励与系统通知会送达这里"，避免纯文字悬在空白面板中央。

**删除口径**：只删除「已读且（已领或无附件）」的邮件；已读但未领附件的邮件保留，避免一键清掉玩家奖励（删除后 toast 会提示保留数量）。批量领取复用 `MailSystem.claimAll()`、删除复用 `MailSystem.deleteRead()`，均不重复实现货币发放。

**单一真相源**：几何在 `Layout.js` 的 `MAIL_UI` / `mailPanelLayout` / `mailRowLayout` / `mailClaimLayout` / `mailClaimAllLayout` / `mailDeleteReadLayout` / `mailMaxScroll`，`Game._handleMailTap` 与 `RenderSystem._drawMailOverlay` 共用（RenderSystem 不 import Game，共享几何必须下沉到 Layout.js）。

---

## 6. 验收口径

- 三档截图：320×568 / 396×833 / 430×932（真机再叠 top44/bottom34 安全区），逐屏无溢出、无遮挡、文字不截断。
- 几何单一真相源：新增界面必须提供 `static *Layout()`，渲染与命中同时调用；禁止在 `Game.js` 与 `RenderSystem.js` 各写一套数字。
- 回归：`node --test "tests/test-*.mjs"`（当前基线 145/145）、`node tests/check-imports.mjs`；涉及栅格改动须补对应断言。
- 新增子界面必须同步登记到共用框架名单，否则背景会显示成临时深色面板。
- 背景明度 ≤ L130，云白卡 ≈ L227；正文对比度 ≥ 4.5:1，弱提示 ≥ 3:1。

## 7. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-30 | v2 重建：以当前源码为真值重写全量界面栅格，纳入方案 B 安全区、4 列兵种图鉴、信息条 18px、底部分页带、覆盖层状态清单；v1 稿移入 `docs/archive/ui/` |
| 2026-11-30 | 截图更新为当前界面表现；移除旧版技术说明，改为通俗描述 |
| 2026-11-30 | 左上角资源栏移除奖杯显示，仅保留金币 / 钻石 / 星尘；同步重出截图 |
| 2026-11-30 | 通行证一键领取改为与任务 / 成就共用的右下角布局，绘制在滚动裁剪之后 |
| 2026-12-02 | 新增公告/邮箱系统；设置第 3 行公告/邮箱并排半宽；公告/邮箱布局优化（三级字号层级、8px 网格、日期防截断、正文避按钮、空态引导）；新增 5.13/5.14 栅格小节与实拍截图；回归基线更新 145/145 |
| 2026-12-02 | 修复公告长文本横向越出面板：改为共享宽度估算折行（断点优先箭头/标点、续行全角空格缩进），面板高度按折行行数自适应，渲染与命中共源；更新 5.13 说明与实拍截图；回归 145/145 |
| 2026-12-02 | 邮箱去掉上页/下页按钮改连续滚动（触摸拖动 + 滚轮，右侧滚动条，末行贴底 clamp）；新增面板底部一键领取按钮（`MailSystem.claimAll()` 批量结算）；几何下沉 Layout.js；更新 5.14 说明与实拍截图；回归 145/145 |
| 2026-12-02 | 邮箱底部改为「一键领取 + 删除已读」等宽并排双按钮；`MailSystem.deleteRead()` 只删已读且无待领附件，保护未领奖励；更新 5.14 口径与实拍；回归 145/145 |
