# 基准批 v5 · 40 兵种 8 方向帧动画（逐帧 unit_01 + 转盘程序化 unit_02~37/39/40）

> 走查优化方案 `docs/art/占地之王-战斗表现优化方案.md` 的 **P1-B**：把幼龙（unit_38，基准批 v3）验证过的
> 「8 方向 × 6 帧 move + 6 帧 attack 精灵图」管线推广到其余 39 个兵种，且运行时零改动。
> 两条管线并存：
> - **逐帧独立绘制**（先做）：`unit_01 剑士`（每个方向 move/attack 各 1 张 3×2 精灵图，共 16 张 AI 图）；
> - **转盘图 + 程序化 6 帧补间**（本轮，38 个兵种）：每兵种只出 2 张 4×2「8 方向转盘图」（turn 行进 / atk 攻击命中前一瞬），
>   由 `build_unit_turn_v5.py` 切格 → 抠底 → 12 帧姿态动画（位移/缩放/旋转/跨步错动）→ 4×4 图集。
>   38 兵种 × 2 = 76 张 AI 图，产出 304 张图集（每张与 v3/v5 逐帧完全同规格：256²、单帧 64×64、12 帧、anchor [32,60]、12fps）。

## 一、交付物总览

| 文件 | 说明 |
|---|---|
| `ai_raw/unit<NN>_{turn,atk}_sheet_v5*.png` | AI 生成 4 列 × 2 行转盘图（2368×1728，纯绿幕 `#00FF00`，每张 8 格 = 8 方向）；unit_01 仍是 16 张 3×2 逐帧精灵图。有效选择见 `unit<NN>_frames.json` 的 `turn`/`atk` 字段 |
| `build_unit_turn_v5.py` | **转盘程序化打包脚本**（unit_02~37/39/40）：绿幕抠底 → 投影切 8 格 → 评分选图 → 12 帧姿态动画 → 4×4 图集 → 调色板量化。用法 `python docs/art/基准批-v5/build_unit_turn_v5.py [unitId ...]`（无参处理全部已出图兵种；自动跳过 1、38） |
| `build_unit_anim_v5.py` | 逐帧打包脚本（unit_01）：绿幕抠底 → 投影切 6 格 → 4×4 图集 |
| `atlases/unit<NN>_<DIR>_core_v2.{png,json}` | 312 张图集 + 元数据（39 兵种 × 8 方向；unit_38 为 v3 在 `基准批-v3/atlases`）。JSON：fps 12、anchor [32,60]、events{fx_frame 2, hit_frame 3, cancel_from 4, move_loop [6,12]}、`unitId`、`pipeline: 'turnaround-procedural-v5'`、`turn`/`atk` 源图 |
| `assets/units/anim/unit<NN>_<DIR>_core_v2.png` | 运行时图集（40 兵种 × 8 方向 = 320 张，PNG-8，合计 3.27 MB，单张 7~21 KB） |
| `contact_sheet_unit<NN>.png` | 每兵种目检接触表：8 方向 × 12 帧（f0–f5 attack / f6–f11 move） |
| `unit<NN>_frames.json` | 每兵种选用的 turn/atk 源图、各方向 scale、图集字节数（备查） |
| `render_verify_unit<NN>.png` | **真渲染**校验图（抽查 unit_01/02/04/14/23/28/33/40）：无头 Edge 实跑 `unitAnimFrame + RenderSystem._drawUnitSprite / drawMarchGroups`，8 方向 × 12 帧 + 完整行军管线 8 方向各 1 队 |
| `preview_8dir_{move,attack}_unit01.gif`、`anim_overview_unit01.gif` | unit_01 的目检 GIF（`make_preview_gif_v5.py`） |

## 二、逐帧管线（unit_01 剑士，首个兵种）

### 2.1 源图选用（ai_raw）

| 方向 | move 源图 | attack 源图 | 说明 |
|---|---|---|---|
| N | `unit01_N_move_sheet_v5.png` | `unit01_N_attack_sheet_v5b.png` | 初版 N attack 双剑/丢手已弃用，v5b 背面仅右手持剑 |
| NE | `unit01_NE_move_sheet_v5d.png` | `unit01_NE_attack_sheet_v5.png` | v5 奔跑时剑左右手互换（剑会跳手），v5d 锁定「剑始终在画面右侧手」重出 |
| E | `unit01_E_move_sheet_v5.png` | `unit01_E_attack_sheet_v5.png` | 侧面偏 3/4（模型倾向），可用 |
| SE | `unit01_SE_move_sheet_v5c.png` | `unit01_SE_attack_sheet_v5.png` | v5/v5b 左手多一把剑已弃用；v5c 单剑 6 格 |
| S | `unit01_S_move_sheet_v5.png` | `unit01_S_attack_sheet_v5.png` | 朝向镜头偏 3/4（模型倾向），可用 |
| SW | `unit01_SW_move_sheet_v5.png` | `unit01_SW_attack_sheet_v5.png` | — |
| W | `unit01_W_move_sheet_v5.png` | `unit01_W_attack_sheet_v5.png` | 剑在左手：后摆帧在画面右侧、前摆帧在左侧，属手臂摆动非换手 |
| NW | `unit01_NW_move_sheet_v5.png` | `unit01_NW_attack_sheet_v5.png` | — |

弃用留档：`unit01_SE_move_sheet_v5.png`、`unit01_SE_move_sheet_v5b.png`、`unit01_N_attack_sheet_v5.png`。

### 2.2 角色锁定（提示词复用）

Q 版金发剑士：约 2.5~3 头身，金色上扬短发、蓝眼睛、自信微笑、下巴一小撮金色胡须；暗红色围巾式兜帽披肩（领口堆叠）、
右肩金色小肩甲、内搭银灰锁子甲短袖、暗红色无袖上衣缀棕色斜挎皮带与金色方扣、腰间棕色腰带与棕色腰包、
小臂大号棕色皮护腕手套、灰蓝色长裤、棕色毛边翻折长靴；唯一一把银白宽刃短剑（金色十字护手、金色圆剑首）握在
画面右侧手。配色 #C0392B 暗红 / #D9A441 金黄 / #8B5A2B 棕 / #C8CDD4 银灰。

提示词分段：【风格锚点】【视角铁律】【角色锁定】【武器铁律（最重要）】【朝向要求】【6 格姿态顺序】【帧间一致性】【画布与构图】【技术约束】。
两条实测教训：① **武器铁律**必须写明「每格只有一把剑、固定在同一只手，另一只手始终空手握拳，不换手、不少手」；
② 背面/斜背面方向（N / NE / NW）要特别注明持剑手在画面哪一侧，否则极易左右手互换。

## 三、转盘程序化管线（unit_02~37/39/40，38 个兵种）

每兵种 2 张图，提示词分段：
【风格】【角色锁定】【武器铁律 / 整体铁律】【动作】【画布】【8 格朝向顺序】【技术约束】。

- **格子顺序（行优先，`[TURN_ORDER]`）**：第 1 行 `S SW W NW`；第 2 行 `N NE E SE`
  （`S` 正面面对镜头；`W` 鼻尖朝左；`N` 正背面；`E` 鼻尖朝右）。
- **动作**：turn 图 = 行进/飞奔/施法姿态（8 格同姿态）；atk 图 = 攻击命中前一瞬（武器/光束/火焰指向所朝方向）。
- **武器铁律**（人形）：每格只有 1 件武器，固定同一只手，不换手、不重复、不消失，尖端指向该格所朝方向。
- **整体铁律**（载具/巨兽：33 蒸汽坦克、36 战象、37 凤凰、39 战争泰坦、40 古龙）：整只生物/载具连坐骑骑手为一个整体，不拆散、不画第二只。
- **画布**：4:3 均分 4 列 × 2 行，每格只画一个完整主体，居中、高度占格子 70~78%，四角留纯绿。
- **技术约束**：纯亮绿 `#00FF00` 平涂（无渐变/投影/光晕）；不画分割线、**白色格子边框线**、文字、水印；不做写实/像素风。

两条实测教训（已写进提示词）：
1. 必须加「两行第 1 格不能都是正面：第 1 行第 1 格是正面，第 2 行第 1 格必须是背面」——否则模型把两行第 1 格都画成正面；
2. 必须写「不画白色格子边框线」——AI 会画细白网格线，投影里整行/整列变成一条线导致切分 `rows=1`；
   切分时用投影掩码剔除「整行/整列前景覆盖 > 0.85」的线条（阈值 0.5 会误杀高个角色叠加形成的列）。

### 3.1 程序化动画（与 `build_unit_turn_v5.py` 一致）

1. `keyout_green`：`score = g - max(r,b)`，≥60 透明、≤10 不透明，半透明边去绿溢，`alpha < 12` 清零；
2. `split_turnaround`：投影切 2 行 × 4 列，`merge_bands(gap=45)` 合并手持物/飘带断开的小 band，像素数阈值 `> 8` 去噪；
3. `score_turnaround`：8 格齐全、bbox 高 ≥150 宽 ≥40、身高变异系数 ≤0.40；同分取文件名靠后者；`FORCE` 表可人工指定源图；
4. `crop_pose` → `foot_anchor`（底部 12% 行 alpha 质心 x + 底边 y）→ `make_layer`（预乘 RGBA，锚点对齐 `(64, 59)`，超采样 SS=2）；
5. `render_frame`：逆变换双线性采样 + 胯线以下 `stride` 错动 → 2×2 超采样均值降采样到 64×64；`touches_border` 触碰 2px 缓冲则 `s *= 0.93` 重试（最多 4 次）；
6. 12 帧姿态表（`MOVE_*` / `ATTACK`）：attack f0 预备 → f1 蓄力后拉 → f2 突刺峰值（`fx_frame`）→ f3 过冲（`hit_frame`）→ f4 收势（`cancel_from`）→ f5 回位；
   move f6–f11 弹跳 + 前倾 + 跨步错动循环。纵向位移按 `Y_SHIFT = 0.5` 折算，避免 S 方向脚底贴出格底触发缩放惩罚；
7. 输出：`img.quantize(colors=255, FASTOCTREE, dither=NONE)` → PNG-8。

### 3.2 `FORCE` 表（自动评分识别不了方向错位时人工覆盖）

| 兵种 | 姿态 | 选用源图 | 原因 |
|---|---|---|---|
| unit_14 priest | turn | `unit14_turn_sheet_v5b.png` | 初版 `v5` 第 2 行第 1 格是 W 侧面而非 N 正背面 |
| unit_17 crossbowman | atk | `unit17_atk_sheet_v5b.png`（`pick_source` 自动取，`v5` 带白色网格线且顺序错位） | 重绘图去掉了网格线并纠正朝向顺序 |

### 3.3 兵种清单（unit_02~37/39/40，均 2 张源图 + 8 张图集）

| 序号 | id | 名称 | 序号 | id | 名称 |
|---|---|---|---|---|---|
| 02 | archer | 弓箭手 | 22 | templar | 圣殿骑士 |
| 03 | spearman | 长枪兵 | 23 | chariot | 战车 |
| 04 | scout | 斥候 | 24 | beast_tamer | 驯兽师 |
| 05 | militia | 民兵 | 25 | mage | 法师 |
| 06 | slinger | 投石手 | 26 | paladin | 圣骑士 |
| 07 | apprentice | 学徒 | 27 | executioner | 刽子手 |
| 08 | shieldbearer | 盾卫 | 28 | battle_mage | 战斗法师 |
| 09 | knight | 骑士 | 29 | archmage | 大法师 |
| 10 | berserker | 狂战士 | 30 | crusader | 十字军 |
| 11 | skeleton | 骷髅兵 | 31 | necromancer | 死灵法师 |
| 12 | warrior | 战士 | 32 | vampire | 吸血鬼 |
| 13 | hunter | 猎人 | 33 | steam_tank | 蒸汽坦克 |
| 14 | priest | 牧师 | 34 | death_knight | 死亡骑士 |
| 15 | guardsman | 卫兵 | 35 | storm_mage | 风暴法师 |
| 16 | pirate | 海盗 | 36 | war_elephant | 战象 |
| 17 | crossbowman | 弩手 | 37 | phoenix | 凤凰 |
| 18 | ranger | 游侠 | 39 | war_titan | 战争泰坦 |
| 19 | pikeman | 长戟兵 | 40 | archdragon | 古龙 |
| 20 | marksman | 神射手 | | | |
| 21 | ice_mage | 冰法师 | | | |

（unit_01 swordsman 剑士 = 逐帧；unit_38 dragonling 幼龙 = 基准批 v3 逐帧。）

## 四、运行时接入

| 位置 | 改动 |
|---|---|
| `src/system/AnimAtlasSystem.js` | `unitDirKey(unitId, dir)` → `units/anim/unit<NN>_<DIR>_core_v2`；`ANIM_UNIT_IDS = Array.from({length:40},(_,i)=>i+1)`（**40 兵种全量接入**）；`unitAnimFrame` 对未列入兵种返回 `null` 回退静态 `unit_small_XX`，对 1..40 全部返回帧描述 |
| `src/system/RenderSystem.js` | 无改动（帧动画分支本身与兵种无关：`unitAnimFrame(_unitId, dirOf(...), fighting?'attack':'move', t)`，有 `anim` 就 `_art(anim.key, ..., {crop, flipX})`） |
| `assets/PLACEHOLDER-MANIFEST.csv` | 追加 AN-67…AN-370（unit_02~37/39/40 各 8 方向，共 304 行；256×256，`基准批-v5/atlases`）→ `node tools/gen-art-manifest.mjs` → `src/system/ArtManifest.js`（685 条） |

## 五、守护测试

`tests/test-battle-unit-animation.mjs`：**「基准批 v5：40 兵种 8 方向独立图集全量接入」**
- `ANIM_UNIT_IDS` 长度 40，含 1 与 38；
- unit_01 的 8 方向 key 互不相同且形如 `units/anim/unit01_<DIR>_core_v2`，文件存在；帧序时序 attack `tick%6`、move `6+tick%6`，非法方向回落 SE；
- 转盘兵种（抽 2/14/23/28/33/40）8 方向均有帧描述、key 形态一致、不 flipX；
- 所有 `ANIM_UNIT_IDS` 的 8 方向图集文件齐全且 key 互异（40 × 8 = 320 张）；1..40 不再返回 `null`。

`node --test tests/test-battle-unit-animation.mjs` 10/10 通过。

## 六、真渲染校验（沿用 v4.6 教训：必须真跑 RenderSystem）

```bash
python preview-server.py                                   # 终端 A
node tools/capture-unit-anim.mjs --unit 2                  # 终端 B → render_verify_unit02.png
```

`preview/_unit_anim_verify.html?unit=<NN>` 实跑 `ConfigLoader.init() → RenderSystem`：
- 网格 8 方向 × 12 帧：`unitAnimFrame(unitId, d, state, t)` → `rs._drawUnitSprite({unitId, anim}, 1)`，96 格全部有图；
- 底部一行 8 队：构造 8 个方向的 `MarchGroup` 走完整 `rs.drawMarchGroups`，断言每队 `shot.anim.key` 分别是对应方向的 `unit<NN>_<DIR>_core_v2`。

实测结果（2026-12-31）：unit 2 / 4 / 14 / 23 / 28 / 33 / 40 均为 `drawn: 96, missing: [], marchAllAnim: true`。

## 七、新增兵种接入步骤

1. 按 `config/deployables.json` 的 `units` 顺序确认序号，取 `assets/units/unit_<NN>.png` 立绘；
2. 用 §三 的转盘提示词出 2 张图（`unit<NN>_turn_sheet_v5.png` / `unit<NN>_atk_sheet_v5.png`）放进 `ai_raw/`；
3. `python docs/art/基准批-v5/build_unit_turn_v5.py <NN>` → 看 `contact_sheet_unit<NN>.png`；方向错位/重影则重出（`v5b`）并写 `FORCE`；
4. `assets/PLACEHOLDER-MANIFEST.csv` 追加 8 行 → `node tools/gen-art-manifest.mjs`；
5. `AnimAtlasSystem.ANIM_UNIT_IDS` 加入序号（若未含）；`python docs/art/动画总览/make_units_all_overview.py` 重生成总览；
6. `node tools/capture-unit-anim.mjs --unit <NN>` 真渲染校验；`node --test tests/test-battle-unit-animation.mjs`。
