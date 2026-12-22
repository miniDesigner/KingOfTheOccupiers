# Ardot 元素对照表 · Loading 加载页（`screen:loading`）

> 日期：2026-12-21（初建）／2026-12-22（Ardot 更新同步）　｜　Ardot 文件：`758255462702954` → Page「加载界面」　｜　画板节点 `99:2`
> 对照对象：`src/game/Game.js` `renderLoadingScreen()` + `HealthAdvice.js` + `IcpFiling.js`
> 2026-12-22 变更：ICP 两行下移到健康忠告面板下方并新增深蓝描边；两区各自编组为 `Frame 1`/`Frame 2`。详见 §7。

## 1. 定位与同步口径

- **Loading 页是纯代码直绘**，启动前绘制、不读配置、不经过 `renderScreen` 的安全区包裹，与走 spec 渲染的业务界面不同。**不进 spec**（`ArdotSpecData` 无 loading 条目）。
- 本次在 Ardot **反向重建**设计稿（规范 §3A 路线）：按代码真实布局函数计算基准机坐标，逐节点写回，像素对照验证一致性。
- **同步方式（用户 2026-12-21 确认：只补设计稿不改代码）**：
  - 设计稿是代码表现的**视觉镜像**，坐标系为逻辑 430×932 × DPR3 = 设计像素 1290×2796。
  - 代码侧坐标/文案仍是单一真相源（`renderLoadingScreen` / `HealthAdvice.js` / `IcpFiling.js`）。
  - 后续若在 Ardot 微调 Loading，需按本表把设计像素 ÷3 换算回逻辑值，再同步到代码对应模块；反之代码变更也应更新本表与设计稿，避免双真相源漂移。

## 2. 地基参数

| 参数 | 值 | 说明 |
|---|---|---|
| 逻辑基准 | 430×932 | 代码绘制坐标系 |
| DPR | 3 | 设计像素 = 逻辑 × 3 |
| 画板 | 1290×2796 | `screen:loading` 顶层 Frame |
| SAFE_BASE | 177 | 安全区带（59pt × 3），`group:safeArea` 置顶 |
| 底部留白 | bottomInset = safeAreaBottom(34) + 24 = 58 逻辑 | 健康忠告/ICP 底边距 |

## 3. 元素对照（设计像素 = 逻辑 × 3）

| 节点名 | Ardot ID | 设计像素 x/y/w/h | 逻辑 x/y/w/h | 代码来源 | 视觉规格 |
|---|---|---|---|---|---|
| `screen:loading` | 99:2 | 0/0/1290/2796 | — | 画板根 | 兜底天蓝 `#5BB8E8`，clipsContent |
| `img:loadingArt` | 99:3 | 0/0/1290/2796 | 0/0/430/932 | `ArtSystem.draw(LOADING_BG, fit:cover)` | `assets/bg/loading_art.jpg`（已内嵌游戏名/副标题），scaleMode FILL |
| `img:ageRating` | 99:4 | 42/219/135/168 | 14/73/45/56 | `AGE_RATING_ART_KEY`，y=safeAreaTop(59)+14 | `assets/ui/age_rating_8plus.png`，CADPA 8+，禁止改色裁切 |
| `div:bottomScrim` | 99:9 | 0/1454/1290/1342 | 0/485/430/447 | `createLinearGradient(0, h*0.52, 0, h)` | 线性渐变 rgba(14,26,46,0)→(0.55) 上→下 |
| `div:progressCard` | 99:10 | 255/1845/780/252 | 85/615/260/84 | `cy=h*0.66`，cardW=min(260,w*0.72) | 云白 `rgba(234,248,255,0.92)`，圆角 48（16×3），投影 |
| `div:progressBarTrack` | 99:11 | 315/1929/660/36 | 105/643/220/12 | `barX=cx+20`、`barY=cy+28` | 底槽 `rgba(43,74,111,0.18)`，圆角 18 |
| `div:progressBarFill` | 99:12 | 315/1929/660/36 | 105/643/220/12 | 进度条 `p` 填充（设计稿取 100% 满态） | 渐变 `#FFD23F`→`#FF8C42` 左→右 |
| `txt:progress` | 99:13 | 305/1999/680/52 | 中心 215/675；fs13 | `加载中... ${pct}%` | 字号 39（13×3），`#2B4A6F`，居中 |
| `Frame 2`（ICP 编组） | 119:2 | 305/2624/680/80 | — | 新增编组（2026-12-22） | ICP 两行容器，健康忠告面板下方 |
| `txt:icpFiling` | 99:14 | 0/0/680/40（框内）→ 全局 305/2624 | 中心 215/881.7；fs10 | `IcpFiling.js` 备案号行 | `粤ICP备2026211472号-1X`，字号 30 bold，云白 82%，**描边 #192B42 2px OUTSIDE** |
| `txt:icpEntity` | 99:15 | 0/40/680/40（框内）→ 全局 305/2664 | 中心 215/894.7；fs10 | `IcpFiling.js` 主办单位行 | `摩若游戏（广州）有限公司`，字号 30 bold，云白 82%，**描边 #192B42 2px OUTSIDE** |
| `Frame 1`（健康忠告编组） | 119:1 | 291/2298/708/324 | — | 新增编组（2026-12-22） | 健康忠告容器，绝对坐标未变 |
| `div:healthPanel` | 99:16 | 0/0/708/324（框内）→ 全局 291/2298 | 97/766/236/108 | `healthAdviceLayout()` panel | `rgba(14,26,46,0.46)`，圆角 36（12×3） |
| `txt:healthTitle` | 99:17 | 14/34/680/52（框内）→ 全局 305/2332 | 中心 215/786；fs13 | `HEALTH_ADVICE_TITLE` | `健康游戏忠告`，字号 39，云白 96% |
| `txt:healthLine1~4` | 99:18~21 | 14/(86+51i)/680/48（框内）→ 全局 305/(2384+51i) | 中心 215/(802.5+17i)；fs12 | `HEALTH_ADVICE_LINES` | 标准四句，字号 36，云白 90% |

## 4. 安全区编组

- `group:safeArea`(99:5)：1290×177 @ (0,0)，置顶（Page 根级最高图层，不被 screen 覆盖），含 `guide:safeAreaBand`(99:6) / `guide:safeAreaEdge`(99:7) / `guide:safeAreaLabel`(99:8)。
- `guide:*` 仅设计标注、**不进 spec**；与其余 10 个业务 Page 的安全区编组同构。

## 5. 验证

- 图片上传链（R-IMG）：`img:loadingArt` hash `7006b3d3…`、`img:ageRating` hash `257e79bc…`，均走 register_assets→PUT→upload_images，非占位。
- CaptureLayout：`problemsOnly` 仅报背景/蒙层/卡片/文字的正常层叠 overlap，无裁切/越界/退化。
- 像素对照（初建时）：代码侧 `renderLoadingScreen(1)` 截图（1290×2796）与 Ardot `screen:loading` 截图逐项比对，主视觉、适龄、进度卡、进度条、百分比、ICP、健康忠告位置一致。
- 2026-12-22 同步验证：`node --test tests/test-icp-filing.mjs` **63/63 通过**，含首行中心≈881.65 逻辑（对齐 Ardot 2624÷3）、描边 `#192B42`/`2÷3`px、极端矮屏（320×300@58）安全区钳制断言。

## 6. 后续变更指引

- 备案号/主办单位变更：改 `IcpFiling.js` 顶部常量 → 同步本表 `txt:icpFiling`/`txt:icpEntity` 与设计稿节点。
- 健康忠告文案变更：改 `HealthAdvice.js` → 同步本表与设计稿 `txt:healthTitle`/`txt:healthLine1~4`。
- 布局调整：改 `renderLoadingScreen` 坐标 → 设计像素 ÷3 换算后更新本表与设计稿对应节点。
- 若改为 spec 驱动渲染（当前未采用）：需重签本表坐标契约与 spec 字段映射。

## 7. 2026-12-22 Ardot 更新同步记录（ICP 下移 + 描边）

用户微调 Ardot 加载页，对照节点树识别两处变更并按 §1 口径同步代码：

| # | Ardot 变更 | 代码同步 |
|---|---|---|
| 1 | `txt:icpFiling`(99:14)/`txt:icpEntity`(99:15) 新增描边：`strokeWeight=2` 设计px、`OUTSIDE`、`rgb(25,43,66)=#192B42`；字体 `SourceHanSansSC Bold` | `IcpFiling.js` `drawIcpFiling()` 加 `strokeText`（lineWidth `2/3`、lineJoin round、bold 字体），先 stroke 后 fill |
| 2 | ICP 从「进度卡下方/忠告上方」下移到「健康忠告面板下方」，编组进 `Frame 2`(119:2)，全局 y=2624/2664 设计px | `icpFilingLayout()` 锚点改为 `healthAdviceLayout().panel.y + panel.h`；首行中心≈881.7 逻辑（对齐 2624÷3 框顶 + 半行高）；行距 13.3（设计 40÷3）；新增末行 `h-6` 安全区钳制 + 不侵入面板 |
| 3 | 健康忠告编组进 `Frame 1`(119:1)，绝对坐标未变 | 代码零改动（仅更新本表相对坐标标注） |

- 用户确认方案：**同步描边 + 下移，安全区内钳制**（窄屏自动收紧，不压 home indicator）。
- 备案号/主办单位文案、`group:safeArea` 编组均未变。
