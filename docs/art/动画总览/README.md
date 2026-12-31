# 动画总览（全量单图）

`anim_overview_all.png`：把目前已制作的全部动画逐帧排到**一张图**上，用于一眼验收节奏、帧序与观感。

- 生成：`python docs/art/动画总览/make_overview_all.py`
- 尺寸：1154×3795，40 段动画 / 237 帧，12fps

## 内容盘点

| 分区 | 来源图集 | 片段 | 帧区间 | 说明 |
|---|---|---|---|---|
| 一、兵种 · 幼龙 unit_38 | `unit38_{N,NE,E,SE,S,SW,W,NW}_core_v2.png`（64×64） | 攻击 attack / 振翅 move，8 方向 × 2 = 16 段 | attack f0–f5 · move f6–f11 | 8 张独立图集，不再镜像（基准批 v3） |
| 二、兵种 · 剑士 unit_01 | `unit01_{N,NE,E,SE,S,SW,W,NW}_core_v2.png`（64×64） | 攻击 attack / 移动 move，8 方向 × 2 = 16 段 | attack f0–f5 · move f6–f11 | 与幼龙同一管线（基准批 v5），8 张独立图集，攻方挥剑含剑气与火花帧 |
| 三、地块 · tile_core_v2 | `tile_core_v2.png`（96×96） | 翻开 flip / 易主 capture / 可翻微光 idle | flip f0–f5 · capture f6–f9 · idle f10–f13 | flip 为图集兼容帧，运行时走 3D 立体翻转；图内附 `flip3d_preview.png`（v4.7 真 3D 翻转：顶边抬起朝镜头翻 180°、45 帧/0.75s，21 帧分镜） |
| 四、建筑基座 · bld_*_core_v2 | `bld_barracks_1_core_v2.png`（96×96） | 建成 build / 受击 hit / 摧毁 destroy | build f0–f5 · hit f6–f8 · destroy f9–f14 | 48 个 key 共用同一套 15 帧，图内取 barracks_1 示例 |
| 五、特效 · building_fx_v2 | `building_fx_v2.png`（96×96） | 箭塔开火 fire / 产出微光 produce | fire f0–f7 · produce f8–f15 | 加色发光（lighter），fire clamp；produce 仅金矿每产 1 金币触发一次（一次性 666ms），兵营/大本营不播 |

细分批次的图另见：
- `docs/art/基准批-v3/anim_overview_v3.gif`（幼龙 16 段动图）
- `docs/art/基准批-v5/anim_overview_unit01.gif`（剑士 16 段动图）
- `docs/art/基准批-v4/anim_overview_v4.png` / `anim_overview_v4.gif`（地块 / 建筑 / 特效）

## 约定

- 新增一批动画后，把该批片段追加进本脚本的 `V4_GROUPS`（或新的分组），重跑本脚本，保证总览图始终是「全量一张图」。
- 新增兵种帧动画后，在 `UNIT_SECTIONS` 追加一行（标题、图集前缀、移动段中文名），并同步改头部「段/帧」计数。
- 左栏文字宽度固定：备注超过 `LBL_V - 16 = 246px`（13px 字号约 18 个汉字）会自动折行，折行最多 2 行；新写备注尽量控制在一行内。
