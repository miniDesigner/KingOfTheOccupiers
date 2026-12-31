# 基准批 v5 · 其余兵种 8 方向帧动画（首个：unit_01 剑士 swordsman）

> 走查优化方案 `docs/art/占地之王-战斗表现优化方案.md` 的 **P1-B**：把幼龙（unit_38，基准批 v3）验证过的
> 「8 方向 × 6 帧 move + 6 帧 attack 逐帧精灵图」管线，推广到其余 39 个兵种。本批是第一个兵种 **unit_01 剑士**，
> 同时把**打包脚本**、**运行时查表**、**守护测试**、**真渲染校验页**全部泛化为「任意兵种」，后续兵种只差 AI 出图。

## 一、交付物

| 文件 | 说明 |
|---|---|
| `ai_raw/unit01_<DIR>_{move,attack}_sheet_v5*.png` | AI 生成 3×2 精灵图（2368×1728，纯绿幕 `#00FF00`，每张 6 格）。有效选择见下表 |
| `build_unit_anim_v5.py` | 泛化打包脚本：绿幕抠底 → 投影切 6 格 → 方向内统一缩放 → 基线 y=60 对齐 → 4×4 图集（12 帧/64×64/256²）→ 调色板量化；支持 `python build_unit_anim_v5.py [unitId]`，新兵种只需在 `UNITS` 里加 `SRC` 映射 |
| `atlases/unit01_<DIR>_core_v2.{png,json}` | 8 张图集 + 元数据（fps 12、anchor [32,60]、events{fx_frame 2, hit_frame 3, cancel_from 4, move_loop [6,12]}、unitId 1） |
| `../assets/units/anim/unit01_<DIR>_core_v2.png` | 运行时图集（8 张，PNG-8，约 140 KB） |
| `contact_sheet_unit01.png` | 目检接触表：8 方向 × 12 帧（f0–f5 attack / f6–f11 move） |
| `render_verify_unit01.png` | **真渲染**校验图：无头 Edge 打开 `preview/_unit_anim_verify.html` 实跑 `unitAnimFrame + RenderSystem._drawUnitSprite / drawMarchGroups`，8 方向 × 12 帧 + 完整行军管线 8 方向各 1 队 |
| `preview_8dir_move_unit01.gif` / `preview_8dir_attack_unit01.gif` | 8 方向循环目检 GIF（12fps，3× 放大，4×2 排列，由 `make_preview_gif_v5.py` 生成） |
| `anim_overview_unit01.gif` | 16 段同时播放的总览动图（左列 attack、右列 move） |
| `unit01_frames.json` | 每方向选用的源图、scale、字节数（备查） |

### 源图选用（ai_raw）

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

## 二、角色锁定（后续提示词复用）

Q 版金发剑士：约 2.5~3 头身，金色上扬短发、蓝眼睛、自信微笑、下巴一小撮金色胡须；暗红色围巾式兜帽披肩（领口堆叠）、
右肩金色小肩甲、内搭银灰锁子甲短袖、暗红色无袖上衣缀棕色斜挎皮带与金色方扣、腰间棕色腰带与棕色腰包、
小臂大号棕色皮护腕手套、灰蓝色长裤、棕色毛边翻折长靴；唯一一把银白宽刃短剑（金色十字护手、金色圆剑首）握在
画面右侧手。配色 #C0392B 暗红 / #D9A441 金黄 / #8B5A2B 棕 / #C8CDD4 银灰。

提示词分段与 v3 一致：【风格锚点】【视角铁律】【角色锁定】【武器铁律（最重要）】【朝向要求】【6 格姿态顺序】【帧间一致性】【画布与构图】【技术约束】。
两条实测教训：
1. **武器铁律**必须写明「每格只有一把剑、固定在同一只手（画面右侧），另一只手始终空手握拳，不能换手、不能少手」——
   AI 默认会在非持剑手多画一把剑或让剑在左右手之间跳；
2. 背面/斜背面方向（N / NE / NW）要特别注明「剑在画面右侧那只手」，否则极易左右手互换。

## 三、运行时接入（兵种泛化）

| 位置 | 改动 |
|---|---|
| `src/system/AnimAtlasSystem.js` | 新增 `unitDirKey(unitId, dir)` → `units/anim/unit<NN>_<DIR>_core_v2`（两位序号，unit01 / unit38）；新增 `ANIM_UNIT_IDS = [1, 38]`；`UNIT_DIR_KEY` 改为由 `unitDirKey(38, d)` 生成（保持导出兼容）；`unitAnimFrame` 由 `unitId !== 38` 改为 `!ANIM_UNIT_IDS.includes(unitId)`，按兵种取 key，**未出图兵种返回 `null`**，调用方自动回退静态 `unit_small_XX` |
| `src/system/RenderSystem.js` | 仅更新注释（帧动画分支本身与兵种无关：`unitAnimFrame(_unitId, dirOf(...), fighting?'attack':'move', t)`，有 `anim` 就 `_art(anim.key, ..., {crop, flipX})`） |
| `assets/PLACEHOLDER-MANIFEST.csv` | 新增 AN-59…AN-66（`units/anim/unit01_<DIR>_core_v2.png`，256×256，基准批-v5/atlases）→ `node tools/gen-art-manifest.mjs` → `src/system/ArtManifest.js`（381 条） |

## 四、守护测试

`tests/test-battle-unit-animation.mjs` 新增「基准批 v5：剑士 unit_01 8 方向独立图集接入，未出图兵种回退静态」：
- `ANIM_UNIT_IDS` 含 1 与 38；unit_01 的 8 方向 key 互不相同且形如 `units/anim/unit01_<DIR>_core_v2`，文件存在；
- 帧序时序：attack `tick%6`（0~5）、move `6+tick%6`（6~11，1000ms 回起点），非法方向回落 SE；
- `unitAnimFrame(2/40, ...)` 返回 `null`（未出图兵种回退静态，不能因为查表返回了不存在的 key 而白屏）；
- 所有 `ANIM_UNIT_IDS` 的 8 方向图集文件齐全（后续每加一个兵种自动纳入校验）。

`tests/test-battle-unit-animation.mjs` 10/10 通过。

## 五、真渲染校验（沿用 v4.6 教训：必须真跑 RenderSystem）

```bash
python preview-server.py                                   # 终端 A
node tools/capture-unit-anim.mjs --unit 1                  # 终端 B → docs/art/基准批-v5/render_verify_unit01.png
```

`preview/_unit_anim_verify.html` 实跑 `ConfigLoader.init() → RenderSystem`：
- 网格 8 方向 × 12 帧：`unitAnimFrame(1, d, state, t)` → `rs._drawUnitSprite({unitId:1, anim}, 1)`，96 格全部有图（`missing: []`）；
- 底部一行 8 队：构造 8 个方向的 `MarchGroup` 走完整 `rs.drawMarchGroups`，断言每队 `shot.anim.key` 分别是对应方向的
  `unit01_<DIR>_core_v2`（`marchAllAnim: true`）。注意需预置角色状态跳过 0.3s 出生弹入态（否则 `alpha≈0` 看不到行进本体）。

## 六、其余兵种接入步骤（每批 5 个）

1. 按 `config/deployables.json` 的 `units` 顺序确认序号 → 拿 `assets/units/unit_<NN>.png` 立绘，沿用 §二 提示词分段逐方向出 16 张 3×2 精灵图（8 方向 × move/attack）放进 `ai_raw/`；
2. 目检：每张恰好 6 格、单武器不换手不丢手、6 帧差异明显、朝向正确（建议 `python .workbuddy/peek_sheet.py` 式切分预览或用 `contact_sheet` 检查）；
3. 在 `build_unit_anim_v5.py` 的 `UNITS` 加该兵种 `SRC` → `python build_unit_anim_v5.py <NN>` → 检查 `contact_sheet_unit<NN>.png`；
4. `PLACEHOLDER-MANIFEST.csv` 追加 8 行（编号续 AN-67…）→ `node tools/gen-art-manifest.mjs`；
5. `AnimAtlasSystem.ANIM_UNIT_IDS` 加入序号；`python docs/art/基准批-v5/make_preview_gif_v5.py <NN>`；
6. `node tools/capture-unit-anim.mjs --unit <NN>` 真渲染校验；`node --test tests/test-battle-unit-animation.mjs`；
7. 更新 `docs/art/动画总览/make_overview_all.py` 的 `UNIT_SECTIONS` 与 `anim_overview_all.png`、本 README 与操作指引。
