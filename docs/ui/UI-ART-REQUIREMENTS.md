# 占地之王 · 按界面 UI 美术素材需求文档

> 版本：v1（2026-11-30）。配套栅格设计见 `UI-GRID-DESIGN.md`；风格语言与色板唯一真相源见 `docs/art/ART-STYLE.md`。
> **真值口径**：素材编号/路径/尺寸以 `assets/PLACEHOLDER-MANIFEST.csv` 为准（由 `tools/gen-art-manifest.mjs` 生成 `src/system/ArtManifest.js`）；界面归属以 `SCREEN_BG` / `ART_HOOKS` 映射与 `RenderSystem._art()` 调用为准。

---

## 0. 结论先行

1. 当前**所有登记条目都已有文件**（程序化占位全量替换完成），工程可运行；需求重点已从"补文件"转为"把高频界面的程序化占位升级为正式美术"。
2. 已接入 `ScreenShell` 的 8 个子界面，卡片/文字/按钮/页签/进度条均为 **Canvas 程序化绘制，不消耗九宫格贴图**；美术需求集中在背景、少量装饰贴图与图标，别按旧清单批量出九宫格。
3. 当前开关：`artEffectDecor=true`（装饰层已放行）、`artAlpha=0.5`（占位底图半透明）、`subpageBgAlpha=1`（子界面复用大厅底图满不透明）。结算装饰 `artResultDecor` 已废弃。
4. **任何图片生成/重绘/批量出图，先提交方案等确认再执行**；同系列资产共用构图/视角/比例，只递进装饰细节。

## 1. 状态定义与全局开关

| 状态 | 含义 | 交付动作 |
| --- | --- | --- |
| 正式 | 已替换为正式美术（如 `IC-01/currency_ticket.png`、兵营 V6 40 张） | 保持，勿重出 |
| 程序化占位 | 文件已就位、可运行，但为程序化生成/占位风格 | 按 P0/P1 排期正式化 |
| 纯程序化 | 由 `RenderSystem` 直接画，无贴图需求 | 不出图 |
| 已取消 | 设计稿曾列出但方案已废弃（`BG-10` 子界面背景、`artResultDecor` 装饰） | 不出图 |

| 开关 | 当前值 | 影响 |
| --- | --- | --- |
| `config/game.json: features.artAlpha` | 0.5 | 占位底图叠加强度；正式化后改 1 |
| `config/game.json: features.artEffectDecor` | true | HUD/特效/行动帧装饰层恢复叠加 |
| `ArtSystem.subpageBgAlpha` | 1 | 子界面直接复用 `bg/lobby_bg` |
| `isWatermarkArtKey()` | 拦 `effects/ ui/ tiles/ buildings/` + 6 个 bg key | 覆盖资产后仍须白名单放行（`SOLID_BOARD_KEYS` / `FORMAL_BUILDING_KEYS`），逐 key 放行 |

---

## 2. 按界面素材需求

> 表中尺寸为 `@3x` 出图尺寸（manifest 口径）；「优先级」P0=影响发布/每局必经，P1=高频体验，P2=长尾。未标注"正式"者均为程序化占位（文件已就位）。

### 2.0 全局通用（跨界面复用）

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-01 | `ui/btn_{normal,hover,pressed,disabled,selected}.9.png` | 264×120 | 按钮 5 态 | P1 |
| UI-02 | `ui/panel.9.png` | 900×1395 | 通用面板九宫格 | P1 |
| UI-03 | `ui/quality_q1~q6.9.png` | 156×255 | 品质框 6 色 | P1 |
| UI-04 | `ui/bar_{track,fill,highlight,cap}.9.png` | 840×36 | 进度条 4 件 | P2 |
| UI-05 | `ui/tab_{normal,selected,indicator}.9.png` | 210×90 | 页签 3 态 | P2 |
| UI-06 | `ui/card.9.png` / `card_empty.9.png` | 174×216 | 卡底 / 空槽 | P1 |
| UI-07 | `ui/badge.png` | 48×48 | 红点角标 | P2 |
| UI-08 | `ui/back_{normal,pressed}.png` | 240×105 | 返回按钮 | P2 |
| UI-09 | `ui/toast_{info,success,warn}.9.png` | 900×120 | Toast 三态 | P2 |
| UI-10 | `ui/fade_{top,bottom}.png` | 1500×2115 | 上下渐隐遮罩 | P2 |
| UI-11 / UI-12 | `ui/switch_{off,on}.png` / `ui/slider_{sfx,bgm}.9.png` | 156×84 / 840×72 | 开关 / 音量滑块（UI-12 代码暂无） | P2 |
| UI-26 / UI-28 / UI-29 | `ui/list_item.9.png` / `avatar_frame.png` / `loading_tip.9.png` | 900×132 / 192×192 / 900×132 | 列表项 / 头像框 / 加载提示 | P2 |
| BG-08 | `bg/panel_bg.9.png` | 1500×2115 | 通用深色面板底 | P1 |
| IC-01 | `icons/currency_{coin,gem,stardust,trophy,ticket}.png` | 132×132 | 货币 5 种（ticket 已正式化） | P0 |
| IC-05 | `icons/state_*.png` | 132×132 | 锁定/主动技/星尘/广告/关闭/已完成/可升级/删除 | P1 |
| IC-07 | `icons/quality_mark_q1~q6.png` | 72×72 | 品质角标 6 色 | P1 |
| IC-13 | `icons/tutorial_{arrow,hand}.png` | 108×108 | 新手引导 | P1 |
| FX-02 / FX-09 / FX-10 | `effects/quality_glow_q*.png` / `rank_shine.png` / `ambient.png` | 384×384 / 384×384 / 192×192 | 品质光晕 / 段位流光 / 环境粒子 | P1 |

### 2.1 加载页

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-06 | `bg/loading_logo.png` / `bg/loading_art.jpg` | 900×1080 | 品牌 Logo / 竖屏插画 | P1 |
| AP-02 | `assets/splash.png` / `assets/share_card.png` | 1500×2115 | 启动图 / 战绩分享图 | P1 |
| UI-29 | `ui/loading_tip.9.png` | 900×132 | 加载提示底板 | P2 |

> 加载页用物理高铺满，底部留 `safeAreaBottom+24`；字体与主包依赖不得放入 `art` 分包。

### 2.2 大厅 `lobby`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-01 | `bg/lobby_bg.jpg` / `bg/lobby_fg.png` | 1500×2115 | 三层景深舞台底 / 前景光斑 | **P0** |
| IC-02 | `icons/nav_{shop,gacha,deploy,tech,rank}.png` | 132×132 | 底部导航 5 图标 | **P0** |
| IC-03 | `icons/lobby_{share,quest,achieve,pass,battle}.png` | 144×144 | 大厅功能入口 5 图标 | **P0** |
| IC-14 | `icons/medal_{gold,silver,bronze}.png` | 168×168 | 前三 / 结算奖牌 | P1 |
| — | `icons/rank_*` 段位城堡 | 依代码 | 段位展示（融合规范见 ART-STYLE 5.2，冷调<10%） | P1 |
| UI-19 | `ui/tutorial_card.9.png` / `tutorial_dots.png` | 900×360 | 引导卡 / 步骤点 | P1 |
| FX-09 | `effects/rank_shine.png` | 384×384 | 段位徽章流光 | P2 |

> 大厅背景明度峰值 ≤130、中央 70%×30–70% 为低细节保护区；渲染侧只用上下暗角，禁整体压暗遮罩。

### 2.3 对战准备 `deploy_select`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-20 | `ui/slot_empty.9.png` / `slot_drag.png` | 156×255 | 布阵空槽 / 拖拽高亮 | P1 |
| UI-21 / UI-22 | `ui/unit_detail.9.png` / `building_detail.9.png` | 900×1395 / 900×1200 | 兵种 / 建筑详情底板 | P1 |
| IC-09 | `icons/synergy_{melee,ranged,magic,defense}.png` | 132×132 | 4 类羁绊图标 | P1 |
| IC-10 | `icons/building_up_{barracks,tower,mine}.png` | 132×132 | 建筑强化图标 | P1 |
| UN-* | `units/unit_*.png`（40 张兵种 + 40 张裁切小图） | 立绘 174:216 取景 | 图鉴 4 列大卡 + 上阵槽主视觉 | **P0** |
| BU-* | `buildings/barracks_unit_*.png`（40 张） | 312×312 | 兵种专属兵营（V6 已正式化） | 保持 |
| FX-02 | `effects/quality_glow_q*.png` | 384×384 | 品质光晕 | P2 |

> 图鉴为 4 列大卡，跨 375/430 屏宽取景一致；信息条已压缩为 18px，勿在卡面底部叠装饰遮挡 `Lv.X / X/Y`。

### 2.4 兵种招募 `gacha`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-02 | `bg/gacha_bg.jpg` / `bg/gacha_circle.png` | 1500×2115 | 渐变底 / 光柱符文阵 | **P0** |
| UI-24 | `ui/gacha_ten.9.png` / `gacha_ten_summary.9.png` | 900×120 | 十连指示 / 汇总底板 | P1 |
| UI-25 | `ui/gacha_{rate,pity,collection}.9.png` | 840×36 | 概率条 / 保底 / 图鉴底板（深底细长条，水印守卫豁免） | P1 |
| FX-01 | `effects/gacha_epic_{q4,q5,q6}.png` | 384×384 | 紫/橙/红稀有度光柱 | **P0** |
| FX-02 | `effects/quality_glow_q*.png` | 384×384 | 品质光晕 | P1 |
| — | 召唤法阵 | 代码绘制 `_drawSummonCircle()` | 当前无贴图需求；正式化需先出方案 | P2 |

### 2.5 商店 `shop`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-13 | `ui/shop_card_{normal,free}.9.png` | 1020×210 | 普通 / 免费商品卡 | P1 |
| IC-15 | `icons/shop_cat_{coin,gem,unit,item,ad}.png` | 192×192 | 5 类商品品类图标 | P1 |
| IC-01 | `icons/currency_*.png` | 132×132 | 价格货币 | P0 |
| — | 底图 | 复用 `bg/lobby_bg` | `BG-10` 子界面背景已取消 | — |

> 商品卡/页签/购买按钮均已程序化绘制，九宫格贴图仅作正式化备选；页签顺序由 `ShopSystem` 数据决定，不写死在美术稿。

### 2.6 科技树 `tech_panel`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-15 | `ui/tech_node_{locked,upgradeable,max}.9.png` / `tech_line.png` | 450×192 | 节点三态 + 连线 | P1 |
| IC-08 | `icons/tech_branch_{military,economy,tech,buff}.png` | 144×144 | 4 分支图标 | P1 |

> 节点已改 2 列、高 86、内边距 10；未激活节点用弱面保证对比度，分支色只做边框/等级条强调。

### 2.7 通行证 `battle_pass`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-09 | `bg/bp_banner.jpg` | 1500×480 | 赛季主视觉横幅 | P1 |
| UI-16 | `ui/bp_cell_{locked,claimable,claimed,premium}.9.png` | 216×216 | 奖励格四态 | P1 |
| IC-06 | `icons/quest_{locked,pay}.png` | 132×132 | 需高级 / 付费标识 | P2 |

### 2.8 任务 / 成就 `quest` / `achievement`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-14 | `ui/quest_item_{progress,claimable,claimed}.9.png` | 1020×165 | 任务条目三态 | P1 |
| IC-06 | `icons/quest_{daily,weekly,season,claimall,reward_coin,reward_item}.png` | 132×132 | 分类 / 一键领取 / 奖励图标 | P1 |
| IC-14 / IC-16 | `icons/medal_*.png` / `icons/achieve_*.png`（8 张） | 168×168 | 奖牌 / 成就徽章 | P2 |

### 2.9 排行榜 `leaderboard`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| UI-17 | `ui/rank_row_{normal,self}.9.png` / `rank_empty.png` | 1020×144 | 榜单行两态 / 空榜 | P1 |
| IC-14 | `icons/medal_{gold,silver,bronze}.png` | 168×168 | 前三名装饰 | P1 |
| UI-28 | `ui/avatar_frame.png` | 192×192 | 玩家头像框 | P2 |

### 2.10 结算 `gameOver`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-04 / BG-05 | `bg/result_win.jpg` / `bg/result_lose.jpg` | 1500×2115 | 胜 / 负主视觉 | **P0** |
| UI-23 | `ui/result_{star,promote,summary}.9.png` | 900×216 | 星级 / 晋升 / 摘要底板 | P1 |
| FX-03 / FX-04 | `effects/firework.png` / `defeat_{flash,debris}.png` | 384×384 | 胜利烟花 / 失败反馈 | P1 |

> 结算装饰层已移除（`artResultDecor` 废弃）：`result_star/promote/summary` 与 `rank_shine/defeat_*` 曾以 0.12~0.14 alpha 叠成灰框脏斑；奖牌 `medalGold` 保留。背景先铺不透明 `#050914` 再叠 alpha 0.7，防战斗粒子透出。

### 2.11 战斗 HUD `playing`

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-03 | `bg/battle_bg.jpg` + 5 张 `battle_tone_*.jpg` | 1500×2115 / 750×1058 | 战斗底图 + 5 布局色调 | **P0** |
| UI-30 | `ui/hud_{top,hp,synergy,bottom}.9.png` | 1500×150 | HUD 四件套（仅 `artEffectDecor=true` 时叠） | P1 |
| TL-* | `tiles/hex_{bright,dark,flippable,empty}.png` / `mountain` / `river` / `territory_*` | 312×312 | 地块 12 项（明度区分状态，不换色相） | P1 |
| FX-05 / FX-06 / FX-07 | `effects/combat_*.png` / `territory_wave.png` / `build_beam.png` | 192×192 / 384×384 / 192×768 | 命中/暴击/受击/击退、领地波纹、升级光柱 | P1 |
| UN-* / BU-* | 单位立绘 / 建筑图 | — | 战斗单位与建筑主视觉 | P0 |

> B-SCALE 只重排 HUD，不动棋盘几何（`HEX_FLATTEN=0.707`、命中往返、相机 fitScale、石砖素材）。P10「HUD 整屏重制」未排期。

### 2.12 覆盖层

| 编号 | 文件 | 尺寸 | 用途 | 优先级 |
| --- | --- | --- | --- | --- |
| BG-08 / UI-02 | `bg/panel_bg.9.png` / `ui/panel.9.png` | 1500×2115 / 900×1395 | 面板底（设置/账号/公告/羁绊共用） | P1 |
| UI-11 / UI-12 | `switch_{off,on}.png` / `slider_{sfx,bgm}.9.png` | 156×84 / 840×72 | 设置开关 / 音量滑块 | P2 |
| UI-18 | `ui/account_row_{normal,current}.9.png` | 900×132 | 账号行两态 | P2 |
| IC-11 / IC-12 | `icons/setting_*.png`（3） / `icons/account_*.png`（4） | 132×132 | 设置 / 账号操作图标 | P2 |
| IC-05 | `icons/state_close.png` | 132×132 | 关闭按钮 | P1 |
| BG-07 | `bg/match_panel.png` | 1500×2115 | 异步匹配面板底 | P2 |

> P9「覆盖层统一收口」未排期；新增覆盖层须同步处理返回键消费与 `SHELL_SCREENS` 登记。

---

## 3. 缺口与排期建议

| 优先级 | 缺口 | 影响界面 | 动作 |
| --- | --- | --- | --- |
| **P0** | `BG-01` 大厅舞台底、`IC-02/IC-03` 导航与功能图标、`BG-02` 招募底+法阵、`FX-01` 稀有度光柱、`BG-04/05` 胜负主视觉、`BG-03` 战斗底+色调、`UN-*` 兵种立绘正式化 | 大厅 / 招募 / 结算 / 战斗 / 布阵 | 出方案 → 用户确认 → 同系列成批出图 → 同名覆盖 → 白名单放行 |
| **P1** | `UI-13/14/15/16/17` 九宫格、`IC-06/08/09/14/15`、`UI-30` HUD 四件套、`TL-*` 地块 | 商店/任务/科技/通行证/排行/战斗 | 按批次共用构图与光影锚点 |
| **P2** | `UI-12` 滑块（代码暂无此 UI）、`BG-07` 匹配面板、`FX-10` 环境粒子、Toast 三态 | 覆盖层 / 长尾 | 功能落地后再排 |

**明确不需要出图**：`BG-10` 子界面背景（已取消）、`artResultDecor` 结算装饰（已废弃）、已接入 ScreenShell 的 8 屏的卡片/文字/按钮/页签/进度条（Canvas 程序化绘制）。

---

## 4. 出图与交付约束

1. **先方案后出图**：任何图片生成/重绘/批量出图必须先给方案等用户确认；图生图强调"其余完全不变，只改指定部位"。
2. **尺寸与命名**：严格按 manifest 声明尺寸落盘（`assets/bg/` 全为 1500×2115），否则 `drawImage` 源矩形越界露底；同尺寸正式素材同名覆盖即可生效。
3. **九宫格**：保留 `.9.png` 后缀，边距可拉伸，圆角厚实；深底高对比。
4. **明度关系**：背景 ≤ L130、云白卡 ≈ L227、浅色背景峰值 ≤176（避免撞白）；暖色点缀（明黄+橙）<20%，禁粉/品红少女色作主色。
5. **物理关系**：透明主体贴深底须有落地投影 + 边缘被雾吞没 + 暗部染环境色，判断融合必须放大 3 倍看；暗夜景写 `NOT pure black, must read clearly as indigo blue`。
6. **抠底脚本**：按背景色选——亮玫红/蓝紫用 `remove-bg-artgen.py`，暗玫红(142,54,73)用 `remove-bg-artgen-magenta.py`，深紫(65,32,75)用 `--purple`；ImageGen 多图并行返回同一 localPath，必须 MD5 去重。
7. **流程**：新增/删除/改尺寸素材先改 `PLACEHOLDER-MANIFEST.csv` → 跑 `tools/gen-art-manifest.mjs` → 核对 `ArtManifest.js` → 逐 key 白名单放行 → 截图验收。
8. **包体**：主包只放首屏依赖（字体、加载页背景、入口）；`assets/` 是 `art` 分包，root 下需有空 `game.js` 入口。

## 5. 验收清单

- [ ] 文件尺寸与 manifest 一致，`assets/bg/` 全为 1500×2115
- [ ] 出图符合 `ART-STYLE.md` 风格语言（Q 版厚涂 / 圆润无硬描边 / 糖果高光）与晴空乐园主调
- [ ] 背景明度 ≤ L130，云白卡 ≈ L227，正文对比度 ≥ 4.5:1
- [ ] 暖色点缀 <20%，功能色仅用于品质/段位/货币，不随主调改变
- [ ] 同名覆盖后，水印守卫与白名单逐 key 放行，截屏无水印、无灰框
- [ ] 三档屏宽（320/396/430）无溢出，命中与绘制同源测试全绿
- [ ] `node --test "tests/test-*.mjs"` 全绿（当前基线 135/135）

## 6. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-30 | v1 建立：按界面归集 manifest 的 UI/BG/IC/FX/TL/UN/BU 素材，纳入当前开关状态、程序化绘制边界与出图约束 |
