# 占地之王 · 战斗帧动画补齐（基准批 v4）

> **锁定日期**：2026-12-31　|　**前置**：`docs/art/基准批-v3/`（幼龙 8 方向逐帧动画）
> **一句话结论**：把「地块 · 建筑」的帧动画从基准批 v2 的单一张 `barracks_v2` 补齐到**全类型**：
> 地块 `tile_core_v2` 扩到 14 帧（翻开 + 易主 + 待机），新增 `building_fx_v2`（箭塔开火 + 产出呼吸），
> 以及 **48 张逐建筑基座图集** `bld_<key>_core_v2`（build 6f + hit 3f + destroy 6f）。
> 全部**程序化派生**（母版为 `assets/buildings/*.png` 静态图），**无 AI 生图、0 credits**。
>
> **v4.1（2026-12-31 晚）两处返工**：① 产出微光 / 箭塔开火在实机看不到 → 特效帧放大加亮到 8 帧并改 `lighter` 叠加；
> ② 翻格动画太平面 → 改为运行时 3D 石砖几何翻转（厚侧壁 + 压扁砖面 + 受光 + 阴影）。详见 §九。

---

## 一、范围与结论

| 项 | 内容 |
|---|---|
| 地块 | `tile_core_v2.png`：0-5 `tile_flip`（沿用 v2 原 6 帧）｜6-9 `tile_capture`（易主扫光）｜10-13 `tile_idle`（可翻格边缘微光呼吸） |
| 建筑基座 | `bld_<key>_core_v2.png` × 48：0-5 `build`（落子：悬空缩降 0.80→1.0 + 触地压扁 sx1.04/sy0.90 + 回弹 + 落点阴影与微尘）｜6-8 `hit`（明黄闪 + 后仰 + 裂纹 + 回位）｜9-14 `destroy`（棋子破碎：Voronoi 12 块碎块分离旋转 + 爆光 + 碎屑 + 余骸淡出） |
| 建筑附属 | `building_fx_v2.png`（v4.1 起 16 帧）：0-7 `fire`（箭塔开火爆光，8f/666ms clamp，爆心=帧中心）｜8-15 `produce`（产出微光，8f/666ms loop，锚点=帧中心）；均以 `lighter` 叠加 |
| 帧规格 | 12fps；4×4 图集、单帧 96×96、384×384；与既有地块/建筑图集同尺寸 |
| 建筑 key 清单（48） | `barracks_1..4`（4）、`barracks_unit_01..40`（40）、`tower`、`mine`、`hq_ally`、`hq_enemy`（4） |
| 旧资产 | `assets/units/anim/barracks_v2.png` 与 `AnimAtlasSystem.barracksAnimFrame` 已删除（其 9 帧为单 barracks 通用图，被逐建筑图集替代） |

### 为什么是 48 张而不是方案里的「4 类基座 + 徽标叠加」

`docs/art/占地之王-战斗表现优化方案.md` §3.8 原定「按 4 类基座出帧 + 40 张兵营徽标静态叠加」，
但实测 `assets/buildings/barracks_unit_01..40.png` 是**完整建筑图**（312²，与 `barracks_1..4` 同级），不是可叠加在基座上的透明徽标；
若用基座帧整图替换，受击/摧毁 300~720ms 内会出现「Lv4 兵营变成 Lv1 兵营 / 专属兵营变成通用兵营」的外观跳变。
因此改为**每个实际会被渲染的静态建筑 key 各出一张图集**，运行时按 `buildingArtKey()` 取，替换前后外观完全一致。

代价：磁盘 +1.98 MB（方案预算 0.4 MB），但包体 `assets/` = 15 MB 仍远低于 30 MB 上限；单张图集只在渲染到对应建筑时加载（同步 `ArtSystem` 取图缓存）。

---

## 二、产物清单

| 文件 | 帧数 | 单帧/图集 | 说明 |
|---|---|---|---|
| `assets/units/anim/tile_core_v2.png` | 14 | 96 / 384 | 6-9 capture（透明底扫光）、10-13 idle（透明底六边形边缘微光）；0-5 flip 仅保留兼容查表（运行时翻格已改为 3D 几何翻转，见 §九） |
| `assets/units/anim/building_fx_v2.png` | 16 | 96 / 384 | v4.1：0-7 fire（爆心=帧中心 (48,48)，聚气→全爆星芒→冲击环+火花→余焰+烟→散尽）、8-15 produce（光池呼吸 + 上升光尘，中心 (48,48)） |
| `docs/art/基准批-v4/flip3d_preview.png` | — | — | v4.1 翻格 3D 翻转 12 个进度截图（无头 Edge 实跑 `drawFlippingTile`） |
| `assets/units/anim/bld_<key>_core_v2.png` | 15 | 96 / 384 | 48 张：`barracks_1..4`、`barracks_unit_01..40`、`tower`、`mine`、`hq_ally`、`hq_enemy` |
| `docs/art/基准批-v4/atlases/*.json` | — | — | 50 份元数据（tile / fx / 48 建筑），含帧区间 `events`、锚点 `anchor` |
| `docs/art/基准批-v4/contact_sheet_v4.png` | — | — | tile 14 帧 + fx 8 帧 + 5 个代表建筑各 15 帧静态接触表 |
| `docs/art/基准批-v4/anim_overview_v4.png` | — | — | **一张图看全（静态分镜条）**：8 个动画片段逐帧横排（行=片段，列=帧序，带 f 编号与时长标注），约 938×1384 |
| `docs/art/基准批-v4/anim_overview_v4.gif` | — | — | **一张图看全（动图）**：9 段动画同屏同时播放、循环，576×764 / 60 帧 / 12fps / ≈0.5MB；每格标片段名 + 帧区间 + 单帧时长 |
| `docs/art/基准批-v4/preview_*.gif` | — | — | capture / idle / build / hit / destroy / tower_fire / produce 动态预览（2× 放大） |
| `docs/art/基准批-v4/build_tile_building_anim.py` | — | — | 生成脚本（可重复执行，确定性 seed） |
| `docs/art/基准批-v4/make_overview_v4.py` | — | — | 静态总览图脚本（读成图反推分镜条，可单独重跑） |
| `docs/art/基准批-v4/make_overview_gif_v4.py` | — | — | 总览动图脚本：声明本批 clip 清单，调用 `tools/anim_overview_gif.py` 拼成一张同时播放的 GIF |
| `tools/anim_overview_gif.py` | — | — | **公用总览动图工具**（后续每批复用）：clip 规格 → 网格动图，共享 128 色调色板 + `disposal=1` 压缩，主时间轴 12fps、周期取各段 lcm（上限 96 tick） |

建筑帧的**画布占比与静态图一致**：生成时对 312² 静态图直接 `resize(96)`（不裁边、不重排基线），
运行时 `_art(bld_key, x-36, y-36, 72, 72)` 与静态 `_art(static_key, x-36, y-36, 72, 72)` 完全同框，**替换无位移/缩放跳变**。

---

## 三、运行时接入

### 3.1 `src/system/AnimAtlasSystem.js`

| 导出 | 作用 |
|---|---|
| `TILE_CORE_KEY` / `TILE_FLIP_KEY`（同值） | `units/anim/tile_core_v2` |
| `BUILDING_FX_KEY` | `units/anim/building_fx_v2` |
| `tileFlipFrame(progress)` | 0→1 映射 0-5（第 3 帧换面），与旧行为一致 |
| `tileCaptureFrame(elapsedMs)` | 6-9，按 elapsed 取帧并 clamp，返回 `done` |
| `tileIdleFrame(tMs)` | 10-13 循环 |
| `buildingCoreKey(artKey)` | `'buildings/barracks_1'` → `'units/anim/bld_barracks_1_core_v2'` |
| `buildingCoreFrame(artKey, state, elapsedMs)` | `state ∈ build/hit/destroy` → `{key, frameIndex, crop, state, done}` |
| `buildingFxFrame(kind, elapsedMs)` | v4.1：`'fire'` 0-7 clamp（666ms）；`'produce'` 8-15 loop（666ms） |

### 3.2 `src/system/RenderSystem.js`

| 行为 | 触发/实现 | 参数 |
|---|---|---|
| 建筑 build 揭晓 | `drawFlippedTile` → `_drawBuildingRevealAnim(tile, artKey, x, ART_CY, 72)` | 翻格完成后建筑**首次被绘制**时记 `WeakMap` 时间戳；`resetUnitActors` 后前 30 帧内首次见到的建筑视为「开局已有」，不播；播放 500ms 内用 build 帧替代静态图 |
| 建筑 hit / destroy | `triggerBuildingAnim(x, y, buildingType, state, artKey)` → `_drawBuildingAnims` | `hurt` 300ms / `destroy` 720ms（后 40% 淡出）；按 `artKey` 取 `buildingCoreFrame` |
| 箭塔 fire | `TowerSystem` 开火 → `triggerBuildingAnim(..., 'arrow_tower', 'fire', 'buildings/tower')` | v4.1：666ms / 8 帧；**2.3×HEX_SIZE≈120px**、爆心落在塔尖 `y-0.98·HEX_SIZE`、`lighter` 叠加 |
| 产出微光 produce | `drawFlippedTile` 内金矿/兵营/**大本营**绘制后叠 `buildingFxFrame('produce', now)` | v4.1：8 帧循环、**1.9×HEX_SIZE 光池**落在建筑底座 `y+14`、alpha 0.92 + `lighter` 叠加 |
| 地块易主 capture | `drawFlippedTile` 记录 `tile.owner` 变化到 `WeakMap` | 334ms，alpha 0.85，叠在格子与建筑之上；首次见到只登记不播 |
| 可翻格待机 idle | `drawAdjacentTile` 末尾叠 `tileIdleFrame(Date.now())` | alpha 0.14（帧内边缘光 alpha 0.45~1.0 → 合成 ≤0.14） |

> 所有动画状态都在**渲染层私有结构**（`WeakMap` / `_buildingAnims` 队列），不写回 `tile` / `building` / `MarchGroup`，不改玩法数值与判定。
> `_animWarmup` 每帧在 `_renderScreenInner` 的游戏中分支递减。

### 3.3 `CombatSystem` / `TowerSystem`

- `CombatSystem` 摧毁 / 受击两处调用改为传入 `this.renderSystem.buildingArtKey(building.type, building.level, false, building.unitData?.unitId)`。
- `TowerSystem` 在 `addArrowEffect` 同帧触发 `fire`。
- `RenderSystem.buildingArtKey()` 与 `_artBuilding()` 同源（兵营有 unitId 取 `barracks_unit_XX`，否则 `barracks_<level>`；箭塔/金矿/主城各自 key）。

### 3.4 清单事实源链

`assets/PLACEHOLDER-MANIFEST.csv`：

- `AN-06` 改为 `tile_core_v2.png` 14 帧描述；
- `AN-07` 改为 `building_fx_v2.png`（旧 `barracks_v2.png` 移除）；
- 新增 `AN-11..AN-58`：48 张 `bld_<key>_core_v2.png`；
- 重新运行 `node tools/gen-art-manifest.mjs` → `src/system/ArtManifest.js`（373 条）。

---

## 四、体积

| 项 | 值 |
|---|---|
| 建筑图集 48 张 | 2288.3 KB（平均 47.7 KB/张；碎裂块图比原三段位移版大 ≈15%） |
| `building_fx_v2.png`（8→16 帧） | 9.3 KB |
| `tile_core_v2.png` | 12.7 KB |
| `assets/units/anim/` 合计 | 58 个文件 ≈ 2.4 MB（此前 10 张 ≈ 0.2 MB，净增 ≈ 2.2 MB） |
| `assets/` 分包 | ≈ 15 MB（主包 + 分包仍远低于 30 MB 上限） |

> 如果后续需要压包体：建筑图集可降到 128 色量化或只保留 `barracks_1..4 + tower + mine + hq_*`（8 张），
> `barracks_unit_XX` 回退静态图；当前保留全量以换取受击/摧毁外观零跳变。

---

## 五、复现与验证

```bash
python docs/art/基准批-v4/build_tile_building_anim.py     # 生成 50 张图集 + JSON + 接触表 + GIF
python docs/art/基准批-v4/make_overview_v4.py              # 重出 anim_overview_v4.png 静态总览图
python docs/art/基准批-v4/make_overview_gif_v4.py           # 重出 anim_overview_v4.gif 总览动图（也可由主脚本末尾自动调用）
node tools/gen-art-manifest.mjs                            # 重写 ArtManifest.js
node tests/test-tile-building-anim.mjs                     # 5 条守护测试
node tests/test-battle-unit-animation.mjs                  # 幼龙 8 方向 + 朝向回归（9 条）
node tests/check-imports.mjs
```

守护测试锁定：图集存在与 384²、帧区间（flip 0-5 / capture 6-9 / idle 10-13 / build 0-5 / hit 6-8 / destroy 9-14 / fire 0-3 / produce 4-7）、
`buildingCoreKey`、清单收录、RenderSystem 接入点、CombatSystem/TowerSystem 触发参数。

---

## 六、已知局限

1. **程序化派生而非逐帧手绘/AI 重绘**：build/hit/destroy 由母版静态图的分块变形（Voronoi 碎裂）、遮罩、闪光与粒子派生，剪影变化幅度小于幼龙 v3 的逐帧绘制；如需更夸张的飞散，建议对 `destroy` 关键帧做一次人工精修或 AI 重绘。
2. **hit 为整图替换（300ms）**：受击瞬间以闪白 + 后仰的整图覆盖原建筑，300ms 后回正；若建筑带兵种专属图，图集与静态图同框，无跳变。
3. **crack 裂纹线条为程序绘制**：在 96 帧内是 1px 细线，46px 级显示下偏淡，属可后续加强项。
4. **produce 呼吸只接在金矿/兵营**：箭塔/主城不播；产出节奏未与 `goldBuffer` / `warriorBuffer` 精确锁相，仅常驻 333ms 呼吸。
5. **`hq_enemy` 图集已生成但当前战斗绘制 `_artBuilding` 恒传 `isEnemy=false`**：敌我主城在棋盘上均走 `hq_ally`（历史行为未改）；待后续需要分色时把 `isEnemy` 传入即可直接用现成图集。
6. **开局首 30 帧内翻格完成的建筑会跳过 build 动画**（warmup 窗口）；正常对局不可能 0.5s 内翻格，仅影响极端自动化脚本。

---

## 七、总览动图约定（后续每批沿用）

- 每批动画交付**一张图**：`docs/art/基准批-<批号>/anim_overview_<批号>.gif`，把本批所有动画片段放进同一张网格图里**同时播放、循环**；每格下方标「片段名 + 帧区间 + 单帧时长」。
- 同一批另有一张静态分镜条 `anim_overview_<批号>.png`（逐帧横排、带 f 编号），用于逐帧比对关键帧细节；两张图数据源相同（同一份 clip 清单）。
- 生成方式：写一个 20 行的 `make_overview_gif_<批号>.py` 声明 clip 清单（`label/key/start/count/ms/loop`），调用 `tools/anim_overview_gif.py:make_overview_gif()`；主生成脚本末尾自动调用它。
- 压缩要点：GIF 帧必须转 P 模式并用**同一调色板**量化（`dither=NONE`），配 `optimize=True, disposal=1`；否则每帧独立调色板会让 60 帧动图涨到 3~5MB（同尺寸实测 492KB vs 5144KB）。
- 总时长上限：主时间轴 12fps，`loop=True` 的片段循环播放、`loop=False` 的片段播完停末帧（对应游戏内 clamp 语义）；总 tick 取各段周期的最小公倍数，超过 96 tick 时退回最长片段周期（会有轻微接缝，此时应微调各段 `ms` 使周期成倍数关系）。

---

## 九、v4.1 返工（两项用户反馈）

### 9.1 「产出微光和箭塔开火效果看不到」

**根因（都不是没触发，是画出来了看不见）**：

| 特效 | 旧做法 | 为什么看不见 |
|---|---|---|
| 箭塔开火 | `building_fx_v2` fire 4 帧（96 格内亮核仅 12~30px、整帧平均 alpha 11/255），按 72px 画在塔顶、`source-over` 叠在**金色塔顶**上，仅 333ms | 黄色爆光叠黄色塔顶无对比；亮核经 0.75 缩放后 ≈9px，两帧（166ms）就过去 |
| 产出微光 | produce 4 帧（96 格内峰值 alpha 0.23），渲染再 `alpha 0.5`、框在 72px 建筑框内 | 合成峰值 ≈0.12，且落在金色建筑本体上，石砖上几乎为零 → 实机不可见 |

**修法**：

1. **资产层**（`build_tile_building_anim.py`）：`fire` / `produce` 各扩到 8 帧（666ms），爆心/光池统一改为**帧中心 (48,48)** 方便渲染端自由放大定位。
   - fire：0 聚气 → 1 起爆 → 2 全爆（白热核 15px、光晕半径 44、10 道星芒）→ 3 冲击环+12 颗火花 → 4 衰减 → 5 余焰+烟 → 6 烟淡 → 7 散尽；峰值 alpha 255、全帧平均 alpha 峰值 38（旧 11）。
   - produce：半径 34×11 的琥珀色光池呼吸（峰值 alpha 0.56）+ 4 粒上升光尘。
2. **渲染层**：两处都改 `ctx.globalCompositeOperation = 'lighter'`（加色发光，叠在石砖/塔身上才亮得起来）；
   - 开火尺寸 72 → **2.3×HEX_SIZE ≈120px**，爆心对准塔尖 `a.y - 0.98·HEX_SIZE`，时长 666ms 与 8 帧对齐；
   - 产出微光尺寸 40 → **1.9×HEX_SIZE ≈99px**、落点从建筑框中心改到建筑底座 `y + 14`、alpha 0.5 → 0.92，覆盖金矿 / 兵营 / **大本营**（此前漏了大本营，它同样产金）。

验证：`docs/art/基准批-v4/preview_tower_fire.gif`、`preview_produce.gif` 及离线 `lighter` 合成模拟（见 `anim_overview_v4.gif` 对应两格）。

### 9.2 「地块翻转的动画有点平面不够立体」

**根因**：旧 `drawFlippingTile` 把格子当纸片做 `scale(1, cos)` 压扁 + 换色，加 `tileFlipFrame` 静态图集帧 28% 透明垫底；
图集的 6 帧其实是**同一块石砖的 6 张近似静态图**（只有第 3 帧加金边），没有任何厚度/受光变化，所以观感 = 一张平面六边形在上下收缩。

**修法**：`RenderSystem.drawFlippingTile` 重写为**运行时 3D 石砖翻转**（不改 `tile.isFlipping` 数据语义，换面时机仍在 progress=0.5）：

| 立体层 | 做法 |
|---|---|
| 绕水平轴翻转 | θ = 缓动进度 × π；面投影 `y' = y·cosθ`，过零换面；六边形顶点逐点投影（与 `drawHexShape` 同一套顶点公式） |
| 厚度侧壁 | 石砖厚度 `TH = 0.36·HEX_SIZE`（≈19px，贴近 `hex_bright` 邻居的侧面厚度）；顶/底面投影错开 `TH·|sinθ|`，先铺侧壁（横向受光渐变 `#637992→#28364a` + 暗描边）再压可见面 |
| 内容跟着砖面转 | `clip(投影六边形)` 后在 `scale(1, |cosθ|)` 的坐标系里画砖面内容：背面=暗石砖 `hex_bright`(alpha 0.62)，正面=阵营色 + 石砖 + 染色 + 建筑剪影 + 揭晓扫光；内容保持正立（翻出的是一张新面，不是把旧面倒挂） |
| 受光 / 高光 | 面越侧立越暗（叠 `rgba(9,14,24, 0.06+0.4·sinθ)`），棱边高光随 `sinθ` 亮起（`rgba(255,244,214, 0.5·sinθ)`） |
| 离地 / 近大远小 | 中段上抬 `0.3·HEX_SIZE·sinθ`、放大 `1+0.1·sinθ`；落地阴影同步缩小变淡 |

不再使用 `tileFlipFrame` 图集帧（`AnimAtlasSystem.tileFlipFrame` 与图集 0-5 帧保留兼容，测试仍断言其区间）。
验证截图：`docs/art/基准批-v4/flip3d_preview.png`（无头 Edge 真跑 `drawFlippingTile` 的 12 个进度帧）。

### 9.3 守护测试与文档

- `tests/test-tile-building-anim.mjs`：帧区间改为 fire 0-7 / produce 8-15；新增 10 条断言——produce 覆盖大本营、两处 `lighter`、`HEX_SIZE*1.9` / `2.3` 放大、fire 666ms；翻格 3D 断言（`cos(theta)`/`|sin(theta)|`/`thProj`/`scale(1, flatC)`/侧壁渐变/棱边高光/不再用 `tileFlipFrame`）。
- `assets/PLACEHOLDER-MANIFEST.csv` 的 `AN-06`/`AN-07` 描述同步并重生成 `src/system/ArtManifest.js`；总览分镜条与总览动图的 fx 帧区间、翻格说明同步。

---

## 十、v4.2 返工（两项用户反馈）

### 10.1 产出微光改为「金矿每次产出波触发一次」

**旧做法**（v4.1）：`RenderSystem.drawFlippedTile` 里对所有 `gold_mine / barracks / headquarters` **常驻**每帧叠 `buildingFxFrame('produce', now)`，于是所有正在产出的建筑底座永远亮着一个光池。
用户要求：只在金矿**每次产出一波金币的瞬间**播一次，其他产出建筑不播。

**改法（事件化，不再常驻）**：

| 层 | 改动 |
|---|---|
| `EconomySystem`（事件源） | 新增静态队列 `EconomySystem.goldPulses` + `takeGoldPulses()`；`goldBuffer += goldRate*dt` 满 1 扣 1 的那一刻，**仅 `building.type === 'gold_mine'`** 推入 `{ tile, building }`（队列上限 32 防泄漏）；开局由 `Game` 清空 |
| `Game`（接线） | `EconomySystem.update(...)` 之后立即 `for (const p of EconomySystem.takeGoldPulses())` → `hexToPixel(tile)` → `renderSystem.triggerBuildingAnim(x, y, 'gold_mine', 'produce', buildingArtKey(...))` |
| `RenderSystem` | `drawFlippedTile` 里整段常驻 produce 绘制**删除**；`triggerBuildingAnim` 新增 `'produce'` 状态（与 fire 同为 666ms）；`_drawBuildingAnims` 增 `isProduce` 分支：`buildingFxFrame('produce', elapsed)`、`ps = 1.8×HEX_SIZE≈94px`、落点 `y+14`、`lighter` 叠加、`alpha = 0.95 × 包络`（80ms 淡入 / 180ms 淡出）——8 帧 666ms 播完即从队列移除，回到不亮 |

节奏：金矿 `goldRate` 0.4–1.2 个/秒 → 约 0.8–2.5s 一波，一波一闪光；兵营出兵、大本营都不再亮。
验证：`produce_wave_preview.gif`（30 帧 / 2.5s，按 Lv1 金矿 0.4/s 演示，离线复刻同一包络与叠加）。

### 10.2 箭塔开火特效缩小

`_drawBuildingAnims` 的 fire 尺寸 `HEX_SIZE * 2.3 ≈ 120px` → **`HEX_SIZE * 1.5 ≈ 78px`**（爆心仍是塔尖 `a.y - 0.98·HEX_SIZE`）。
依据：图集 fire 峰值冲击环占帧宽 91/96，2.3× 时环 ≈114px，已超过格子宽（√3·52≈90px）溢到邻格；1.5× 时环 ≈74px，略大于 72px 塔身、刚好收在格内。
验证：`fire_size_preview.png`（旧 120px / 新 78px 在箭塔上逐帧对比，离线按 `lighter` 加色复刻）。

### 10.3 守护测试

`tests/test-tile-building-anim.mjs`：
- 断言常驻 produce 已从 `drawFlippedTile` 移除、不再有「金矿/兵营/大本营」三选一条件；
- `triggerBuildingAnim` 支持 `'produce'`；`_drawBuildingAnims` 有 `isProduce` 分支、`lighter`、`HEX_SIZE * 1.8`、`HEX_SIZE * 1.5`（并断言 `2.3` 已废弃）、`isFire || isProduce ? 666 : 300`；
- 新增行为测试「v4.2 产出微光 = 金矿每产出一波金币触发一次」：跑 1.05s（rate 1/s）只有金矿产 1 条事件、同速大本营 0 条、`takeGoldPulses()` 后清空，并校验 `Game` 在 `EconomySystem.update` 之后取队列、开局清空。

---

## 十一、v4.3 返工（翻格厚度与静止石砖统一）

### 11.1 问题

用户反馈「地块反面动画的厚度和当前的表现厚度不一致」。实测两边确实差一截，且翻面时朝向还会翻：

| 项 | 静止石砖 `hex_bright`（`solidBoardPlacement` 贴入） | v4.1 翻转动画 |
|---|---|---|
| 侧壁厚度 | 贴图 312² 中顶面下沿 y≈205 → 砖底 y≈291 = **86px**，按 `drawH = cellH/0.635×1.02` 换算到屏幕 = **32.6px（≈0.625·HEX_SIZE）** | `TH = 0.36·HEX_SIZE ≈ 18.7px`，且 `thProj = TH·sinθ`：进度 0 时**厚度为 0**、中段最深也只有 18.7px |
| 侧壁朝向 | 恒在可见面**下方**（受光在上） | 前半段在下、**后半段（翻出正面）跑到可见面上方**，落定瞬间又跳回下方 |

即：翻转时石砖「忽薄忽厚、忽长在下面忽长在上面」，和旁边静止石砖不是同一块砖。

### 11.2 改法（`RenderSystem.js`）

1. **厚度同源推导**（模块级常量，紧跟 `SOLID_BOARD_FACE_*`）：
   ```js
   const SOLID_BOARD_SIDE_SPRITE_PX = 86;   // hex_bright 312² 里侧壁实测高度
   const SOLID_BOARD_SIDE_H = (2 * HEX_SIZE * HEX_FLATTEN / SOLID_BOARD_FACE_H_RATIO)
     * SOLID_BOARD_FACE_OVERSCAN * (SOLID_BOARD_SIDE_SPRITE_PX / 312);   // ≈32.6px
   ```
   改 `HEX_SIZE` / 石砖贴图 / 顶面占比常量时，厚度自动跟随，不与静止石砖漂移。
2. `drawFlippingTile`：`TH = SOLID_BOARD_SIDE_H`、`thProj = TH`（**全程恒定**，不再乘 `sinθ`）。
3. **可见面恒在上、厚度带恒在下**：`visDy = 0`、`bandDy = thProj`（去掉 `front ? ... : ...` 的上下互换）。
   换面时机仍在 `progress = 0.5`；起步/落定时轮廓与静止石砖完全同形（顶面六边形 + 下方 32.6px 侧壁），无跳变。

### 11.3 验证

- `flip3d_preview.png`（`make_flip3d_preview.py` 重生成）：左起「静止石砖参照」+ 8 个进度采样 × 上排 v4.1 旧 / 下排 v4.3 新。可见旧版 p=0.04 只有薄边、p≥0.62 侧壁跑到面上方；新版全程 32.6px 且始终在下，p=0.04 与静止石砖轮廓一致。
- `tests/test-tile-building-anim.mjs` 增 9 条断言：`SOLID_BOARD_SIDE_SPRITE_PX = 86`、`SOLID_BOARD_SIDE_H` 比例公式、`const TH = SOLID_BOARD_SIDE_H`、`const thProj = TH`、无 `TH * sinT`、`const visDy = 0`、`const bandDy = thProj`、旧版上下互换表达式已移除。
- `anim_overview_all.png` 里翻转分镜与说明同步（改用新的厚度对比图）。

---

## 十二、v4.4 返工（翻格厚度 = 静止石砖底座真实轮廓）

### 12.1 为什么 v4.3 还是薄（两层原因）

**① 关键 bug：v4.3 的厚度带在实机里根本没画出来。**
`HEX_SIZE` 是 `src/config.js` 里的 `export let`，要等 `ConfigLoader.init()` → `syncConfigToStatics()` 之后才有值（`src/game/Game.js:2937`）。
v4.3 把厚度常量放在**模块顶层** `const SOLID_BOARD_SIDE_H = (2*HEX_SIZE*...)`，模块加载时 `HEX_SIZE` 是 `undefined` → 常量 = `NaN`
→ `thProj = NaN` → `if (thProj > 0.5)` 恒为 false → 侧壁厚度带整条被跳过。所以实机看到的是「没有厚度」而不是「薄一点」。
（离线预览脚本用数字硬算，没暴露这个 bug。已用无头 Edge 实跑真 `RenderSystem.drawFlippingTile` 复现并修复。）

**② 几何本身也偏薄。**
v4.3 把厚度带设成「平移一个等厚六边形」，高 `SOLID_BOARD_SIDE_H ≈ 32.5px`。但那是**中列**（底尖）的侧壁高度；
`hex_bright` 贴图（312²，顶面中心 (156,107)）的底座左右下角在 (35,244)/(277,244)，即两侧下移 **137px**（屏幕 51.9px），
底尖 (156,290) 下移 **183px**（屏幕 69.3px，比顶面底尖 99px 多 84px = 32.5px）。
所以静止石砖两侧有 51.9px 厚的底座，而平移六边形全程只有 32.5px —— 两侧看起来就是薄了一截。

### 12.2 改法（`RenderSystem.js`）

1. 模块顶层**只放贴图像素常量与纯比例**，屏幕换算全部收进 `solidBoardMetrics()`（运行时按当前 HEX_SIZE 算）：
   ```js
   const SOLID_BOARD_SIDE_SPRITE_PX = 84;   // 顶面底尖 206 → 砖底 290
   const SOLID_BOARD_SPRITE_PX = 312;
   const SOLID_BOARD_BASE_CORNER_PX = 137;  // 中心 → 底座左右下角 (35,244)/(277,244)
   const SOLID_BOARD_BASE_TIP_PX = 183;     // 中心 → 底座底尖 (156,290) = 顶面底尖 99 + 侧壁 84
   function solidBoardMetrics() {
     const drawW = (Math.sqrt(3)*HEX_SIZE / SOLID_BOARD_FACE_W_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
     const drawH = (2*HEX_SIZE*HEX_FLATTEN / SOLID_BOARD_FACE_H_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
     return { drawW, drawH,
       sideH: drawH * (84/312), baseCornerY: drawH * (137/312), baseTipY: drawH * (183/312) };
   }
   ```
   `solidBoardPlacement` 也改用 `solidBoardMetrics()` —— 静止石砖与翻格底座永远同一换算。
2. `drawFlippingTile` 删掉 `TH / thProj / bandDy`，改为**底座多边形**（函数内 `const board = solidBoardMetrics()`）：
   `(-halfW,0) → (0, faceTipY) → (halfW,0) → (halfW, board.baseCornerY) → (0, board.baseTipY) → (-halfW, board.baseCornerY)`，
   其中 `halfW = HEX_SIZE·cos30`（= 可见面左右尖）、`faceTipY = HEX_SIZE·HEX_FLATTEN·flatC`（压扁后的可见面下沿）。
   - `flatC = 1`（起步/落定）→ 多边形 = 底座轮廓，与静止石砖贴图完全同形，厚度两侧 51.9px / 中列 69.3px；
   - `flatC < 1`（翻面中）→ 可见面下沿上移，多出来的部分由同一渐变侧壁补齐，不会出现裂缝或突然变薄。
3. **侧壁配色改用 hex_bright 底座实测像素**：`#4b5b65 → #556570 → #4b5b65 → #39454f → #2b3740`
   （原 v4.1/#637992→#46596f→#28364a 偏亮偏蓝，轮廓对了颜色仍像另一块砖）。

### 12.3 验证

- `flip3d_live_check.png`：**无头 Edge 实跑真 `RenderSystem.drawFlippingTile`** 截图（静止石砖参照 + p=0.04/0.2/0.4/0.62/0.9）。
  放大对比 p=0.04 与静止参照：底座轮廓（左右竖边位置、底部斜边、底尖）与厚度一致，侧面色调一致。
  —— 这是发现 NaN bug 的验证方式（离线 Python 复刻会掩盖顶层常量失效）。
- `make_flip3d_preview.py` 重生成 `flip3d_preview.png`：上排旧 v4.3、下排新 v4.4，最左静止石砖参照（配色已同步）。
- `tests/test-tile-building-anim.mjs` 6/6：新增常量/换算/多边形/`!thProj` 断言，数值自洽校验
  （183 - 99 = 84 = SIDE_SPRITE_PX；137 > 84 即两侧更厚），并加**回归守护**：
  `!/^const \w+ = [^;\n]*HEX_SIZE/m.test(rsSrc)` —— 模块顶层不得用 HEX_SIZE 算常量（否则 NaN）。
  与幼龙、兵营、产出、确定性合计 24/24 通过。
- `anim_overview_all.png` 同步（图内翻转分镜即为新版对比图）。

---

## 十三、v4.5 返工（翻转立体感：底座随面收缩 + 立起增厚）

### 13.1 为什么还是「没有立体感」

v4.4 只把底座轮廓对齐了静止石砖（两侧 51.9px / 中列 69.3px），但**轮廓在整个翻转过程中是固定不变的**：
面按 |cosθ| 压扁到一条线时，底下仍挂着一块完整厚六边形底座 → 读起来是「平面六边形在上下缩放，
下面垫一块固定底座」，没有「砖掀起来立着翻过去」的体积变化。

### 13.2 改法（`RenderSystem.js` → `drawFlippingTile`）

| 项 | v4.4 | v4.5 |
|---|---|---|
| 底座左右下角 `baseCornerY` | 恒定 51.9px | `slabT + cornerExtra·flatC`（面压扁时 19.4px 的手绘透视多出量按 flatC 收掉） |
| 底座底尖 `baseTipY` | 恒定 69.3px | `slabT + faceTipY`（跟着压扁后的面下沿走） |
| 中列厚度 `slabT` | 恒定 `sideH`≈31.8px | `sideH × (1 + 0.62·sinθ)`：翻到中段立起来时增厚到 ≈52px（露出更多侧壁），落定回落 |
| 侧壁明暗 | 只有横向受光渐变 | 追加纵向渐变：上沿亮 `rgba(206,230,255,0.34·sinT)`、下沿沉 `rgba(4,9,16,0.46·sinT)`（读作立起来的砖侧面） |
| 抬升 / 放大 | `0.30·HEX` / `1+0.10·sinT` | `0.42·HEX`（≈22px）/ `1+0.15·sinT`（掀起来离开地面、靠近镜头） |

- `flatC = 1` 且 `sinT = 0`（起步/落定）时：`baseCornerY = 51.9`、`baseTipY = 69.3`、`slabT = 31.8`——
  与 v4.4 及静止石砖完全一致，衔接不跳。
- `flatC → 0`（中段换面）时：底座收成 `slabT` 厚的等厚矩形带（宽度 2·halfW≈90、高 ≈52px）——
  即「砖块立起来、只看得到侧面厚度」的侧影。

### 13.3 验证

- `flip3d_anim_preview.gif`：**无头 Edge 真跑 `RenderSystem.drawFlippingTile`** 逐帧（p=0→1 共 21 帧）合成，
  可见 0.3→0.45 面压扁、底座增厚、整砖上抬；0.5 立起为厚带；0.55 起新面展开并回弹。
- `flip3d_live_check.png`：同一真渲染的 10 采样静态图（含静止石砖参照）。
- `flip3d_preview.png`（`make_flip3d_preview.py` 重写为 v4.5）：上排 v4.4 固定底座 / 下排 v4.5，同 8 采样对比。
- `tests/test-tile-building-anim.mjs` 6/6：新增 v4.5 断言（slabT 增厚、cornerExtra 收缩、baseCornerY/baseTipY 公式、
  traceBase 用收缩后的值、纵向受光渐变、抬升 0.42/放大 1.15）。
- `anim_overview_all.png` 同步（内嵌对比图换成 v4.5）。

---

## 十四、v4.6 返工（翻转角度 + 帧数：真 3D 石板翻转 + 正弦缓动 0.75s / 45 帧）

### 14.1 为什么还是不对

用户反馈：「翻转的角度过小，帧数不够表现翻转的过程」。两条根因分别落在旧模型与旧时间轴上：

1. **角度看不出**：v4.5 的砖面投影只是 `flatC = |cosθ|` 的纵向压扁——砖面整段动画始终「正对镜头」，
   从不侧立也从不正对；底座永远挂在面下方随 flatC 收缩，读起来是「六边形在上下缩放 + 底下垫块厚底座」。
   棋盘本身就是 45° 俯视投影，按相机俯角 α = asin(HEX_FLATTEN) = 45° 严格算，绕水平轴转 θ 的砖面投影系数是
   `|sin(α-θ)| / sinα`：θ=45° 时砖面**正好侧对镜头**（只剩一条满厚侧壁）、θ=135° 时**新面正对镜头**（满高 1.41×）。
   旧模型从不经过这两个姿态，所以怎么调参数都「角度过小」。
2. **帧数不够**：`flipDuration=0.5s`（60fps 只 30 帧）配 easeInOutCubic：0~30% 进度只转 18°、70~100% 几乎不动，
   真正在转的只有约 10 帧（中间 1/3）。

### 14.2 改法

| 项 | v4.5 | v4.6 |
|---|---|---|
| 砖面投影 | `flatC = max(0.05, \|cosθ\|)`（只压扁） | 真 3D：世界坐标绕穿过砖体中心的水平轴转 θ，按俯角 α 投影；系数 `kFace = \|sin(θ-α)\|/sinα`（0=侧对镜头、1.41=正对镜头、1=静止） |
| 哪面朝镜头 | 按 `cosθ<0` 硬切 | 几何决定：`q=sin(θ-α)`，`q<0` 顶面（背面石砖）、`q>0` 底面（翻开面）；在侧对镜头（kFace=0）瞬间换面，无跳变 |
| 轮廓/厚度 | 手写底座多边形（slabT / cornerExtra / baseCornerY / baseTipY） | 顶面+底面 12 顶点**凸包**（`convexHull`）= 棱柱真实轮廓；砖厚 `slabH = sideH / cosα`（静止投影恰为贴图实测侧壁，与静止石砖零跳变） |
| 透视 | 无 | `m = camD/(camD + depth·sinθ)`，`camD = 5·HEX`；两端 sinθ=0 归 1，中段近大远小 |
| 抬升 / 放大 | 0.42·HEX / 1.15 | 0.5·HEX / 1.12（包络 sinθ） |
| 缓动 | 三次缓动 `4t³` / `1-(-2t+2)³/2` | 正弦 `p = (1-cos(π·progress))/2`，f(0.5)=0.5 保持随机格 roll 时机 |
| 时长 | 0.5s（30 帧） | **0.75s（45 帧）**，`config/game.json` `animation.flipDuration`；`config/game.js` 已重建 |
| 随机格翻转中 | 正面只在 roll 后可见 | 正面从约 1/3 进度起可见 → roll 前先画 `?` 剪影，结果揭晓不突兀 |

时间轴自洽（测试复算）：0.75s × 60fps = 45 帧里 15°~165° 的中间角度占 **28 帧**（旧 cubic 同 45 帧下只 20 帧）；
关键角：t=0 → 0°、t=0.34 → 45°（侧对镜头）、t=0.50 → 90°、t=0.66 → 135°（正对镜头满高）、t=1 → 180°。

### 14.3 验证（真渲染，不再离线复刻）

- `tools/capture-flip-frames.mjs`（新增）：playwright-core + 本机 Edge 打开 `preview/_flip_verify.html`，
  **实跑 `RenderSystem.drawFlippingTile`** 导出 45 帧 PNG（`preview/_flip_verify.html` 增补：逐帧 `mode=frames` /
  网格两种模式，带静止石砖虚线轮廓参照；常驻在 preview/ 下，不再作为临时文件被删）。
- `docs/art/基准批-v4/make_flip3d_preview.py`（重写）：不再离线复刻几何（v4.3 的 NaN 就是离线复刻掩盖的），
  只消费真渲染帧：合成 `flip3d_preview.png`（21 帧分镜 + t/θ 标注）与 `flip3d_anim_preview.gif`（45 帧 / 30ms）。
- 旧 v4.5 分镜留档 `flip3d_preview_v45.png`（对照用）。
- `tests/test-tile-building-anim.mjs` 7/7：v4.5 断言替换为 v4.6（投影系数、凸包、透视、正弦缓动、时长 0.75、
  中间角度帧数 ≥28 且多于旧 cubic、`convexHull` 行为）。
- `anim_overview_all.png` 已同步重生成（内嵌分镜换成 v4.6）。

---

## 十五、v4.7 返工（翻转方向反了：绕水平轴转 -θ，顶边抬起朝镜头翻）

### 15.1 现象与根因

用户反馈「翻转方向反了」。v4.6 的旋转是 `(Y,Z) → (Y·cosθ - Z·sinθ, Y·sinθ + Z·cosθ)`（绕 X 轴 +θ）：
**近边（屏幕下方、朝镜头一侧）抬起**，顶面法向越转越背离镜头 → 读作「砖被从下沿掀起来、向后/向上翻走」，
砖面在屏幕上是往上滑、侧壁在下方越长越高，和「翻开地块 = 砖朝自己翻过来」的直觉相反。

### 15.2 改法

只改旋转方向，时间轴 / 厚度 / 凸包 / 透视 / 抬升 / 缓动全部沿用 v4.6：

| 项 | v4.6 | v4.7 |
|---|---|---|
| 旋转 | 绕 X 轴 **+θ**：`q = sin(θ-α)`、`c = cos(θ-α)` | 绕 X 轴 **-θ**：`q = -sin(θ+α)`、`c = cos(θ+α)` |
| 运动 | 近边抬起 → 砖面朝远/上方翻走（侧壁在面下方） | **远/顶边抬起 → 砖面朝镜头翻过来（侧壁在面上方）** |
| 投影系数 `kFace = \|q\|/sinα` | θ=0→1.0、θ=45°→0（侧立换面）、θ=90°→1.0、θ=135°→1.41（新面正对）、θ=180°→1.0 | θ=0→1.0、θ=45°→**1.41（顶面正对镜头）**、θ=90°→1.0（立起）、θ=135°→0（侧立换面）、θ=180°→1.0 |
| 换面时刻 | θ=45° → progress≈1/3（早于随机格 roll 0.5，需要 `?` 剪影占位） | θ=135° → **progress≈2/3（晚于 roll 0.5）**，翻开面从一开始就是 roll 结果，`?` 分支实际不再触发（保留兜底） |
| 两端 | θ=0 顶面 = 静止石砖；θ=180° 底面 = `drawFlippedTile` 位置 | 不变（θ=0 与 ±π 两个方向投影完全相同，**零跳变**） |

方向自洽（测试数值复算）：θ=20° 时顶面远边屏幕 y 减小（抬起）、近边 y 增大（下沉）；近边底角净位移仍在地面之上，不穿地。

### 15.3 验证与产物（真渲染）

- `node tools/capture-flip-frames.mjs --n 45 --scale 2`（无头 Edge 实跑 `RenderSystem.drawFlippingTile`，45 帧）
- `python docs/art/基准批-v4/make_flip3d_preview.py` 重生成：
  - `flip3d_preview.png`（21 帧分镜；标题改为「v4.7 顶边抬起朝镜头翻」，标注 θ=45° 顶面正对、θ=135° 侧立换面）
  - `flip3d_anim_preview.gif`（45 帧 / 30ms）
- `tests/test-tile-building-anim.mjs` 7/7：新增 v4.7 断言（`q = -Math.sin(theta + alpha)`、旧 `theta - alpha` 已移除、
  远边抬起/近边下沉数值、两端落位、kFace 关键角、翻开面露出的 progress≈0.667 晚于 roll=0.5）。
- `docs/art/动画总览/anim_overview_all.png` 与两个 README 文案同步为 v4.7。

