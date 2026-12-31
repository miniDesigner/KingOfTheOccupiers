# 占地之王 · 战斗帧动画 基准批 v3 · 幼龙 unit_38 · 8 方向逐帧动画

> **锁定日期**：2026-12-31　|　**替代**：基准批 v2 的 `unit38_*_core_v2.png`（v2 保留不删，仅作历史对照）
> **一句话结论**：v3 的 12 帧是 **12 张独立绘制的姿势**（AI 逐帧生成），不再由同一张立绘做 1~3px 程序变形；**8 个方向各自独立出图**（N 真背面、E 纯侧面、S 正面，NW/W/SW 亦为独立出图、顶左上来光），运行时不再做水平镜像翻转。

---

## 一、v2 的问题（本次返工原因）

| 问题 | 证据 |
|---|---|
| 帧没有真姿态差异 | `build_baseline_v2.py` 的 `part_warp` 只做 `wing_dy ±1.5~3px`、`squash 0.92~1.05`；SE 图集第 6/7 帧（index 5、6）逐像素完全相同 |
| 8 方向不成立 | `DIR_CALIB` 用同一张图旋转/压扁：`NE` 由 `N` 旋转 32°、`S` 由同图左右对称翼区、`E` 只是把远侧翼 alpha 抹掉；出图里 `N` 实际是正面而非背面，`NE/E/SE/S` 全是「右前 3/4」 |
| 运行时还在加程序变形 | 旧代码在帧上再叠前冲位移、缩放 1.04、旋转 0.08rad，观感更像静态立绘在动 |
| 品红底色与翼膜撞色 | 翼膜本身为粉紫（#AB45AB 系），色度抠底会把翼膜挖出白洞 |

## 二、v3 生成方式

- **参考图**：`assets/units/unit_38.png`（母版立绘，身份/比例/配色唯一锚点）
- **单次产出**：1 张 `3 列 × 2 行 = 6 格` 精灵图（同一格内只变姿态），比逐帧单独出图一致性更好
- **底色**：纯绿幕 `#00FF00`（避开粉紫翼膜）
- **风格锚点**：逐字沿用 `docs/art/ART-STYLE.md` 与 `基准批-v2/基准批-AI辅助生成提示词包.md` 的四段式
- **视角**：45° 俯视 3/4，顶左上来光

### 每方向 2 套动作（各 6 帧，12fps）

| 序列 | 帧序 | 姿态 |
|---|---|---|
| `attack` 0~5 | 6 帧 = 500ms | ① 蓄力（后缩/张口吸气/光点）② 发力（前探/翼下拍）③ 扑击（伸到最前/前爪挥出/能量弹）④ 命中爆发（放射火花）⑤ 余势 ⑥ 收势 |
| `move` 6~11 | 6 帧 = 500ms | 翼尖最高 → 中高 → 水平 → 压到最低（身体上浮）→ 回弹中位 → 上扬高位（循环点） |

### 方向出图定义（屏幕坐标，+x 右 / +y 下）

| 方向 | 视角要求 | 出图文件 |
|---|---|---|
| `N` | 正背面：只见后脑、双角背面、背脊、尾巴朝镜头 | `unit38_N_move/attack_sheet_v3.png` |
| `NE` | 背向斜右上：后脑 + 右侧脸小半，头朝右上 | `unit38_NE_move/attack_sheet_v3.png` |
| `E` | 纯侧面：头朝正右、只见一只眼，尾朝正左 | `unit38_E_move/attack_sheet_v3c.png` |
| `SE` | 面向右下斜前 3/4（默认进攻朝向） | `unit38_SE_move/attack_sheet_v3.png` |
| `S` | 面向镜头正面：双眼对称、双翼左右对称 | `unit38_S_move/attack_sheet_v3b.png` |
| `SW` | 面向左下斜前 3/4：头朝左下、双眼可见 | `unit38_SW_move/attack_sheet_v3.png` |
| `W` | 纯侧面朝正左：只见一只眼、尾朝右 | `unit38_W_move/attack_sheet_v3.png` |
| `NW` | 背向斜左上：后脑 + 左侧脸小半，头朝左上 | `unit38_NW_move/attack_sheet_v3.png` |

> `E`、`S` 因首轮出现「3/4 脸 / 黑眼洞」，各重出过一次；`E` 最终用首轮侧面帧作参考图二次生成，才拿到严格侧面。
> `NW/W/SW`、`N move` 为 2026-12-31 第二轮补出：所有方向统一「顶左上来光」，故 `flipX` 全部取消。
> `N move` 因首版 6 帧除第 1 帧外包围盒高度完全相同（49/49/48/48/48，振翅振幅仅 5px，E/SE 为 14~16px）且循环点 11→6 面积 1096→1501 跳变，改用 `unit38_N_move_sheet_v3b.png` 重出，要求逐格翅膀高度单调变化。

## 三、打包管线（`build_unit38_anim_v3.py`）

1. **绿幕抠底**：`score = G - max(R,B)`；`score≥60` 全透明、`≤10` 全不透明，中间线性过渡；半透明边缘把 G 压回 `max(R,B)` 去绿溢（粉紫翼膜不受影响）。
2. **投影切帧**：alpha 投影找 2 行 × 3 列共 6 格，逐格裁出连通区域。
3. **方向内统一缩放**：同一方向 12 帧共用一个缩放系数（`CELL*0.94 / max(max_w, max_h)`），避免逐帧自适应缩放造成身体脉动。
4. **基线对齐**：水平按包围盒居中，底部贴 `y=60`（与 `anchor=[32,60]`、`groundContactY=60` 一致），四周留 ≥2px 透明缓冲。
5. **装箱**：4×4 图集、单帧 64×64、图集 256×256；行优先存放 `attack 0~5`、`move 6~11`；调色板量化（FASTOCTREE，255 色）压缩体积。

## 四、产出与规格

| 项 | 值 |
|---|---|
| 运行时资源（8 张独立图集） | `assets/units/anim/unit38_{N,NE,E,SE,S,SW,W,NW}_core_v2.png` |
| 图集元数据 | `docs/art/基准批-v3/atlases/unit38_*_core_v2.json`（8 份） |
| 尺寸 | 单帧 64×64 / 图集 256×256（与 v2 一致，**未改 Manifest 尺寸与 key 形态**） |
| 帧数 | 12（attack 6 + move 6） |
| 体积 | 17.3 / 17.7 / 18.3 / 21.0 / 17.7 / 20.4 / 18.4 / 18.6 KB（8 张合计 ≈ 146 KB，v2 五张为 92 KB） |
| 元数据事件 | `fx_frame:2`（能量弹出膛）、`hit_frame:3`（命中爆发）、`cancel_from:4`、`move_loop:[6,12]` |

| 方向 | 缩放 | 最小帧间差（整图均值） | move 相邻帧差（6→7→…→11→6） |
|---|---|---|---|
| N | 0.0934 | 11.1 | 44.3 / 15.2 / 19.9 / 16.0 / 24.0 / 40.3 |
| NE | 0.0891 | 18.9 | 42.0 / 23.9 / 33.6 / 28.4 / 26.4 / 35.6 |
| E | 0.0901 | 13.6 | 15.7 / 17.2 / 31.7 / 29.4 / 19.4 / 19.1 |
| SE | 0.0950 | 27.3 | 37.2 / 45.7 / 41.2 / 33.8 / 40.9 / 45.4 |
| S | 0.0927 | 3.6 | 48.2 / 38.3 / 24.9 / 23.8 / 26.4 / 40.6 |
| SW | 0.0956 | 24.1 | 42.7 / 40.0 / 36.9 / 24.1 / 36.8 / 34.5 |
| W | 0.0917 | 16.5 | 44.5 / 16.5 / 29.5 / 28.9 / 20.5 / 35.9 |
| NW | 0.0947 | 6.5 | 40.7 / 20.4 / 40.9 / 38.5 / 33.6 / 41.3 |

> S 的最小差 3.6 出现在「收势帧(4)」与「滑翔帧(10)」之间，属正常回位重叠；NW 的 6.5 在「蓄力(0)」与「收势(5)」之间，同为回位重叠。v2 存在的 0 差重复帧已消除。

## 五、代码侧改动

| 文件 | 改动 |
|---|---|
| `src/system/AnimAtlasSystem.js` | `frameCount 10→12`、`moveFrames 4→6`、新增 `moveStart:6`；事件改为 `fx_frame:2 / hit_frame:3 / move_loop:[6,12]`；`unitAnimFrame` move 段改用 `moveStart + tick % moveFrames`；`UNIT_DIR_KEY` 扩为 8 张独立图集，`MIRROR_FROM` 清空（`flipX` 恒为 false） |
| `src/system/RenderSystem.js` | ① 帧动画分支移除前冲位移 / 缩放 1.04 / 旋转，只保留 `oy = -z` 高度轴；② **修正行军朝向源**：原来用 `group.targetPixelX/Y` 取方向，但真实行军时这两个字段恒为 0（只有调试注入才写），导致所有队伍方向都指向世界原点 (0,0)——屏幕「向上走」实际播的是左上 NW 图集。现改为优先 `fightTarget` → 下一个路标 `waypoints[waypointIndex]` → 兜底旧朝向（`st.headingX/Y` 记忆上一帧朝向），静止时不跳回默认方向 |
| `assets/PLACEHOLDER-MANIFEST.csv` + `src/system/ArtManifest.js` | AN-01~AN-05 描述改为「12 帧（attack6f+move6f），逐帧独立绘制」，来源目录 `基准批-v2/atlases → 基准批-v3/atlases`；新增 AN-08/09/10（SW/W/NW 独立图集）；重新生成 ArtManifest |

## 六、目检与验证

- `docs/art/基准批-v3/contact_sheet_v3.png`：8 方向 × 12 帧静态接触表（全部独立图集）
- `docs/art/基准批-v3/preview_8dir_move.gif`、`preview_8dir_attack.gif`：12fps 动态预览（3× 放大，脚本 `make_preview_gif.py`）
- `docs/art/基准批-v3/anim_overview_v3.gif`：**一张图看全**——8 方向 × 攻击/振翅 共 16 段同屏同时播放（358×1750 / 6 帧循环 / ≈0.7MB，脚本 `make_overview_gif_v3.py`，复用 `tools/anim_overview_gif.py`）
- `node tests/test-battle-unit-animation.mjs` 通过；`node tests/check-imports.mjs` 70 文件通过
- `node -e "import('./src/system/AnimAtlasSystem.js').then(m=>console.log(m.dirOf(0,-100), m.unitAnimFrame(38,'N','move',0)))"` → `N`，key `units/anim/unit38_N_core_v2`，帧 6、`flipX=false`

## 七、已知局限（待人工精修或后续批次）

1. **AI 生成批次间存在轻微差异**：8 个方向分别出图，角/斑纹/体态细节不完全一致；进游戏 46px 显示下不显，放大到 128px 以上能看到。
2. **NW 的攻击帧更偏「左侧 3/4」而非严格背向斜左上**：可读作朝左上攻击，但与 N/NE 的背面视角衔接略有跳变，如需严格一致可重出 `unit38_NW_attack_sheet`。
3. **攻击帧的位移幅度偏克制**：姿态靠张口、前爪、能量弹与翼后掠表达，身体整体位移只有 2~4px；若需要更夸张的扑击位移，建议人工精修第 3/4 帧。
4. **`S` 方向 `move` 与 `attack` 的角色比例略有差异**（两次出图导致），已由统一缩放缓冲，仍属可精修项。

## 八、复现

```bash
python docs/art/基准批-v3/build_unit38_anim_v3.py
python docs/art/基准批-v3/make_preview_gif.py
python docs/art/基准批-v3/make_overview_gif_v3.py
node tools/gen-art-manifest.mjs
node tests/test-battle-unit-animation.mjs
```
