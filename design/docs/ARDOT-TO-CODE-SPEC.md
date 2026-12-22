# 占地之王 · Ardot → 代码 制作规范（Design-to-Code Contract）

> **地基声明（2026-12-16，优先于本文其余内容）**：本文是**项目实例规范**，母规范为 `ARDOT-DESIGN-TO-CODE-WORKFLOW.md`。地基已锁定：**Ardot 画板 1290×2796 = 整屏（含顶部 177px 安全区带）**；实现采用内容区坐标系，安全区参数 `ARDOT_BASE`（177px→59pt→内容区基准 873）已进入适配：`adaptK=min(W/430, H_inner/873)`，与 `LOBBY_BASE.h=873` 同源。**旧口径 R1.5 的 `k=min(W/430,H/932)` 已作废**（分母 932 与内容区分子错配，导致留白，见 E18）。**坐标域分流（R1.7 / E28 最终定案）**：spec 显式写入 `coordSpace/safeArea`，且**安全区判断以组件顶层为准、组件内子元素只在父框范围内适配、不二次判**。`nodeRect()` 按顶层分三类：① `y<177` 的顶部装饰（`full`：如 `slot.sectionTitle`）→ 用 Ardot 坐标，减 `safeAreaTop×scale` 抵消 `translate`，物理恒为 `rawY/3`；② `vertical=MAX` 底部固定（`bind:bottomNav` / `bg:nav` / `div:0-3`）→ 同样动态减后 `MAX` 贴内容区底（物理贴屏底）；③ `y≥177` 且非底部固定的普通内容 → **固定减设计常量 177**，由 `translate(0, top)` 推到真实刘海下沿，物理 `y=(rawY−177)/3+真机刘海`。**顶端固定资源栏 `bind:topBar` 必须归入第③类**：它在 Ardot 已避让刘海（`y=177` / `safeArea=content` / `vertical=MIN`），走固定减 177 分支后物理贴真实刘海下沿（E29）；若误用旧稿 `y=0/full` 会被动态减抵消 `translate`、钉回刘海区。基准 59pt 机与稿 1:1；浏览器（刘海 0）内容上移 59pt 填满无刘海区；非 59pt 刘海机紧贴真实刘海——修复 E27「所有顶层一律动态减、物理恒定与真机刘海解耦」导致的顶部错位。结构子节点 `local` 即使局部 y>177 也只随父框移动、不二次判（E21）。整屏背景 `bind:background`（y=0）走物理全屏矩形、唯一豁免。**图鉴可视框体（E31）**：clip 矩形的尺寸/位置/适配以 Ardot `units` FRAME 为唯一事实源——快照以 `frame:codexUnits` 注入、导出到 `spec.meta.codexFrame`（Ardot 29:1：x73 y1325 w1144 h1471，CENTER 水平约束、content 安全域），经 `nodeRect()` 做 E28 安全区+k 缩放+CENTER 锚定后得到框体（左右留白、上沿贴首行、下沿到内容区底）；禁止用「整屏宽 + 标题栏/底栏推算」的旧口径。**底栏顶定位定义（R1.8/E32）**：内容区底部对齐底栏底板 `bg:nav` 的顶边（非底栏父框顶 `navTop`，非内容画布底）——`bgNavTop = navTop + 24×k`（基准 797pt），图鉴 clip 底/滚动上限取 `min(frameRect.y+frameRect.h, bgNavTop)`；`bgNavTop` 由 `bg:nav` 局部节点经 `nodeRect` 以底栏父框为 frame 求得，不写死。E27 的「完整行边界」仅作为无 `codexFrame` 旧 spec 的回退。命中布局 `getDeployLayout` / `getDeployLayout(spec,k,w,h,safeAreaTop)` 与渲染共用同一 `nodeRect()` 并传同一真实刘海。**弹窗容器范式（R5.4 / E22 / E26）**：接入 Ardot 后按界面生成页面（一个 `screen:*` = 一个页面）；界面内出现的弹窗，以 `overlay:*` 容器布置在**与对应 `screen:*` 平级的画板层**（页面根级），多个 overlay 横向排列、**彼此及与 screen 均不重叠、全部可见**，不得叠在 screen 内部被 `clipsContent` 裁掉，也不得嵌套为 screen 子节点（E26）；各弹窗容器内需补充实际界面内容（面板/信息区/按钮），不得留空占位（E27）。**无真实代码入口的弹窗（如招募面板，招募统一走独立 `gacha` 页）不得建 overlay（E28）**。本文 §4.2 字段数据源标注有误（连接器实测无 constraints/gradient，97/120 等数字实来自快照），修订见母规范 §4.2。
>
> 版本：v1.22（2026-12-19）。v1.22 修复 **图鉴满宽 statics 左右贴物理屏边（E45）**：`img:codexBg` / `img:codexTitleBar` 在 Ardot 是满宽（x=0、w=1290）+ 水平 STRETCH，spec 快照与事实源一致（数据层无误），但二者是 statics、走 `drawNode → nodeRect`，STRETCH 只拉到内容画布宽 cw——E44 的贴边修复只在 `renderStructure` 内、未覆盖 statics 路径，矮宽屏机（cw<sw）两侧露黑边。`drawNode` 对「水平 STRETCH 且 x=0 且 w=画布宽」的满宽 statics 按物理屏宽重算 `x=0,w=rs.screenWidth`，判据精准命中两节点、不误伤 `img:buildingBanner`（内缩 banner）。`test-spec-safearea-layers` 新增 E45 测试块（四机型贴边 + banner 不误伤），全绿。详见元素对照表 §28。v1.21 修复 **底栏背景左右固定（E44）**：Ardot 里 `bind:bottomNav`/`bg:nav` 均为 STRETCH/MAX，但代码快照父框仍是 SCALE、且 `nodeRect` 的 STRETCH 只拉到内容画布宽 cw——矮宽屏机（cw<sw）背景左右留黑边。改 4 份 spec + 快照的 `bind:bottomNav.horizontal` SCALE→STRETCH 对齐事实源；`renderStructure` 对底栏 `bg:nav` 强制 `x=0,w=物理屏宽` 贴边（与 E42 垂直贴底同理，基准机零回归）。另逐项核对布阵内容左右/上下固定均正确。`test-spec-safearea-layers` 新增 430×700 机型 + E44 断言，全绿。详见元素对照表 §27。v1.20 修复 **部署槽位等级文字/品质未同步（E43）**：等级文字由运行时 `slot.level` 生成（不再用静态占位 `p.Level` / 不存在的 `slot.levelText`），描边交回 spec（Ardot `txt:level` 无描边）；品质改 `slot.quality || variantQ || 1`（运行时优先，静态变体仅兜底）。两条路径（主路径 ArdotSpecRenderer + fallback）均已同步；`test-deploy-art-assets` 新增测试6 六条断言，全套 110/110。详见元素对照表 §26。v1.19 修复 **底栏贴底（E42）**：顶层 `vertical=MAX` 不再靠 `designY−designH` 算术巧合贴底，改为直接贴内容画布底 `y=f.y+f.h−h`，消除高屏/异形刘海机上背景条悬空留缝与按钮错位；基准机零回归。同步 **图鉴两处取数源**：`img:codexBg` h1700→1533/SCALE→STRETCH、`frame:codexUnits` MIN→STRETCH（Ardot 实时值，用户已修正容器）。详见元素对照表 §25。v1.18 同步 **布阵图鉴卡状态化（对应母规范 §3.15）**：未拥有不显示右上角标/底部等级进度、底部居中"未拥有"纯文字，上阵角标由 Deployed 属性控制；代码主路径 ArdotSpecRenderer 与 fallback RenderSystem 均已同步，详见元素对照表 §24。v1.17 新增 **R9.8 新增图片元素强制门禁（R-IMG，对应母规范 §3.6/§3.6.1）**：任何新增图片元素（含组件集变体图片子层、批量重建节点）必须在创建当次操作内立即走完 `register_assets → PUT → upload_images` 并核验 hash，禁止"先建空壳后补传"；记录 `C_img_icons_rank` 8 段位变体按此逐个绑定 rank_01~08。R9.5/R9.6 降为补救措施，R9.8 为前置常态。另补 **R5.6 窗体尺寸基准**：`C_Modal*` 母版尺寸 = 组件内可见内容包围盒（非全屏），内部节点平移对齐原点、实例定位原包围盒位置，视觉不变；结算类因全屏背景尺寸不变。v1.16 新增 **弹窗窗体组件化条款（R5.6，对应母规范 §3.14）**：每个 `overlay:*` 的窗体部分（面板外壳 + 全部内容）抽成一对一专用组件 `C_Modal<语义>`，overlay 内仅留 `scrim:modal`（`C_ScrimModal`）与 `panel:<语义>` 两个实例；母版用 `I(type:"component")` 直接建、放所属界面 Page 的 screen 下方 x=0 左对齐，避免 `C()`+`U(reusable:true)` 换 ID 陷阱。全文件 15 个弹窗已组件化，详见元素对照表 §22。本轮为设计稿结构规整，不反代码。v1.15 **组件前缀统一为 `C_`**：所有组件母版/组件集用下划线 `C_<Component>`（如 `C_TopBar`、`C_SlotCard`），弃用斜杠 `C/<Component>`；画布 16 个 `C/` 组件与三份规范文档引用已全量改名，R2.3/R2.6/R2.7/R6.6 等条款引用同步。组件母版身份由 `reusable:true` 决定，与前缀字符无关；若代码侧解析曾依赖 `C/` 字符串前缀需另行确认（本轮只改设计稿与文档，不反代码）。v1.14 固化 **弹窗容器创建门禁（R5.4）**：弹窗界面创建时容器不设置任何填充颜色（`overlay:*` 自身 `fills:[]` 透明），遮罩/面板底色只在内部层；2026-12-18 已移除全部弹窗容器填充色。适用：微信小程序 430×932 逻辑分辨率、DPR=3、Ardot 设计稿 1290×2796。v1.13 按 E34 强化 **Ardot Page（页签）层级**规范：一界面一独立 Page、页签内只放该界面 `screen:*`、弹窗归其触发界面所在 Page 且与 screen 平级（R5.4）；记录当前连接器不支持建页导致多界面堆在 0:1 的待归位事项。v1.1 新增 §4.2「Ardot 连接器元素数据字典」；v1.2 曾按 E24 改为「spec 层不减安全区」，v1.3 按 E25 纠正为「仅顶层 content 动态减」（full 不减致顶部错位）；v1.4 按 E27 定案「除整屏背景外所有顶层节点统一动态减、图鉴 clip 对齐完整行边界」并修订 R5.4 弹窗容器与 screen 平级、不重叠、可见、补充实际内容；v1.5 按 E28 定案「以组件顶层为准三类分流：y<177 装饰与底部固定动态减、y>=177 普通内容固定减 177 贴真实刘海」，并移除招募幽灵弹窗（Ardot 与代码两侧）；v1.6 按 E29 修正「顶端固定资源栏 `bind:topBar` 在 Ardot 已避让刘海（y=177/content/vertical=MIN），必须归入 y>=177 内容分支；旧稿 y=0/full 会抵消 translate 把资源栏钉回刘海区」；v1.7 按 E30 修正「整块内容节点的取数源快照仍是旧稿坐标（比 Ardot 实时稿少 177）：slot.sectionTitle 150→327、deployment 250→427、synergy 553→730、buildings 749→926、codex 1009/1086→1186/1263、units 1148→1325，统一 +177；background/bottomNav 不动。教训：E29 只修 topBar 漏了整块内容，设计源整体下移时须同步整份快照，不能只改单个元素」；v1.8 按 E31 修正「图鉴可视框体的尺寸/位置/适配改用 Ardot `units` FRAME 事实源（`meta.codexFrame`），替换旧的整屏宽+标题栏/底栏推算口径」；v1.9 按 R3.6 新增**反代码前人工对照门禁**——制作/变更 Ardot 页面后，先产出《代码元素 ↔ Ardot 元素对照表》供人工比对，确认后才允许 Ardot→代码反代码；v1.10 曾按 E32 定义"底栏为覆盖层、内容钻到底栏下"（**已推翻**）；v1.11 用户改判为**内容区底定位到底栏底板 `bg:nav` 顶边**：`bgNavTop = navTop + 24×k`（取数走 `nodeRect(bg:nav, parentFrame).y`，不写死），clip 底/滚动上限取 `min(frameRect.y+frameRect.h, bgNavTop)`，既不留空档也不压底板（2026-12-17 已按对照表确认反代码落地，守护测试全绿）；v1.12 按 E33/R1.9 定案**所有静态图（statics）最终透明度按 spec 绘制**——`drawNode` 图片分支显式算 `alpha=override.alpha ?? node.opacity×node.imageOpacity`，不再吃 `ArtSystem` 全局默认 0.5（曾致 `opacity=1` 的 buildingBanner/codexTitleBar 被画成半透明）。
> **定位**：本文是设计稿与代码之间的"契约"，不是一次性说明。凡 Ardot → 代码的还原、同步、改版，均按本文执行。
> 配套：`UI-ART-REQUIREMENTS.md`（素材需求）、`UI-GRID-DESIGN.md`（栅格）、`docs/art/ART-STYLE.md`（色板风格唯一真相源）。
> 技术落地：`tools/ardot-sync/export-ui-spec.mjs`（导出）、`src/system/ArdotSpecData.js` / `ArdotChromeSpecData.js`（spec 数据）、`src/system/ArdotSpecRenderer.js`（路线 A 渲染器）。

---

## 0. 三条铁律（对应三项保证）

| # | 保证 | 落地机制（不可绕过） |
|---|---|---|
| 1 | 完美复刻 + 功能逻辑同步 | 走**路线 A**：几何/素材/文案来自 Ardot spec，交互逻辑由代码 override 注入；**禁止**用截图比对/几何最近邻猜测还原。改动后必须过"验收清单"（§8）。 |
| 2 | 每个元素有位置适配，可同步到代码 | 元素坐标/尺寸/对齐/图片填充方式全部进 spec（§4）；渲染端**只读 spec + 运行时适配系数**，不写死任何坐标或 fit；改 Ardot 后重导即可生效（§5）。 |
| 3 | 历史错误固化为规范 | 每个踩过的坑都登记为规范条目（§7），并配一条"禁止/必须"规则 + 对应自动化测试；新增同类改动前先查 §7。 |

**一句话原则**：Ardot 是"长什么样"的唯一真相源，代码是"怎么交互、怎么适配"的唯一真相源；两者通过 spec 单向传递，绝不双向猜测。

> **R0 · 唯一设计文件铁律（2026-12-17）**：本项目**唯一合法的 Ardot 设计文件**是 `https://ardot.tencent.com/file/758255462702954`（fileId `758255462702954`，页面 `0:1`）。历史上曾用过 `757980757292286`（旧稿），已废弃，**任何生效代码/脚本/配置/文档都不得再引用**。所有取数位置必须且只能指向该 fileId：
> - 导出器 `tools/ardot-sync/export-ui-spec.mjs` 的 `FILE_ID`；
> - 数据源 `tools/ardot-sync/out/routeA/ui-spec.json`、`chrome-spec.json` 与 `src/system/ArdotSpecData.js`、`ArdotChromeSpecData.js` 的 `meta.fileId`；
> - 桥接工具 `tools/ardot-bridge/build_bridge.py` 的 `FILE_URL/FILE_ID` 及其产物 `ardot_code_bridge.json`（含每个节点的 `fileId`）；
> - 快照配置 `.playwright-cli/artcap/_ardt_missing_screens.json` 的 `target.fileHint`；
> - 全部规范文档中的设计文件 URL。
>
> **新增取数工具或配置时若需填写 fileId/URL，一律复制上面的权威值，禁止从旧脚本拷贝。** 校验命令：`grep -rn 757980757292286 .`（生效文件中必须零命中，仅 `.bak`/备份目录可保留作为审计证据）。

---

## 1. 坐标系与单位（最容易错，先统一）

| 空间 | 尺寸 | 说明 |
|---|---|---|
| Ardot 画布 | 1290×2796 | = 430×932 × 3。spec 里所有 x/y/w/h 都是这个空间的**设计像素**。 |
| 逻辑坐标 | 430×932 | 代码绘制坐标。换算 `s = 1 / spec.meta.scale`（scale=3），逻辑值 = 设计像素 × s。 |
| 真机物理像素 | 逻辑 × DPR | DPR=3，由 canvas 缩放处理，业务代码不直接碰物理像素。 |

**规则**
- R1.1 spec 中坐标一律为设计像素；渲染器统一 `× s` 后使用。**禁止**在 spec 里写逻辑像素值。
- R1.2 安全区（刘海/home indicator）两处表达必须区分且不可叠加：
  - Ardot 设计稿里的安全区是**标注层**（`guide:safeArea*`，放 screen 之外、以 `guide:` 命名），只做设计表达，**不进 spec**。
  - 代码侧运行时 `SafeArea.js` 的 `safeAreaTop` 负责真机避让（`ctx.translate`）。
  - 设计稿整屏坐标进入渲染器后，按**组件顶层**分三类：① `y<177` 顶部装饰（full）与② `vertical=MAX` 底部固定节点，按运行时真实刘海 `safeAreaTop×scale` 做减法（浏览器减 0、基准真机减 177），与 `translate` 精确配对使物理恒为 `rawY/3`；③ `y>=177` 非底部固定普通内容**固定减设计常量 177**，由 `translate(0,top)` 推到真实刘海下沿，物理 `y=(rawY−177)/3+真机刘海`（E28）。若设计者确实想把 topBar 画进内容区，应由设计稿自身坐标表达，而不是代码二次补偿。
- R1.3 背景走整屏矩形、铺满物理全屏（含刘海区与 home indicator），不随安全区下移；底栏属于内容层，贴**内容区底部**（不进 home indicator），按 R1.7/E28(b) 底部固定动态减后 `vertical=MAX` 天然贴底（无需整屏高特例）。
- R1.4 若新设计稿画布不是 1290×2796，先在本节登记新基准与换算，再动渲染器。
- **R1.5 屏宽适配系数 k 不可省，分母必须是内容区基准 873**：spec 坐标是整屏设计像素（1290×2796），安全区带 177px=59pt，故**内容区基准高 = 932−59 = 873**（= `LOBBY_BASE.h`）。真机 h 传内容区高度（已扣该机型刘海），`k = min(w/430, h/873)`，即 `s = k/scale`。**两个禁区**：① 只做 `×1/3` 不乘 k → 窄屏右侧裁切（E14）；② 用整屏 932 作分母配内容区分子 → 口径错配，k 被压小、画布缩水留白（E18）。430 内容区基准 k=1，逐像素一致。命中框 `getDeployLayout(spec,k,w,h,safeAreaTop)` 与渲染共用同一 k/ox/dh，且必须传与渲染相同的真实 `safeAreaTop`，对 full/底部固定做动态减、对 y>=177 普通内容固定减 177（E28）；背景按 R1.7 走整屏矩形（fit 由 spec 决定，不套 k/安全区）。安全区参数定义见 `ARDOT_BASE`。
- **R1.6 约束（constraints）必须导出并锚定，禁止一律左固定**：Ardot 每个节点带 `constraints.{horizontal,vertical}`，取值 `MIN/MAX/CENTER/STRETCH/SCALE`。导出器 `geometry()` / `normalizeStructure()` 必须带出该字段；渲染器 `nodeRect()` 按约束把设计框锚定到**居中的内容画布**：`CENTER` 对齐画布中线、`MAX` 保留右/下边距贴边、`STRETCH` 拉伸到画布宽/高、`MIN/SCALE` 等比定位。过去忽略约束、一律 `x*s` 左上角绘制，导致设计稿里"居中/右固定"的元素在真机全部退化成"左固定"（见 E15）。430×932 画布刚好铺满时所有约束解析结果 `== x*s`，逐像素零回归。命中框 `getDeployLayout(spec,k,w,h,safeAreaTop)` 与渲染共用 `nodeRect`，必须传同一组屏宽高与真实 `safeAreaTop`。
- **R1.7 坐标域分流：以组件顶层为准，顶层节点显式声明坐标域并三类分流（E28 最终定案）**：
  - 导出器为每个顶层节点写入 `coordSpace: "root"` 与 `safeArea: "content" | "full"`：`y >= ARDOT_BASE.SAFE_PX(177)` → `content`（如 `bind:bottomNav` 的 `y=2496`、`bind:topBar` 的 `y=177`）；`y < 177` → `full`（如 `bind:background` 的 `y=0`、`slot.sectionTitle` 的 `y=150`）。渲染器 `nodeRect()` **读显式字段**，旧 spec 才退回 y 阈值判断。禁止用“组件内子节点自己的 y”重新判定坐标域。**`bind:topBar`（顶端固定资源栏）在 Ardot 已避让刘海，y=177 必须导出为 `content`；旧稿 y=0/full 是过期数据（E29，见错误案例）。**
  - **E28 铁律（用户规则）：安全区判断以组件顶层为准，顶层按三类分流，其中 `runtimeSafePx = rs.safeAreaTop × scale`**：
    - **(a) `y<177` 的 `full` 顶部装饰**（`slot.sectionTitle` 兵种槽位标题）→ **用 Ardot 坐标**：`designY = rawY − runtimeSafePx`，物理 `y=(rawY/3)×k` 恒定，与刘海无关（浏览器减 0、基准真机减 177）。**资源栏 `bind:topBar` 不属于此类**——它在 Ardot 已避让刘海（y=177/content），归入 (c)。
    - **(b) `vertical=MAX` 的底部固定顶层**（`bind:bottomNav`，chrome 的 `bg:nav`/`div:0-3`）→ **用底部固定计算坐标**：同样 `designY=rawY−runtimeSafePx`，再按 MAX 贴内容画布底（物理贴屏底）。
    - **(c) `y>=177` 且非底部固定的普通内容**（图鉴标题/卡片/建筑…）→ **贴真实刘海下沿**：`designY = rawY − SAFE_BASE(177)`【固定设计常量，不是动态刘海！】，局部 `(rawY−177)/3×k`，渲染层 `ctx.translate(0,top)` 后物理 `y=((rawY−177)/3)×k + top`。基准 59pt 机 = `rawY/3`（与稿 1:1）；浏览器 `top=0` 上移 59pt 填满无刘海区；任意刘海 H 紧贴 H 下沿。
    - **依据**：Ardot 1290×2796 是含顶部 177px 安全区的整屏。E27 曾把 (a)(b)(c) 统统动态减 `top×scale` → 物理恒为 `rawY/3`、与设备刘海解耦，基准机等价但浏览器留 59pt 空白、非 59pt 刘海机顶部错位（用户截图"顶部区域又出问题"）——E28 按顶层三类分流纠正。真实驱动实测：浏览器 `top=0` 兵种图鉴物理 y=293.3（上移 59pt）、真机 `top=59` 物理 y=352.3（贴刘海下沿），底栏文字两种环境均 913（底部固定贴屏底）。
  - **唯一豁免 `bind:background`**：按 `RenderSystem._bgFullRect()` 的 `[-safeAreaTop, screenHeight + safeAreaTop + safeAreaBottom]` 矩形 cover/fill 铺满物理全屏、不减安全区、不套 `adaptK`；运行态 `translate(0, top)` 不为背景再加偏移（E20）。
  - **整屏贴底锚定（E28(b)）**：`bind:bottomNav` 的 `y+h=2796`。按 (b) 动态减后 `designY=2496−177=2319`、内容设计高 `dh=2619`，`(dh−designY−h)=0`，`vertical=MAX` **天然贴内容画布底 873**（物理贴屏底），无需 E24 的整屏高特例。子结构 `bg:nav` / `div:0-3` 仍以父 bind 框为 `local` 锚定基准，保持 `vertical=MAX` + `horizontal=STRETCH/CENTER`。
  - **图鉴滚动裁剪底对齐完整行边界（E27，E28 沿用）**：`scrollAreaBottom` 不取底栏顶 `navTop`（会落在第4行卡片中间露 27pt 半条），而取 `listY + rowsFit×rowStep − rowGap`（`rowsFit=floor((navTop−listY+rowGap)/rowStep)`），使初始状态显示整数行、不切半行；`deployMaxScrollFromLayout` 用同一 `scrollAreaBottom`，滚到底时最后一行正好完整显示。
  - `structure` 子节点由导出器写入 `coordSpace: "component"` / `safeArea: "local"`：**以父 bind 顶层判定的域为准，局部 y 即使大于 177 也只按父框相对定位**，绝不二次判安全区/二次减。典型误判：`bg:levelBand@184`、`txt:level@186`、`txt:unitLevel@323`、`div:*/txt@202.5` 看似 y>177，实际是组件内局部坐标；若二次减 177，等级条会跳到卡片顶部、底栏文字会飞出按钮（E21）。
  - 命中框 `getDeployLayout()` 走同一 `nodeRect()` 并显式传真实屏宽高**与真实 `safeAreaTop`**，保证命中与渲染做同一三类分流。`renderDeploy()` 必须把当前 `rs.screenWidth/rs.screenHeight/rs.safeAreaTop` 传入，禁止用缺省尺寸重算滚动裁剪。
- **R1.8 内容区底部定位到底栏底板 `bg:nav` 顶边（E32 用户定义，v1.11 定案；推翻早先"覆盖层浮层"口径）**：
  - **定义**：底栏 `bind:bottomNav` 内部的**底板节点 `bg:nav`**（不是底栏父框顶 `navTop`，也不是内容画布底）才是内容区底部的对齐基准。内容区（含图鉴 `units`）的底部位置 = **`bg:nav` 在内容坐标系里的顶边** `bgNavTop`；图鉴 clip 底、滚动上限、`deployMaxScroll` 一律以 `bgNavTop` 为准。
  - **为何不用 `navTop`**：`bind:bottomNav` 父框顶 `navTop` 之上还有一段属于底栏组件内部的透明留白（父框 y=2496 h=300，而 `bg:nav` 局部 y=72），这段 72px(=24pt×k) 留白若算进底栏会把内容区底部凭空压低 24pt。对齐到底板可见顶边 `bg:nav` 才与设计稿"卡片不压底板、又不留空档"一致。
  - **判定（取数同源）**：`bgNavTop` 不写死，必须走与渲染同源的 `nodeRect()`——取 `bind:bottomNav` 的 `structure` 中 `name==='bg:nav'` 节点（ui-spec / chrome-spec 均有，局部 `y=72, h=228, coordSpace=component, safeArea=local, constraints={horizontal:STRETCH, vertical:MAX}`），以 `bottomNav` 解析后的父框为 frame 调 `nodeRect(bg:nav, spec, rs, parentFrame)`，取其 `.y`。因 `bg:nav` 是 `local` 子节点、随父框 MAX 贴底，得到 `bgNavTop = navTop + 24×k`（基准机 k=1 → 797pt；375 机 k=0.8721 → 708.14pt；浏览器 top=0 → 856pt）。
  - **与 clip 的关系**：`scrollAreaBottom = Math.min(frameRect.y + frameRect.h, bgNavTop)`——仍以 Ardot `units` 框体为上限，只是把原 `navTop` 夹断基准换成 `bgNavTop`；无 `codexFrame` 的旧 spec 回退也用 `bgNavTop` 替代 `navTop`（含 `rowsFit` 推导）。图鉴卡片滚到底时最后一行底边贴 `bg:nav` 顶，既不压底板、也不在底板上方留空。
  - **边界澄清**：底栏自身仍按 R1.7/E28(b)/R6.5 用 `vertical=MAX` 贴内容画布底（物理贴屏底），其按钮/分隔线命中仍在最上层不变；本条**只**改变"内容区底部的对齐基准"（navTop → bgNavTop），不改变底栏自身定位与命中，也不是"内容钻到底栏下面"的覆盖层口径。
  - **反代码影响**：替换 E27/E31/E32(旧) 中"clip 底夹在 navTop 之内""`rowsFit` 用 navTop"的基准为 `bgNavTop`；变更 `getDeployLayout()` 里 `navTop` 的取数（改为从 `bind:bottomNav.structure[bg:nav]` 经 `nodeRect` 求 `.y`）、`scrollAreaBottom`、`legacyBottom`，以及对照表第 11/13/14 行。**已于 2026-12-17 经对照表确认后落地**：`bgNavTop` 按 `renderStructure` 同口径父框求得、缺失回退 navTop，返回值新增 `bgNavTop/navTop` 元数据；`Game.js` 滚动/命中与 `RenderSystem` 布阵 clip 共用 `layout.scrollAreaBottom` 自动同步；`test-spec-safearea-layers` E32 守护全绿。
- **R1.9 所有静态图最终透明度按 spec 绘制（E33 用户定义，v1.12 落地）**：
  - **定义**：走 `renderStatics → drawNode` 的所有静态图片（`statics` 中有 `imageHash` 的节点），其最终绘制 alpha **必须**等于 Ardot spec 的 `node.opacity × node.imageOpacity`（缺省各按 1）；运行时 `override.alpha` 可显式覆盖（业务级压暗/强调）。与 `renderStructure` 画组件子节点的 alpha 口径**完全同源**。
  - **禁止**：`drawNode` 图片分支不得省略 `alpha` 而依赖 `ArtSystem` 全局默认 `alpha=0.5`（占位图叠加值）——那会把设计稿 `opacity=1` 的不透明素材画成半透明（曾致 `img:buildingBanner`、`img:codexTitleBar` 错位）。注意 `ArtSystem.draw` 的语义：`opts.alpha` 缺省时才用 `this.alpha`，显式传入则作为本次叠加系数与 `ctx.globalAlpha` 相乘（动画淡入淡出仍生效）。
  - **落地**：`drawNode` 图片分支显式算 `alpha = override.alpha ?? (node.opacity × node.imageOpacity)` 并写入 `opts`；覆盖全部 statics 图片，未来新增自动按 spec。`test-spec-safearea-layers` E33 守护（spec=1、`override.alpha` 覆盖、乘积、imageOpacity 缺省）全绿。对照表第 8/10 行。

---

## 2. Ardot 文件结构与命名约定

设计稿必须按以下约定组织，否则导出器无法正确分类：

```
页面顶层
├── screen:<name>            # 一个可导出界面（如 screen:deploy_select、screen:lobby）
│   ├── bind:<path>          # 数据绑定实例 → spec.bindings，如 bind:bottomNav、bind:units[0]
│   │   └── img:/txt:/bg:    # 内部结构（母版 C_* 的子节点）
│   └── 其他节点             # → spec.statics（静态图层）
├── C_<Component>            # 共享组件母版；仅保留在本界面真正使用的组件
├── group:safeArea           # 透明 frame 编组，页面根级、x/y=(0,0)、页面最高图层
│   └── guide:*              # 设计标注（安全区 band/edge/label），screen 之外，不进 spec
└── overlay:*                # 仅归触发界面的 Page，与 screen 平级（见 R5.4）
```

**规则**
- R2.1 名字以 `bind:` 开头 → 绑定项；`guide:` 开头 → 忽略；其余 → 静态。
- R2.2 组件内部结构节点用语义前缀：`img:`（图片）、`txt:`（文字）、`bg:`（底板）、`div:`（分隔线）。渲染器 override 按这些名字索引，**改名等于断链**，须同步改渲染器。
- R2.3 重复 UI 必须是组件/变体（如 `C_SlotCard` 的 `Quality=gray|green|…|red`），禁止复制成一堆独立图层。变体属性导出到 `binding.variants`，代码用 `qualityFromVariant()` 读取（§5.3）。
- R2.4 交互态（选中/角标/数值/锁定）不在 Ardot 里做"静态正确"——Ardot 存常态，运行时由代码 override。见 §6。
- R2.5 共享区（背景/顶栏/底栏）用独立 chrome spec，与主界面解耦，避免一方重导影响另一方。
- R2.6 **页面组件归属**：每个 Ardot Page 下的组件/组件集/实例只属于该 Page 对应的界面。布阵专属组件（`C_SectionTitle`、`C_SlotCard`、`C_SynergyCard`、`C_BuildingCard`、`C_CodexCard`）只能保留在布阵页 `0:1`，不得复制到其他界面 Page。
- R2.7 **多界面通用组件归位**：跨界面复用的母版统一放在主界面 Page `4:149`：`C_Background`、`C_TopBar`、`C_NavBar`、`C_NavBar_Btn`。其他 Page 通过 `bind:*` 实例引用，不再各自保留一份母版/副本。
- R2.8 **安全区编组**：每个界面 Page 必须有且仅有一个 `group:safeArea`（当前连接器不支持 `GROUP` 节点，使用透明 `frame` 实现），包含 `guide:safeAreaBand` / `guide:safeAreaEdge` / `guide:safeAreaLabel`；组坐标与对应 `screen:*` 对齐到 `(0,0)`，并置于 Page 根级最高图层。❌ 禁止散落 guide 节点、禁止组坐标偏移、禁止被 screen 覆盖。

---

## 3. 导出流程（唯一入口）

```bash
# 布阵页 spec（默认）
FLATTEN=1 node tools/ardot-sync/export-ui-spec.mjs
# 共享 chrome spec（背景/顶栏/底栏）
SNAP=<lobby 快照> OUT_JSON=.../chrome-spec.json OUT_JS=src/system/ArdotChromeSpecData.js \
  EXPORT_NAME=ARDOT_CHROME_SPEC FLATTEN=1 node tools/ardot-sync/export-ui-spec.mjs
```

**规则**
- R3.1 **必须 `FLATTEN=1`**：展开 `C_NavBar` 等实例内部的 `Btn:*` 子节点。缺此参数会导出 `INSTANCE` 节点，渲染器画不出来（历史上底栏只剩底板、按钮全丢）。见 §7 E4。
- R3.2 快照需从 Ardot 全量读取（`readDepth:-1, resolveInstances:true`）保存为 JSONL；快照字段必须含 fills/opacity/visible，缺字段会导致导出丢数据。
- R3.3 导出后核对控制台打印的"静态 N / 绑定 M"数量，与上次对比；数量突变先查结构是否被误改。
- R3.4 `ui-spec.json` 与 `ArdotSpecData.js`、`chrome-spec.json` 与 `ArdotChromeSpecData.js` 必须同源同次生成，**不得只更新其中一个**。见 §7 E9。
- R3.5 导出脚本改字段时，statics 路径与 structure 路径两处都要改（历史上只改一处导致描边/适配丢失）。
- **R3.6 反代码前必须先产出并人工确认《代码元素 ↔ Ardot 元素对照表》（母规范 §3.9）**：在 Ardot 制作/修改页面之后、执行 `export-ui-spec.mjs` 重导或改渲染器/命中布局之前，按 `docs/ui/ARDOT-ELEMENT-MAP-<screen>.md` 模板枚举「当前代码实际使用的元素」与「Ardot 实时稿节点」，逐项比对几何/约束/坐标域/素材/文案/变体/容器。对照表状态为「草案」或存在未闭环差异时，**禁止反代码**；人工签字确认后才按确认范围重导。布阵页现行对照表：`design/docs/ARDOT-ELEMENT-MAP-deploy_select.md`。
- R3.7 反向录制参数必须与 `config/game.json` 的真实运行开关同源：`rs._artEffectDecor` 不能默认 false 而配置里 `features.artEffectDecor=true`；`baseState()` 中 `accountInfo`/`powerInfo` 等状态不得用 `null` 占位，除非代码真实分支会跳过该块。否则 `ui/*` 素材与动态文案会被水印闸门/空分支吞掉，Ardot 侧出现“真实表现缺元素”。见 §7 E37。
- R3.8 **渐变录制必须记录色标**：`harness.mjs` 的 `createLinearGradient()` / `createRadialGradient()` 返回对象必须实现 `addColorStop(offset,color)` 并把 stops 写进录制数据；禁止只录 `'linear'`/`'radial'` 字符串。`rebuild-screens.mjs` 遇 `linear`/`radial` 不得按普通颜色解析后跳过，必须按 `GRADIENT_LINEAR` + `gradientStops` + `gradientTransform` 还原。手工补稿时按源码真实色值（如 `NIGHT.card`：stop0 `rgba(46,72,112,0.96)`、stop1 `rgba(20,36,62,0.97)`）补回，不得用近似纯色替代。见 §7 E38。
- R3.9 **路径形状不得降级为矩形**：`drawHexShape` 等 `pathFill` 在 Ardot 侧必须用 SVG `<polygon>`/`<path>` 的 `FRAME` 承载，不能落成 `RECTANGLE`；替换时先插入 FRAME+SVG，再 `M(newFrame,parent,原 index)` 保持层序，并清空旧节点 `fills`。SVG 顶点必须落在 viewBox 内（战斗格统一 239×195：`59.75,0 179.25,0 239,97.5 179.25,195 59.75,195 0,97.5`）。见 §7 E39。

---

## 4. 元素属性 → spec 字段映射（保证 2 的核心）

导出器 `normalizeStructure()` / statics 分支必须完整带出以下属性；渲染器只读这些字段：

| Ardot 属性 | spec 字段 | 渲染用途 |
|---|---|---|
| x / y / width / height | `x/y/w/h` | 几何定位（设计像素） |
| opacity / visible | `opacity` / `visible` | 透明度、显隐 |
| SOLID fill | `fillHex` / `fillOpacity` | 纯色底板 |
| constraints.horizontal / vertical | `constraints` | 对齐锚定（MIN/MAX/CENTER/STRETCH/SCALE），见 §4.1 |
| IMAGE fill.imageHash | `imageHash` | 素材（经 hash map 映射到 ART key） |
| IMAGE fill.opacity | `imageOpacity` | 图片自身透明度 |
| **IMAGE fill.scaleMode** | **`imageFit`** | **图片填充方式（fill/contain/cover/tile）** |
| **IMAGE fill.imageTransform** | **`imageTransform`** | **CROP 裁剪矩阵** |
| cornerRadius | `cornerRadius` | 圆角 |
| characters / fontSize / fontName | `content` / `fontSize` / `fontName` | 文字 |
| textAlignHorizontal/Vertical | 同名字段 | 文字对齐 |
| SOLID fill / 变量色 | `textColor` | 文字颜色 |
| strokes / strokeWeight | `textStroke` / `strokeWidth` | 文字描边 |
| variantProperties | `variants` | 品质等变体 |

**图片填充方式映射（`imageFit`）**

| scaleMode | imageFit | 语义 |
|---|---|---|
| FILL | `fill` | 拉伸铺满节点框（不保比例） |
| FIT | `contain` | 等比缩放完整显示，留白 |
| CROP | `cover` | 等比铺满并裁剪；配合 `imageTransform` 反解源矩形 |
| TILE | `tile` | 平铺（ArtSystem 暂未实现，会退化为 drawImage；使用前需补实现） |

**约束锚定语义（`constraints`，对应 R1.6）**

| 约束值 | 渲染语义（相对父框 / 内容画布） |
|---|---|
| `MIN` | 左/上边距等比固定，位置 `= frame.x + designPos * r`（`r = frame.w / designW`） |
| `MAX` | 右/下边距等比固定，贴父框右/下边，保留设计的边距 |
| `CENTER` | 元素中心对齐父框中线，设计稿中相对中线的偏移等比映射 |
| `STRETCH` | 起点同 MIN，宽/高拉伸到父框尺寸减去两端边距 |
| `SCALE` | 与 MIN 同位（等比缩放整个画布时等价） |

> 顶层节点的父框是**居中的内容画布**（设计画布等比缩放后居中放进真机内容区）；`structure` 子节点的父框是其 `bind` 实例解析后的框。430×932 基准屏内容画布铺满，所有约束结果等于旧 `x*s`。

### 4.2 Ardot 连接器元素数据字典（唯一真相源，2026-12-16 实测）

上表是"渲染用到哪些字段"，本节回答更前置的问题：**Ardot 连接器到底提供了哪些元素数据**。数据由 Ardot MCP `batch_read`（`readDepth:-1, resolveInstances:true`）对真实设计文件 `https://ardot.tencent.com/file/758255462702954` 读取；统计口径=快照中全部节点去重。导出器 `export-ui-spec.mjs` 必须把本表每个字段收进 spec（提升为顶层字段或在 `meta` 子对象留存），**不允许设计侧有、代码侧丢**。

**节点类型（实测 5 种）**：`FRAME`、`RECTANGLE`、`TEXT`、`COMPONENT`、`INSTANCE`。导出后主要表现为 statics / bindings / structure。

| 分组 | Ardot 连接器字段 | 类型/取值（实测） | spec 落点 | 渲染消费 |
|---|---|---|---|---|
| 标识 | `id` / `name` / `type` | string | `id`/`name`/`type` | name 做 override 索引；type 决定绘制分支 |
| 几何 | `x` / `y` / `width` / `height` | number（设计像素） | `x/y/w/h` | `nodeRect()` 定位（§1/R1.5/R1.6） |
| 约束 | `constraints.horizontal` / `vertical` | `MIN\|MAX\|CENTER\|STRETCH\|SCALE`（实测 9 种 H/V 组合齐全） | `constraints` | `anchorAxis()` 锚定（§4.1） |
| 坐标域（导出派生） | 顶层 `y` 相对安全区带 / 是否组件子节点 | `root+content` / `root+full` / `component+local` | `coordSpace` / `safeArea` | `nodeRect()` 以组件顶层为准三类分流（R1.7/E21/E28）：full(y<177) 与 vertical=MAX 底部固定按 `safeAreaTop×scale` 动态减；y>=177 非底部固定 content 固定减 177；背景整屏豁免；local 子节点以父顶层域为准、不二次判 |
| 圆角 | `cornerRadius` | number 或四角对象 `{topLeft,topRight,bottomRight,bottomLeft}` | `cornerRadius`（数值）+ `cornerRadii`（四角） | `roundRectPathOf()` 逐角绘制；四角对象不再产生 NaN（E16） |
| 透明度/显隐 | `opacity` / `visible` | number / bool | `opacity`/`visible` | 节点 alpha；`visible:false` 跳过 |
| 纯色填充 | `fills[SOLID].color{r,g,b}` / `.opacity` | 0–1 浮点 | `fill`/`fillHex`/`fillOpacity` | `fillRect`/圆角填充 |
| 图片填充 | `fills[IMAGE].imageHash` / `.opacity` / `.scaleMode` / `.imageTransform` | hash / number / `FILL\|FIT\|CROP\|TILE` / 2×3 矩阵 | `imageHash`/`imageOpacity`/`imageScaleMode`/`imageFit`/`imageTransform` | `_art()` + fit/crop（§4） |
| 图片补充 | `fills[IMAGE].rotation` / `.scalingFactor` / `.filters` / `.visible` / `.blendMode` | number / number / 7 项曝光对比度等 / bool / enum | `imageExtras` | 存档+回归比对；filters 当前恒 0，未参与绘制 |
| 渐变填充 | `fills[GRADIENT_*].gradientStops[]` / `.gradientTransform` / `.opacity` | `{color{r,g,b,a},position}[]` / 2×3 矩阵 / number | `gradients[{type,stops,transform,opacity}]` | `paintGradient()`：LINEAR 线性、其余径向近似（E17） |
| 描边 | `strokes[SOLID].color` / `.opacity` / `strokeWeight` / `strokeAlign` | color / number / number / enum | `textStroke`/`strokeWidth`/`meta.strokeAlign`/`meta.strokeOpacity` | 文字描边（§4）；strokeAlign 存档 |
| 文字 | `characters` / `fontSize` / `fontName{family,style}` / `lineHeight` / `textAlignHorizontal` / `textAlignVertical` | string / number / obj / `{unit,value}` / enum | `content`/`fontSize`/`fontName`/`lineHeight`/`textAlign*` | `drawText()`（行高字段存档，当前单行文本未换行） |
| 文字颜色 | `fills[SOLID]` 或变量字符串（如 `$4:6`） | color / string | `textColor`（变量查 `VARIABLE_COLORS`） | 文字 fill |
| 自动布局 | `layout` / `layoutMode` / `primaryAxisSizingMode` / `counterAxisSizingMode` / `itemSpacing` / `paddingTop/Right/Bottom/Left` / `primaryAxisAlignItems` / `counterAxisAlignItems` | enum / number | `meta{layout,layoutMode,layoutSizing,itemSpacing,padding,align}` | **不重排**：路线 A 用解析后绝对坐标（FLATTEN），再排版会二次偏移；仅供规格存档 |
| 裁剪 | `clipsContent` | bool | `meta.clipsContent` | 存档（图片 clip 由 override.clip 控制） |
| 混合 | `blendMode`（fill/节点） | enum（实测均 `NORMAL`） | `meta.blendMode` / `gradients[].blendMode` | 存档（非 NORMAL 需扩展） |
| 效果 | `effects[]`（`DROP_SHADOW`/`INNER_SHADOW`/`LAYER_BLUR`/…） | obj[]（本项目暂未使用） | `meta.effects` | 存档（再用需补渲染） |
| 组件变体 | `variantProperties` / `componentProperties` / `componentPropertyDefinitions` / `mainComponent` | obj | `variants`/`props`/`meta.componentPropertyDefinitions`/`component` | `qualityFromVariant()` 选品质底图（§5.3） |
| 变量绑定 | `boundVariables` | obj | `meta.boundVariables` | 存档（颜色变量当前用 `VARIABLE_COLORS` 表解析） |

**实测取值样本（来自真实连接器探针）**
- 矩形 `fills`：`SOLID` ×176 / `IMAGE` ×118 / `GRADIENT_LINEAR` ×8（大厅 `shape_rect`：`transform=[[0,1,0],[-1,0,1]]`，两端 rgba 蓝）。
- 文本 `fontName`：`{family:"Black Han Sans",style:"Regular"}` 等；`lineHeight:{unit:"AUTO"}`。
- 约束分布：`H:CENTER`×97、`H:MAX`×120、`H:SCALE`×96、`H:STRETCH`×9、`V:MAX`×118 —— 证明"全按左上角绘制"必然错位（E15）。

**规则**
- R4.5 连接器提供的每个元素字段都必须进 spec：`gradients`/`cornerRadii`/`lineHeight`/`imageExtras`/`meta` 由 `ardotDataOf()` 统一收集，statics / bindings / structure 三条路径都合入（R3.5）。
- R4.6 渐变优先于纯色绘制；`GRADIENT_LINEAR` 按 transform 反解起止点画线性渐变，其余类型径向近似，stop 的 `a` 通道转 `rgba()`。
- R4.7 四角 `cornerRadius` 对象必须转 `cornerRadii` 逐角绘制；禁止把对象直接当数值乘 s（E16）。
- R4.8 自动布局字段只存档不重排：导出快照已 `resolveInstances` 展平为绝对坐标，渲染端再按 `layoutMode` 排版会二次偏移。
- R4.9 "存档但暂不消费"的字段（filters / strokeAlign / effects / 非 NORMAL blend / 变量绑定）不得静默丢弃；在 `meta`/`imageExtras` 保留，后续扩展能力时直接读 spec 即可，无需重导。
- R4.1 渲染端 fit 优先级：`运行时 override.fit > node.imageFit > 'fill'`。业务态（如未拥有兵种压暗用 cover）用 override，常态用 spec。见 §6.2。
- R4.2 CROP 且 transform 非单位矩阵时，按矩阵反解出 ArtSystem 的 `crop`（四边裁掉比例）；单位矩阵/无矩阵/含旋转 → 回退 `cover` 居中裁剪。
- R4.3 图片最终 alpha = 节点 `opacity × imageOpacity`；**必须显式传给 `_art`**，因为 ArtSystem 全局默认 alpha=0.5，不传会把不透明素材画成半透明。见 §7 E2。
- R4.4 所有属性走 spec，渲染器里不得出现写死的坐标/尺寸/fit/颜色（唯一例外：明确标注的兜底路径，且仅在 spec 缺失时生效）。

---

## 5. 运行时适配（保证 1 的"功能逻辑同步"）

spec 提供"静态骨架"，以下能力必须由代码在运行时注入，二者不可互相替代：

- **5.1 动态数值**：资源数、图鉴"已拥有/总数"、等级、碎片进度等。做法：渲染器生成 override 按节点名注入，只替换内容，字号/描边/颜色仍来自 spec。例：`codexTitleContent()` 保留 Ardot 括号格式、替换数字对。见 §7 E10。
- **5.2 交互三态**：角标"上阵/未拥有/无"由运行时状态决定，**禁止读 Ardot 静态 `p.TagLabel`**（写死会导致上阵兵种显示"未拥有"）。见 §7 E3。
- **5.3 品质变体**：`qualityFromVariant(binding.variants)` 取 1-6，选择品质底图；Ardot 改体 → 重导即可。
- **5.4 选中态/按压**：底栏选中、按钮高亮由代码根据 `gameState` 画；Ardot 只存常态底图与图标。
- **5.5 滚动/拖拽**：图鉴滚动用 `metaScrollY` + clip + translate，卡片绝对坐标只作网格基准。
- **5.6 命中框同源**：渲染坐标与点击命中必须共用一套 layout（如 `getDeployLayout()`），保证"渲染与命中始终同源"，否则安全区/多屏宽下点不中。

**规则**
- R5.1 路线 A 渲染成功后，**不得提前 return 跳过覆盖层**（弹窗/详情）。历史上因此"点卡片/羁绊/建筑无弹窗"。统一走 `_drawDeployOverlays()`。见 §7 E6。
- R5.2 同一元素不得被两条路径重复绘制（如 spec 画了底栏又调 `_drawLobbyNav`）。用 `usedArdot` 标志互斥。见 §7 E5。
- R5.3 复用方法：路线 A 与兜底路径共用同一个绘制/弹窗方法，避免行为分叉。
- **R5.4 一界面一 Ardot Page + 弹窗归其界面 Page + overlay 平级**：接入 Ardot 后**按界面生成页面**，两个层级必须同时满足（E34）：① **Ardot Page（页签）层**——一个界面 = **一个独立 Ardot Page**，页签内**只放该界面的一个 `screen:*` 画板**，严禁把多个界面堆进同一 Page；② **Page 内画板层**——该界面内可能弹出的所有弹窗（详情/招募/确认/替换等），以 `overlay:<语义>` 命名的 **Frame 容器建在触发它的界面所在 Page**，**布置在与该 `screen:*` 平级的画板层**（Page 根级子节点，与 screen 兄弟），**横向排列、彼此之间及与 screen 之间均不重叠、全部可见**。弹窗归属看触发（哪个界面的 `_drawXxxOverlays()`），不看画板摆位。命名与代码覆盖层一一对应，如布阵页 `overlay:unitDetail` / `overlay:synergyDetail` / `overlay:buildingDetail` / `overlay:replacePicker`。**只有存在真实代码入口的弹窗才建 overlay**：招募面板无入口（招募统一走独立 `gacha` 页），不得建 `overlay:recruitPanel`（E28）。
  - **建页能力限制的处理（E34）**：若当前 Ardot 连接器的 `batch_edit` 不解析 `CreateNewPage`（脚本报 `Skipped unparseable line`），**不得**以"无法建页"为由把多个 `screen:*` 堆进同一 Page 了事；须先解决建页能力（换支持建页的接口/工具，或在 Ardot 客户端建好各 Page 后再补内容），达标前该批界面**不算完成设计稿**。
  - **为什么平级而非子节点（E26）**：`screen:*` 画板带 `clipsContent=true`。若把 overlay 作为 screen 子节点、放在画板边界外（如 x>画板宽）横向排开，会被裁剪到不可见；若叠在画板内 (0,0)，又会盖住正常界面。唯一同时满足"可见 + 不遮挡界面 + 一眼看全"的做法是把 overlay 提到页面根级与 screen 平级，并在 screen 右侧横向留白排列。
  - **归属判定**：弹窗归哪个界面，取决于它由哪个界面的交互触发（`_drawDeployOverlays` 内的弹窗归 `deploy_select`），并通过命名 `overlay:<语义>` 与对应 screen 关联，不依赖父子层级（父子层级已因裁剪改为平级）。
  - **容器结构（创建门禁）**：**弹窗界面创建时容器不设置任何填充颜色**——`overlay:*` 容器必须 `fills:[]`（透明），新建即遵守，不得先建带填充容器再事后清除（2026-12-18 已移除全部弹窗容器填充色并固化本规则）；遮罩色/面板底色只加在内部的"遮罩层（半透明）+ 面板层"上，不加在容器自身；容器尺寸 = 画板尺寸。容器自带填充会与内部遮罩叠加变深、盖住底层界面、破坏平级可见语义。运行时按互斥态同一时刻只显示一个，与设计稿一一对应。
  - **导出**：overlay 容器不进入 `screen:*` 的 spec 结构；代码侧弹窗绘制由 `_drawXxxOverlays()` 注入内容与交互，几何/素材按命名与 §4/§5 从对应 overlay 容器回归。
- **R5.6 弹窗窗体组件化（一对一专用组件 + 全部内容入组件）**：每个 `overlay:*` 的窗体部分抽成专用组件 `C_Modal<语义>`，遮罩留外层。① **结构**：overlay 内最终恰为 2 个子节点——`scrim:modal`（`C_ScrimModal` 实例，index 0）+ `panel:<语义>`（窗体组件实例，index 1）；除遮罩外所有子节点（面板框 rect/grad/stroke、标题、图标、文字、按钮、背景大图）整体移入组件母版，不拆散、不丢层。② **一对一**：各弹窗窗体尺寸/构造与内容各异（settings 882×1134、announce 972×678、mail 972×1272、布阵 panel 1020×1800…），**不合并为通用组件**；每个弹窗一个 `C_Modal<语义>`，共 15 个（布阵 4/大厅 8/招募 1/战斗 2）。③ **建母版**：必须用 `I(page,{type:"component",name,x:0,y:<screen下方>,width:1290,height:2796,fills:[]})` 直接创建，再 `M(子节点,comp)` 迁入内容；**禁止 `C()` 复制后 `U(reusable:true)` 转换**——转换会更换节点 ID（旧 ID 立即失效，`I(ref:旧ID)` 报 `Component/ComponentSet not found`）。④ **摆放**：组件放该弹窗所属界面 Page 顶层，x=0 左对齐、y 在 screen 下方按 2900 递增，彼此及与 screen 不重叠。⑤ **验证**：`FetchComponentLib` 中 `C_Modal*` 数 = overlay 数、每 overlay 恰为遮罩+panel 两实例；按类型抽查截图比对无视觉差异。本轮为结构规整，组件节点 ID 变化不经人工确认不得据此重导 spec/改渲染器。详见母规范 §3.14 与元素对照表 §22。
  - **R5.6 尺寸基准（2026-12-18 定案）**：`C_Modal*` 母版 `width/height` = 组件内**可见子节点内容包围盒**（`ox=min(x),oy=min(y),w=max(x+w)−ox,h=max(y+h)−oy`），**不是全屏 1290×2796**；含全屏背景图的结算类包围盒即全屏，尺寸不变。改尺寸后必须对组件内所有顶层子节点 `U(x−ox,y−oy)` 平移对齐原点，并把 overlay 内实例设 `U(x:ox,y:oy,width:w,height:h)`、与母版一致；组件均 `clipsContent:true`，包围盒须纳入全部可见内容（含下方按钮、底部提示），否则被裁。视觉零偏移，未经人工确认不得据此反代码。详见元素对照表 §23。

---

## 6. 共享区规范：底栏专项（当前反复出错点）

**问题定性**：大厅底栏与布阵底栏走两条路径，表现不一致。

| 项 | 大厅 `_drawLobbyNav` | 布阵 `renderDeploy → renderBinding(bottomNav)` |
|---|---|---|
| 底板/分隔线 | chrome spec 的 `bg:nav`/`div:*`（x=2） | ui-spec 的 bottomNav（x=0） |
| 按钮图标/文字/选中态 | 代码用 `lobbyNavMetrics(w,h,navCount)` 适配绘制 | Ardot 结构的 `Btn:*` 静态绘制 |
| 多屏宽适配 | 有（430 基准 × k） | **无**，按绝对坐标 |
| 选中态 | 有 | 依赖 Ardot 静态，缺失 |

**规范做法（目标态）**
- R6.1 底栏统一走**同一条路径**：底板/分隔线来自共享 chrome spec，按钮图标/文字/选中态由代码绘制并适配，与大厅一致。
- R6.2 两处底栏实例必须都是母版标准形态：`y=2496, h=300`、`bg:nav y=72`、`div y=89`、`Btn y=79`、`x` 对齐（当前 ui=0 / chrome=2，须统一）。见 §7 E1。
- R6.3 按钮数量随 `features.shop` 自适应（4 或 5），分隔线条数 = 按钮数-1；命中框用 `lobbyNavMetrics` 同源。
- R6.4 修改底栏后必须同时验证：大厅、布阵、科技、商店、招募五个界面视觉一致，点击命中准确。
- **R6.5 底栏底板/分隔线必须按“底部固定”锚定**：`bind:bottomNav` 的 `constraints.vertical=MAX`，`bg:nav` / `div:0-3` 的 `constraints.vertical=MAX` 必须导出；顶层绑定按 R1.7/E28(b) 作为底部固定动态减真实刘海后 `vertical=MAX` 天然贴内容区底，子节点在父框内按 MAX 贴底。禁止依赖“整屏 y×s 恰好接近底部”的巧合——窄屏/刘海机上会退化成顶部固定或越出内容区（E19/E28）。
- **R6.6 底栏按钮角标以 Ardot `C_NavBar_Btn` 为样式源**：`tag:bg` 37×38 `#FF0000` 胶囊、`tag:num` SourceHanSansSC Bold 20px 白字；几何集中到 `Layout.js` 的 `NAV_BADGE_ARDOT_SPEC`（Ardot 设计像素），渲染端用 `px()/designS` 换算并锚定按钮右沿/顶边，禁止按数字位数切换半径或写死逻辑像素。显隐与数字由 `gameState.lobbyBadges` 运行时决定，归属按按钮名而非固定索引。见元素对照表 §12。

**落地状态（2026-12-16 已完成）**
- 布阵页已切到大厅同一路径：`ArdotSpecRenderer.renderDeploy()` 跳过 `bottomNav`（不再静态画 `Btn:*`）；`RenderSystem._renderScreenInner` 的 `deploy_select` 分支无条件调 `_drawLobbyNav(gameState, 3)`，移除原 `usedArdot` 互斥。
- 底板/分隔线经 `renderChrome('bottomNav', …, filter)` 取 `bg:nav`/`div:*`（chrome spec）；按钮图标/文字/选中态/角标由 `_drawLobbyNav` 按 `lobbyNavMetrics` 适配绘制。
- Ardot 两处底栏实例 x 已统一为 2（母版标准值）；ui-spec 已按 `FLATTEN=1` 重导，json/js 同源。
- `chrome-spec.json` / `ArdotChromeSpecData.js` 的 `bind:bottomNav`（SCALE/MAX）、`bg:nav`（STRETCH/MAX）、`div:0-3`（CENTER/MAX）已按 Ardot 实测约束补齐；渲染端 `nodeRect()` 对底部固定顶层按动态减、对其它 content 固定减 177（E28），MAX 天然贴底，子节点仍按父框 MAX 贴底（R1.7/R6.5/E28）。
- 守护：`test-lobby-nav-selected`、`test-top-chrome-modal`（互斥不重复绘制）；黄金验证确认 `renderDeploy` 绘制列表不含 `bottomNav`、五界面截图底栏一致、点击命中共源。
- 2026-12-17 局部对齐：按用户明确指令，仅将底栏角标样式/位置/适配对齐 Ardot `C_NavBar_Btn`，依据元素对照表 §12；`test-lobby-nav-selected` 已扩展角标守护。本次为局部反代码，其他元素仍需各自对照表签字后才可改动。

---

## 7. 历史错误案例库（保证 3）

> 每条=现象→根因→规范→守护测试。改同类功能前先查这里。

| ID | 现象 | 根因 | 规范条目 | 守护 |
|---|---|---|---|---|
| E1 | 布阵底栏偏高/贴底、与大厅不一致 | 实例被改成 h=228、内部 y 上移，丢失母版 72px 留白 | R6.2 | `test-lobby-nav-selected` / `test-lobby-deploy-adapt` |
| E2 | 不透明素材画成半透明 | 未显式传 alpha，ArtSystem 默认 0.5 | R4.3 | `test-deploy-art-assets` |
| E3 | 上阵兵种角标显示"未拥有" | 读写死 Ardot 静态 `p.TagLabel` | §5.2 | `test-deploy-tag-corner` |
| E4 | 底栏只剩底板、按钮全丢 | 导出漏 `FLATTEN=1`，`Btn:*` 为 INSTANCE 未展开 | R3.1 | `test-lobby-nav-selected` |
| E5 | 底部出现两条重叠功能栏 | spec 画底栏后又调 `_drawLobbyNav` | R5.2 | `test-top-chrome-modal` |
| E6 | 点卡片/羁绊/建筑无弹窗 | 路线 A 渲染成功后提前 return 跳过覆盖层 | R5.1 | `test-deploy-detail` |
| E7 | 卡牌文字无描边 | `renderStructure` 只读 `ov.stroke`，没读 spec 的 `textStroke` | R4 / R3.5 | `test-deploy-detail` |
| E8 | 真机上顶栏双重下移 | Ardot y 已含安全区 177，代码又 translate | R1.2 | 人工真机走查 |
| E9 | 改了 spec 但界面没变 | 只更新 json 未更新 js（或反之） | R3.4 | 导出后同源校验 |
| E10 | 图鉴标题写死"6/40" | statics 直接画静态 content | §5.1 | `test-codex-title-count` |
| E11 | 图片素材全按拉伸画 | 渲染器写死 `fit:'fill'`，忽略 scaleMode | R4.1/R4.2 | `test-spec-image-adapt` |
| E12 | 黑图 | 直接写 `imageHash` 而非走正规上传链 | §9 | 上传链检查 |
| E13 | 几何匹配还原失败、还原度差 | 用截图比对/几何最近邻猜测 | 铁律1 | 走路线 A |
| E14 | 窄屏(375/320)布阵页右侧一列被裁切 | 路线 A 渲染只做 `×1/3`，漏乘屏宽系数 k；430 屏 k=1 恰好正常，窄屏暴露 | R1.5 | `test-spec-screen-adapt` + 多屏宽截图 |
| E15 | Ardot 里居中/右固定元素在代码里全变成"左固定" | 导出器丢弃节点的 `constraints`，渲染器一律按 `x*s` 左上角绘制；宽高比≠430:932 时居中元素随 k 偏左 | R1.6 | `test-spec-constraints`（CENTER/MAX/STRETCH/垂直 MAX） |
| E16 | 四角独立圆角节点圆角消失/路径 NaN | 导出器把 `cornerRadius` 四角对象直接写进数值字段，渲染端 `对象*s=NaN` | R4.7 | `test-ardot-element-data`（四角无 NaN） |
| E17 | Ardot 渐变底板在代码里变空白/被纯色覆盖 | 导出器只认 SOLID/IMAGE fills，丢弃 `GRADIENT_*`；渲染器无渐变能力 | R4.6 | `test-ardot-element-data`（线性渐变 transform/stops） |
| E18 | 真机布阵页画布缩水、左右留白约14px（槽位/图鉴偏小） | `adaptK` 分子用内容区高度（873）、分母用整屏 932，口径错配把 k 压小；177px 安全区参数未进入适配 | R1.5 / 母规范 §2.3 | `test-spec-screen-adapt`（安全区契约 + 375/390 真机多屏）+ `test-spec-constraints` |
| E19 | 底栏 `bg:nav` / `div:0-3` 在真机/窄屏表现为顶部固定、与代码按钮错层 | `chrome spec` 未导出 `constraints.vertical=MAX`，整屏贴底节点未做底边锚定；实际按 y×s 从顶部摆放，底栏越出内容区 | R1.7 / R6.5 / E28 | `test-spec-safearea-layers`（底栏贴内容区底 + MAX 约束） |
| E20 | 背景图被安全区压出黑边 / 被内容区 k 缩放留边 | 误把 `y=0 (<177)` 的 `bind:background` 当成内容节点，套内容区映射或 translate 偏移 | R1.7（整屏豁免） | `test-spec-safearea-layers`（背景按 `_bgFullRect` 整屏绘制） |
| E21 | 误把组件内 `y>177` 的局部节点（Lv 底图/文字、底栏文字）当成顶层内容，二次减 177 后跳位；或 spec 未显式区分坐标域导致审计争议 | 用局部 y 重新判定安全区；父 bind 已映射后子节点又减一次 | R1.7 / §4.2 | `test-spec-safearea-layers`（真实 spec 字段全覆盖 + 局部 y=250 不二次映射） |
| E22 | 弹窗与界面割裂：Ardot 里弹窗做成独立整屏画板、摆在另一页面，代码侧"点卡片/羁绊/建筑无弹窗"或归属错乱 | 未按"按界面生成页面 + overlay 容器"组织设计稿，弹窗与触发它的界面失去关联 | R5.4 | Ardot 走查：`overlay:*` 容器与对应 `screen:*` 命名对应；人工核对 4 个弹窗归属 |
| E23 | 浏览器 `top=0` 下 content 节点全部上移 59pt | spec 层把安全区减法**写死 177**，无视 `safeAreaTop=0` | R1.7 / R6.5 / E28 | `test-spec-safearea-layers`（浏览器减 0 / 真机减 177） |
| E24 | 真机上兵种图鉴与卡片整体下移一个刘海，第三行卡片越过滚动裁剪底 `scrollAreaBottom` 被横向切断（用户截图反馈）；`bind:bottomNav` 贴底需特例补丁 | 误判"spec 层减安全区与 translate 重复补偿"，把 E23 的动态减法**整个删除**（`designY=rawY`），使 content 节点相对底栏下移 `safeAreaTop`；并为底栏打"整屏高 MAX 锚定"补丁掩盖 | R1.7 / R6.5 / E28 | `test-spec-safearea-layers`（content 动态减 + 第三行卡片底 737.7<773 不裁剪）+ `tests/diag-deploy-coords.mjs`（top=0/59 兵种图鉴物理 y 均 352.3） |
| E25 | 真机顶部区域拥挤错位：`C_TopBar` 资源栏、`slot.sectionTitle` 兵种槽位标题随刘海外移 59pt，与下方 content 卡片间距被压缩（资源栏↔槽位卡 129pt→70pt） | E25 只让 content 动态减、full 不减；full 节点物理随 translate 下移一个刘海，与 content 相对间距不再等于设计稿 | R1.7 / E28 | `test-spec-safearea-layers`（full 域顶部节点动态减、物理恒定） |
| E26 | 弹窗容器作为 `screen:*` 子节点被 `clipsContent=true` 裁掉（画板外 x>1290 不可见）或叠在画板内遮挡正常界面 | overlay 放在 screen 内部：画板外被裁、画板内遮挡 | R5.4 | Ardot 走查（page `0:1`：4 个 `overlay:*` 与 `screen:deploy_select` 平级、横向不重叠、全部可见） |
| E27 | ① 除整屏背景外的所有顶层节点（content + full）统一按 `safeAreaTop×scale` 动态减，物理 y 恒 `rawY/3`；② 图鉴滚动 clip 底对齐完整行边界，初始不切半行；③ 弹窗容器补充实际内容 | 纠正 E25 的 full 不减导致顶部错位、clip 底落第4行中间露 27pt 半条、弹窗仅有空占位 | R1.7 / R6.5 / R5.4 | 全组安全区测试 + 真机驱动 + Ardot 走查（`overlay:*` 与 screen 平级、内容完整） |
| E27b | 内容顶部与真机刘海解耦：E27 把所有顶层一律动态减致物理恒为 `rawY/3`，浏览器（刘海 0）顶部仍留 59pt 空白、非 59pt 刘海机内容贴不到真实刘海（"顶部区域又出问题"） | 物理恒定与设备刘海无关，未区分"顶部装饰用 Ardot 坐标 / 内容贴真实刘海" | R1.7 / E28 | `test-spec-safearea-layers`（E28：小刘海机物理=`(rawY−177)/3+44`）+ `tests/diag-deploy-coords.mjs`（top=0 图鉴 293.3 / top=59 图鉴 352.3） |
| E28 | **最终定案**：以组件顶层为准三类分流——① `y<177` 顶部装饰减去 `safeAreaTop×scale` 用 Ardot 坐标；② `vertical=MAX` 底部固定动态减后贴屏底；③ `y>=177` 普通内容**固定减 177**、由 `translate` 推到真实刘海下沿；④ 背景整屏豁免；⑤ 组件内子元素不二次判；⑥ 移除无代码入口的招募幽灵弹窗 | 修正 E27 内容顶部与真机刘海解耦；明确"以组件顶层为准"；清理幽灵弹窗（Ardot + 代码） | R1.7 / R6.5 / R5.4 | 全组安全区测试 + 真机驱动 + `test-back-key` / `test-close-button-art` + Ardot 走查（4 个 `overlay:*` 与 screen 平级、内容完整） |
| E29 | 布阵页资源栏 `bind:topBar` 仍落在刘海区内（真机被刘海遮挡）：`chrome-spec.json` / `ArdotChromeSpecData.js` 用的是 2026-12-15 旧稿 `topBar y=0 / safeArea=full / 无 vertical`，而 Ardot 实时稿资源栏已避让刘海（`y=177`、顶端固定） | 旧稿 topBar 被归为 E28(a) `full` 顶部装饰，`designY=rawY−runtimeSafePx` 经 `translate(0,top)` 精确抵消 → 物理 y 恒为 0（刘海区内），与 Ardot 设计源不符 | R1.2 / R1.7 / E28(c) | `test-spec-safearea-layers`（E29：topBar y=177/content/vertical=MIN、全机型物理 y≥刘海高且贴下沿）+ 真机截图（资源栏离开刘海区）；取数源 `chrome-spec.json` 与 `ArdotChromeSpecData.js` 同步修正 |
| E30 | 资源栏已移出刘海，但**整块内容仍顶在资源栏上、兵种槽位标题被压住**：`routeA_4_20.jsonl` 快照是旧稿坐标，比 Ardot 实时稿（`file 758255462702954` 真值）整体少 **177px**（安全区带）——slot.sectionTitle 150/327、deployment 250/427、synergy 553/730、buildings 749/926、codexTitle 1009/1186、codexBg 1086/1263、units 1148/1325；E29 只修了 topBar，漏修整块内容 | 快照取数源过期；快照顶层节点 y 为绝对坐标、子节点为局部坐标（随父框），故只需把 58 个非背景/非底栏顶层节点 y 统一 +177，重导即自动把 sectionTitle 由 `full` 转 `content`。`background`(0) 与 `bottomNav`(2496) 不动 | R1.2 / R1.7 / E28(c) / R0 | `test-spec-safearea-layers`（E30：真实 spec 的 5 类内容节点 y 对齐实时稿 +177、bottomNav 保持 2496）+ 真机 top=59 截图（内容整体下移、与资源栏有正常间距）；快照 `routeA_4_20.jsonl` + 重导 `ui-spec.json`/`ArdotSpecData.js` 同步 |
| E31 | 兵种图鉴「显示内容的框体」（滚动 clip 矩形）尺寸/位置/适配靠代码推算：整屏宽（x=0,w=430）+ 标题栏底 codexTop=378.7 + 完整 2 行 scrollAreaBottom=656，只用 Ardot 卡片的绝对坐标、没用 `units` 容器。Ardot 里 `units`(29:1) 是明确 FRAME（x73 y1325 w1144 h1471，CENTER 约束），折算后框体应左右各留 24pt、上沿贴首行 382.7、下沿到内容区底 873 | 快照 flatten 时把 `units` FRAME 容器展开成 40 个 `bind:units[i]` 绝对坐标卡片、容器几何丢失，代码只能改用整屏宽+标题栏/底栏推算 → 第3行卡片被整行裁掉、底部大片留白，且宽屏下框体不随 CENTER 约束居中 | R1.2 / R1.6 / E28 | 快照注入 `frame:codexUnits`（Ardot 29:1 真实几何）→ 导出到 `spec.meta.codexFrame`；`getDeployLayout` 用 `nodeRect` 对容器做 E28 安全区+k+CENTER 适配得框体，clip 与卡片网格共用；框体底夹在底栏顶内。`test-spec-safearea-layers`（E31：容器几何、左右/上沿与网格对齐、≥2 行、多机型）+ 真机 top=59 截图（第3行卡片完整显示）；教训：FRAME 容器本身是布局事实源，flatten 时须保留为 `frame:` 元数据，不能只留子节点 | 

| E32 | 内容区（图鉴 units）底部对齐基准错误：`getDeployLayout` 用 `scrollAreaBottom=Math.min(frameRect.y+frameRect.h, navTop)`，底栏**父框顶** `navTop≈773` 把框体底从 873 夹到 773，在底板 `bg:nav`（顶≈797）上方多留 24pt 空档。用户定案：**内容区底部定位到底栏底板 `bg:nav` 顶边**，既不留空档也不压底板（v1.10 曾判为"覆盖层让内容钻到底栏下"，用户推翻） | 把底栏父框顶 `navTop` 当内容区底基准，忽略父框内部 72px(24pt) 透明留白；`navTop` 不是底板可见顶边 | R1.8 | 已落地（2026-12-17）：`bgNavTop` 由 `nodeRect(bg:nav, bottomNav 父框).y` 求得（基准 797/375 机 708.14/414 机 781.79/浏览器 856），`scrollAreaBottom=Math.min(frameRect.y+frameRect.h, bgNavTop)`，回退分支与 `rowsFit` 同改；底栏自身定位/命中不变；`test-spec-safearea-layers` E32 断言（实算值/24k 差值/变体随底板/缺失回退）全绿 |
| E33 | 静态图透明度与设计稿不符：设计稿 `img:buildingBanner`/`img:codexTitleBar` 均 `opacity=1`（不透明），代码里被画成半透明。`drawNode` 图片分支只传 `fit`、不传 `alpha`，`ArtSystem.draw` 因 `opts.alpha===undefined` 用全局默认 `this.alpha=0.5`（占位图叠加值） | 静态图（statics）与结构子节点（structure）走了两条不同的 alpha 路径：后者在 `renderStructure` 显式算 `node.opacity×imageOpacity`，前者漏传 → 退回 ArtSystem 占位默认值 0.5 | R1.9 | 已落地（2026-12-17）：`drawNode` 图片分支显式算 `alpha = override.alpha ?? (node.opacity × node.imageOpacity)`（缺省各按 1），与 `renderStructure` 同口径，覆盖全部 statics 图片；`test-spec-safearea-layers` E33 断言（spec=1、`override.alpha` 覆盖、乘积、imageOpacity 缺省）全绿 |
| E34 | 多界面堆进同一 Ardot Page / 弹窗跨 Page：2026-12-17 一次补页把 `screen:lobby/gacha/shop/tech_panel/battle_pass/quest/achievement/leaderboard/playing` 9 个界面画板与布阵 4 个 `overlay:*` 全塞进唯一 Page「布阵界面」(0:1)——"一界面一 Page"名存实亡，分页走查/导出/归属全乱 | 旧规范"一界面一页面"只定义 `screen:*`↔代码 screenState 映射，未约束 Ardot Page 页签层；且连接器 `batch_edit` 不解析 `CreateNewPage`（历史+本轮多种写法均 `Skipped unparseable line`），无法建页时退而把画板全塞一页 | R5.4 / 母规范 §3.4 | 规范已补（本条 + R5.4 + 母规范 §3.4/E34）：一界面一独立 Page、页签内只放该界面 `screen:*`、弹窗归其触发界面所在 Page；**设计稿归位待办**：需先解决建页能力（换接口或客户端建页），再把 9 个界面与 4 个弹窗移入各自 Page，未达标前该批界面不算完成 |

| E35 | 新建界面页从布阵页复制出 `C_SectionTitle`/`C_SlotCard`/`C_SynergyCard`/`C_BuildingCard`/`C_CodexCard` 等布阵专属组件，且安全区 guide 散落页面顶层；页面结构被污染，大厅页截图出现布阵卡牌/羁绊/建筑 | 建页时复制了布阵 Page 的页壳，未按"组件归属"清理；安全区只有 guide 标注，没有统一编组容器与图层约束 | R2.6/R2.7/R2.8 | 2026-12-17 已清理 9 页共 45 个复制组件，并为 11 页各建 1 个 `group:safeArea`；Ardot 结构走查：`batch_read` 逐页断言顶层仅 `screen:*` + `group:safeArea`（布阵页另含 4 个 `overlay:*`、主界面页另含通用组件），group `x/y=0` 且为最后顶层节点；9 张页面截图见 `design/docs/ARDOT-ELEMENT-MAP-deploy_select.md` §8.5 |
| E36 | 批量反向重建后新素材编辑态空白（如大厅 `img_icons_rank_01` `42:3797`）：节点、`imageHash`、源图下载均正常，但 Ardot 画布不渲染 | `rebuild-screens.mjs` 直接把本地 sha1 写进 `fills[].imageHash`，未走正规上传链；hash 只是几何占位，不是 Ardot 已注册资源。另：脚本把录制到的运行时 `globalAlpha` 写成 IMAGE fill 的 `opacity`（战斗底图 0.5、地砖 0.42 等），把临时 alpha 固化进设计源 | R9.1/R9.2/R9.5/R9.6/R1.9 | 2026-12-17：对 `42:3797` 用 `assets/icons/rank_01.png` 重走 `register_assets → PUT → upload_images` 后恢复；140 个新节点 opacity 归一为 1；`rebuild-screens.mjs` 改为恒 `opacity:1`。验收：截图 `rank_01_node_after_upload.png` / `lobby_rank_after_upload.png`；见元素映射文档 §9 |
| E37 | 大厅玩家信息栏（`ui/lobby_name_bar`、`ui/lobby_arrow`、`ui/lobby_power_bar`、`ui/lobby_power_icon` 及账号/战力文案）在 Ardot 真实表现中缺失 | `record-screens.mjs` 没把 `rs._artEffectDecor` 与 `config/game.json` 的 `features.artEffectDecor=true` 对齐，`ui/*` 被水印闸门拦掉；`baseState()` 把 `accountInfo`/`powerInfo` 写成 `null`，动态文案分支被跳过 | R3.7/R9.5/R9.6 | 2026-12-17：录制脚本补 `rs._artEffectDecor=true`、`accountInfo`/`powerInfo` 非空且字段名改为 `total/reference`；素材表新增 4 个 `ui/lobby_*` 条目；Ardot 补入 8 个节点并重新上传绑定 5 张新图；截图 `lobby_after_player_card.png`。任务页同轮补入界内遗漏的 `img_icons_quest_weekly` |
| E38 | 通行证/商店/排行榜卡片底缺失或纯色对不上：通行证只剩描边，商店 tab/商品卡无底，排行榜榜单行无底 | `harness.mjs` 的 `createLinearGradient()` 只录 `{__grad:'linear'}` 且 `addColorStop()` 空实现；`record-screens.mjs` 写 `fillStyle='linear'`；`rebuild-screens.mjs` 的 `hexToRgba()` 对 `linear` 返回 `null`，渐变矩形被整段跳过 | R3.8 / R4.6 | 补回后按中心点匹配 1/7/25 个节点，截图 `pass_after.png`/`shop_after.png`/`rank_after.png`；工具链须补色标录制与 GRADIENT 还原 |
| E39 | 战斗页 88 格是矩形而不是六边形，与代码 `drawHexShape()` 真实表现不符 | `pathFill` 被 `rebuild-screens.mjs` 统一降级成 `RECTANGLE`；早期 SVG 顶点 `195.1` 越过 `height=195` 又触发退化 0×0 | R3.9 | 88 个 `hex_42_*` FRAME+SVG `<polygon>` 按原 index 归位，旧矩形 `fills=[]`；截图 `battle_after.png`，三批 `failed=0` |
| E40 | 弹窗/卡片面板可见但图标、关闭 X、招募立绘、胜负背景全部消失；重新 `upload_images` 仍不显示 | 生成脚本把 arts 放在 layer0、面板矩形/描边放 layer1，图片被后插入的渐变卡面盖住；素材链本身已成功。另：结算页全屏背景图必须留在最底层，不能与前移的图标一起提到面板上方 | R9.5/R9.6/R9.7 | 首轮 `v2_*.png` 与修正后 `v3_*.png` 对比；29 个前景图片节点 `M(node,overlay,firstTextIndex)`，2 个全屏背景图保持 index=1；11 张弹窗截图逐一目视通过 |

| E41 | 弹窗容器带填充色：创建 `overlay:*` 时给容器自身设置填充，与内部遮罩叠加变深、盖住底层界面 | 把"遮罩/面板底色"错误加在容器自身而非内部层；缺少"创建时容器 `fills:[]`"的明确门禁 | R5.4 / 母规范 §3.4 | 2026-12-18 移除全部弹窗容器填充色并固化为创建门禁；Ardot 走查：每个 `overlay:*` 自身 `fills:[]`，遮罩/面板色只在内部层 |
| E42 | 底栏蓝色背景条在高屏/异形刘海机悬空留缝、与按钮错位，基准机正常 | `nodeRect` 顶层 `vertical=MAX` 走 `anchorAxis(MAX)`，靠 `designY=rawY−runtimeSafePx` 与 `designH=dh` 的算术巧合贴底；当 k 由屏宽决定（高屏）时 `designH>2796−runtimeSafePx`，MAX 锚定把父框顶停错位置。非 spec 缺字段（bottomNav 本就带 MAX） | R1.7 / R1.8 / R6.5 | 2026-12-19：顶层 MAX 节点 y 直接取 `f.y+f.h−h` 贴内容画布底（与刘海/k/内容区高解耦），local 子节点仍走 anchorAxis；430×873/932/393×852/375×724/430×1000 全机型 `specBg.bottom==内容底`，基准机零回归；`test-spec-safearea-layers` 新增 E35 断言。图鉴 `img:codexBg`(h1700→1533/SCALE→STRETCH) 与 `frame:codexUnits`(MIN→STRETCH) 取数源同步重导，见元素映射文档 §25 |
| E43 | 部署槽位等级文字恒显 "Lv.1"、卡框品质恒为 gray，与运行时数据不同步 | 把 Ardot 设计稿的**静态占位**当运行时数据用：`content: p.Level || slot.levelText || 'Lv.1'`（`p.Level` 是占位 "Lv.1" 恒 truthy、`slot.levelText` 字段根本不存在，真实字段是 `slot.level`）；`q = variantQ || slot.quality`（变体 `Quality=gray`→1 恒 truthy，覆盖运行时 `slot.quality`）。图鉴卡分支用运行时 `unit.level/unit.quality` 是正确参照。另硬编码 `stroke:'#000000'` 与 Ardot `txt:level` 无描边不符 | §5.2 / R0（设计稿静态占位≠运行时数据） | 2026-12-19：等级改 `slot.level===undefined ? p.Level : (slot.level>0?'Lv.'+slot.level:'Lv.0')`（主路径+fallback），描边交回 spec；品质改 `slot.quality || variantQ || 1`；`test-deploy-art-assets` 新增测试6 六条断言，全套 110/110。见元素映射文档 §26 |
| E44 | 矮宽屏机（k 由高度决定、内容画布宽 cw<物理屏宽 sw）底栏背景条左右留黑边，未贴物理屏边 | `bg:nav` 在 Ardot 是 `STRETCH/MAX`（左右拉伸+底部固定），但 `nodeRect` 的 STRETCH 只拉到**内容画布宽 cw**；当 k 由高度决定时内容画布居中、两侧留边，背景只铺内容画布宽。另 `bind:bottomNav` 父框快照旧值 `horizontal=SCALE` 未随 Ardot 的 STRETCH 同步 | R1.7 / R1.8（chrome 贴边）/ R6.5（事实源同步） | 2026-12-19：① 4 份 spec + 1 快照的 `bind:bottomNav.horizontal` SCALE→STRETCH 对齐 Ardot；② `renderStructure` 对 `b.path==='bottomNav' && node.name==='bg:nav'` 强制 `x=0,w=rs.screenWidth`（贴物理屏边，div/按钮仍相对父框居中），与 E42 垂直贴底同理，基准机 cw==sw 零回归。`test-spec-safearea-layers` chrome 块新增 430×700 机型 + E44 断言全绿。见元素映射文档 §27 |
| E45 | 矮宽屏机下图鉴满宽背景 `img:codexBg` / 标题条 `img:codexTitleBar` 左右留黑边，未贴物理屏边 | 两节点在 Ardot 都是 `x=0,w=画布宽1290` + 水平 STRETCH（满宽铺屏语义），spec 快照与事实源一致（数据层无误）。但它们是 statics，走 `renderStatics → drawNode → nodeRect`，STRETCH 只拉到**内容画布宽 cw**；E44 的贴物理屏边修复只在 `renderStructure`（底栏 bg:nav）内，未覆盖 statics 路径。k 由高度决定时内容画布居中留边，两侧各露约 42pt 黑边（430×700 实测 x=42.6、w=344.8） | R1.7 / 满宽 statics 贴边 / R6.5（事实源同步） | 2026-12-19：`drawNode` 对 statics 中满足「水平 STRETCH 且 x=0 且 w=画布设计宽」的**满宽节点**按物理屏宽重算 `x=0,w=rs.screenWidth`，与 E44 同理、基准机零回归；判据精准命中两节点，不误伤 `img:buildingBanner`（x=42 内缩 banner，仍按内容画布内对齐）。`test-spec-safearea-layers` 新增 E45 测试块，四机型断言贴边 + banner 不误伤，全绿。见元素映射文档 §28 |

> 新增错误时：在上表追加一行，并补一条自动化测试；无测试的规范视为未落地。

---

## 8. 验收清单（每次同步必过）

**导出阶段**
- [ ] **《代码元素 ↔ Ardot 元素对照表》已产出且状态为「已确认」（R3.6/母规范 §3.9）；未确认不得执行本次反代码/重导**
- [ ] `FLATTEN=1`，静态/绑定数量与上次一致或有说明
- [ ] json 与 js 同源同次生成
- [ ] 新字段（含 imageFit/imageTransform/**constraints**）两路径都已带出
- [ ] 连接器元素数据字典（§4.2）全部字段进 spec：`gradients`/`cornerRadii`/`lineHeight`/`imageExtras`/`meta` 三路径齐全（R4.5）
- [ ] `guide:*` 标注未进 spec
- [ ] **页面组件归属正确（R2.6/R2.7/E35）**：每个 Page 只保留本界面组件；布阵专属组件仅在 `0:1`；跨界面通用组件集中在主界面 `4:149`；其他 Page 无复制残留
- [ ] **安全区已编组置顶（R2.8/E35）**：每个 Page 有且仅有一个 `group:safeArea`，三枚 guide 在组内，组坐标 `(0,0)` 且与对应 `screen:*` 对齐，组位于该 Page 顶层最后一位；页内无散落 `guide:*`
- [ ] CENTER/MAX/STRETCH 节点已带 `constraints`，宽高比变化时锚定正确（R1.6）
- [ ] 安全区参数 `ARDOT_BASE.CONTENT_H == LOBBY_BASE.h`（873），k 分母用 873 非 932（R1.5/E18）
- [ ] 每个顶层节点带 `coordSpace=root` + `safeArea=content|full`，每个结构子节点带 `coordSpace=component` + `safeArea=local`（R1.7/E21）
- [ ] 以组件顶层为准分三类：`y<177` full 与 `vertical=MAX` 底部固定按 `safeAreaTop×scale` 动态减（浏览器 0 / 真机 177）；`y>=177` 非底部固定 content **固定减 177**（贴真实刘海，E28）；仅 local 子节点随父框、不二次判；`bind:bottomNav` 减后 `vertical=MAX` 天然贴底；`bg:nav`/`div:*` 在父框内贴底（R1.7/R6.5/E19/E23/E28）
- [ ] **顶端固定资源栏 `bind:topBar` 已按 Ardot 实时稿避让刘海：`y=177` / `safeArea=content` / `vertical=MIN`，归入 y>=177 内容分支、物理贴刘海下沿；`chrome-spec.json` 与 `ArdotChromeSpecData.js` 取数源一致，不得残留旧稿 `y=0/full`（E29）**

**渲染阶段**
- [ ] 几何/坐标来自 spec，无写死值
- [ ] fit 来自 `imageFit`；CROP 源区正确；alpha 显式传
- [ ] 渐变走 `gradients`、四角圆角走 `cornerRadii`，无 NaN/空白底板（R4.6/R4.7）
- [ ] 动态数值/三态/变体/选中态由运行时注入
- [ ] `bind:background`（y<177）按整屏矩形绘制，不套安全区/k（R1.7/E20）
- [ ] 命中框与渲染同源；`renderDeploy()` 传真实 `screenWidth/screenHeight/safeAreaTop` 给 `getDeployLayout()`，静态 `deployLayout(w,h,safeAreaTop)` 各调用点传真实刘海，命中走同一三类分流（E28）
- [ ] 图鉴可视框体来自 Ardot `units` FRAME：`spec.meta.codexFrame` 存在（29:1 x73 y1325 w1144 h1471），经 nodeRect E28+k+CENTER 适配；clip 用 `layout.codexFrame`（左右留白/上沿贴首行/底贴 `bg:nav` 顶），卡片网格与之对齐；无 codexFrame 旧 spec 回退同一底基准；`deployMaxScrollFromLayout` 共用同一 clip 底（E31/E32）
- [ ] **内容区底定位到 `bg:nav` 顶（R1.8/E32）**：`bgNavTop` 由 `nodeRect(bg:nav, bottomNav 父框).y` 求得（= `navTop + 24×k`，基准 797 / 375 机 708.14 / 浏览器 856），不写死；`scrollAreaBottom = Math.min(frameRect.y + frameRect.h, bgNavTop)`（回退分支与 `rowsFit` 同用 `bgNavTop`）；底栏自身仍 `vertical=MAX` 贴屏底、命中在最上层，不被覆盖层口径改变
- [ ] **静态图透明度按 spec（R1.9/E33）**：`drawNode` 图片分支显式传 `alpha = override.alpha ?? node.opacity×node.imageOpacity`（缺省各按 1），与 `renderStructure` 同源；不得省略 alpha 依赖 `ArtSystem` 全局默认 0.5；`buildingBanner`/`codexTitleBar` 等所有 statics 图片按 spec opacity 绘制（`test-spec-safearea-layers` E33 守护）
- [ ] 无提前 return 吞弹窗、无重复绘制
- [ ] **一界面一 Ardot Page（R5.4/E34）**：每个界面独占一个 Page 页签、页签内只放该界面的一个 `screen:*`；无多个界面堆进同一 Page；**弹窗归其触发界面所在 Page**，不得放独立"弹窗页"或别的界面 Page（建页接口缺失不得以堆页代替）
- [ ] 弹窗以 `overlay:*` 容器与对应 `screen:*` **平级**布置（所在 Page 根级），横向排列、彼此及与 screen 均不重叠、全部可见；**弹窗容器创建时未设置填充色**（`fills:[]` 透明，填充只在内部遮罩/面板层）、内部遮罩+面板完整（R5.4/E22/E26）
- [ ] 布阵页 4 个弹窗容器（unitDetail/synergyDetail/buildingDetail/replacePicker）齐全且与代码 `_drawDeployOverlays` 一一对应；每个容器内含实际界面内容（面板/信息区/列表/按钮），非空占位（E27）。招募面板无真实代码入口（招募走独立 `gacha` 页），**不得**建 overlay（E28）

**走查阶段（阻塞式，不过不提交）**
- [ ] 逐 Page 走查组件归属：页面顶层不出现其他界面的 `C_SectionTitle`/`C_SlotCard`/`C_SynergyCard`/`C_BuildingCard`/`C_CodexCard` 副本（R2.6/R2.8/E35）
- [ ] 逐 Page 走查安全区：`group:safeArea` 可见于页面最高图层、`x=0/y=0`、三枚 `guide:*` 均在组内；截图无散落安全区标注（R2.7/E35）
- [ ] 视觉对比：Ardot 截图 vs 真机截图（至少 430 基准 + 一个窄屏 375/320）
- [ ] 交互：所有按钮点击、弹窗、拖拽、滚动正常
- [ ] 五个界面底栏一致
- [ ] 自动化：`node --test tests/*.mjs` 相关项全绿

---

## 9. 素材链规范（防黑图）

- R9.1 图片进 Ardot 必须走正规链：`register_assets` → `curl PUT uploadUrl` → `upload_images`，拿到真实 `imageHash`。
- R9.2 **禁止**手工往 spec 写 imageHash 或复用未上传的 hash——会导致 Ardot 编辑态与代码都黑图。
- R9.3 导出后 `imageHash` 须在 `ArdotAssetHashMap.js` 有对应 ART key；缺失则渲染器回退程序化绘制（不崩，但无素材）。
- R9.4 替换素材后核对实际像素尺寸与清单声明一致，避免 cover 取源矩形越界露底。
- R9.5 **已直接写 `imageHash` 但编辑态不可见的节点必须走“重新上传并绑定”修复**：即使 `download_source_media` 能取到源图，也不能据此判定资源已加载。处理顺序固定为：① 从 `assets.json` 按素材 key 找到本地源图路径；② `register_assets` 获取 `uploadUrl` / `downloadUrl`；③ `curl -X PUT '<uploadUrl>' -H 'Content-Type: image/png' --data-binary '@<本地源图>'`；④ `upload_images` 把 `downloadUrl` 绑定回目标节点。只改 `opacity`/坐标/visible 不算修复。实例：2026-12-17 大厅 `img_icons_rank_01`（`42:3797`）节点数据与 hash 均正常，但 Ardot 编辑态空白；按本条重传 `assets/icons/rank_01.png` 并绑定后恢复正常。
- R9.6 `rebuild-screens.mjs` 等批量反向重建脚本直接写入 `imageHash` 只视为**几何占位**，不代表素材链完成。每次批量写入后必须按 R9.5 对所有新增 IMAGE 节点执行一遍“图片重绑”，未完成该步骤的页面不得进入验收。
- R9.7 **图片层序验收**：`register_assets → PUT → upload_images` 只保证资源可用，不保证图片可见。弹窗/卡面内图片节点必须排在**背景矩形/描边之后、文字之前**；全屏背景大图（如 `bg/result_win`/`bg/result_lose`）保持在遮罩之后、面板之前的最底层。批量生成脚本若把 arts 统一放在 layer0，必须在截图验收前用 `M(node,parent,index)` 重排前景图（保留相对顺序），不得用改透明度或删面板掩盖。见 §7 E40。
- R9.8 **R-IMG 新增图片元素强制门禁（对应母规范 §3.6）**：任何新增图片元素——`I()` 新建 IMAGE 填充节点、`C()` 复制带图节点、`U()` 写入 `imageHash`、**组件集新增变体的图片子层**、批量重建落地图片节点——必须在**创建当次操作批次内**立即走完 R9.1 上传链并核验 fills hash 为新值，禁止"先建空壳/先写 hash、之后统一补传"。组件集变体（如 `C_img_icons_rank` 的 Rank=1~8）每个变体的图片子层逐个绑定，用节点 ID 直接读写（并入组件集后 `组件ID;子层ID` 路径失效）。实例：2026-12-18 `C_img_icons_rank` 8 变体原先全指向 rank_01 的 hash，按本条对 Rank=2~8 逐个走上传链绑定 rank_02~08，8 个 hash 与本地 SHA1 一一对应。R9.5/R9.6 是**补救**，本条是**前置常态**，不得再等到"发现空白"才补传。

---

## 10. 参考：业界通用做法（本文规范的理论来源）

以下外部资料支撑上述规范，供深入学习（已核对与本项目适配）：

1. **Figma-to-Code Pipeline v2**（gist.github.com/cypok13）：`audit → extract → adapt → implement → visual QA → token verification`；强调"审计不通过不进代码""visual diff 阻塞式验收""不改写导出、只适配"。→ 对应本文 §3/§8。
2. **Measurements checklist — exact-copy parity**（github.com/dancingteeth）：逐节点核对 box model、auto-layout/constraints、padding 四边、描边、fills（含 `scaleMode`/`imageTransform`）、effects、字体、渐变、图片 intrinsic size。→ 对应本文 §4/§8。
3. **Figma 转代码完整工作流**（codia.ai / figma china）：Auto Layout→Flexbox、Variables→设计 Token、组件变体→代码变体、生成代码只是"第一次实现"需 review。→ 对应本文 §2.3/R4。
4. **D2D Contract**（deanwong.com PDF）：设计侧命名/层级/变体契约，组件必须做成变体、属性组合要完整。→ 对应本文 §2。
5. **Design handoff checklist**（ui-designer.in / simplecreative.tw）：交付前状态齐全（default/hover/focus/disabled/loading/error/empty）、断点与约束说明、变量导出为 JSON。→ 对应本文 §5/§8。

> 本项目差异：目标是游戏内 Canvas 绘制（非 DOM/CSS），故 Auto Layout/Token 映射替换为"spec 字段 → 渲染器 + 适配系数"，但"契约化、阻塞验收、单一真相源"的原则完全一致。

---

## 附录 A：相关文件速查

| 用途 | 文件 |
|---|---|
| 导出器 | `tools/ardot-sync/export-ui-spec.mjs` |
| 快照 | `.playwright-cli/artcap/sync/routeA_4_20.jsonl` |
| 布阵 spec | `tools/ardot-sync/out/routeA/ui-spec.json` + `src/system/ArdotSpecData.js` |
| 共享 spec | `tools/ardot-sync/out/routeA/chrome-spec.json` + `src/system/ArdotChromeSpecData.js` |
| 元素对照表（布阵页） | `design/docs/ARDOT-ELEMENT-MAP-deploy_select.md`（模板见母规范 §3.9 / R3.6） |
| 渲染器 | `src/system/ArdotSpecRenderer.js` |
| 安全区 | `src/system/SafeArea.js` |
| 素材贴图 | `src/system/ArtSystem.js` / `ArtLayer.js` |
| 底栏适配 | `RenderSystem._drawLobbyNav` / `Layout.lobbyNavMetrics` |
| 相关测试 | `tests/test-spec-screen-adapt.mjs`（k）、`tests/test-spec-constraints.mjs`（约束锚定）、`tests/test-spec-safearea-layers.mjs`（坐标域分流/底栏贴底/背景整屏）、`tests/test-spec-image-adapt.mjs`、`tests/test-ardot-element-data.mjs`（元素数据字典：渐变/四角圆角/字段覆盖）、`test-deploy-*.mjs`、`test-lobby-*.mjs` |
