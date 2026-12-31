/**
 * AnimAtlasSystem — 基准批 v2 帧动画查表与 2.5D 元数据
 *
 * 事实源链：
 *   docs/art/基准批-v2/atlases/*.json（帧数/锚点/事件帧/视角元数据）
 *   → assets/PLACEHOLDER-MANIFEST.csv
 *   → tools/gen-art-manifest.mjs → src/system/ArtManifest.js
 *
 * 规格：12fps 档位；4×4 图集，单帧 64×64（兵种，256²）或 96×96（地块/建筑，384²）；
 *       2px 透明缓冲，禁止 trim / 二次缩放；8 个方向各自独立图集（不再用运行时水平镜像，
 *       镜像会让高光变成顶右上，与全场「顶左上来光」打架）。
 * 帧序（兵种）：0~5 攻击（蓄力/发力/扑击/命中爆发/余势/收势），6~11 振翅循环。
 * 当前仅 unit_38 幼龙、通用石砖、兵营基座有帧动画；其余兵种/建筑回退静态贴图。
 */

export const ANIM_FPS = 12;
export const ANIM_GRID = 4; // 4×4 图集

/** 8 方向顺时针（屏幕坐标，y 向下） */
export const DIR_BY_ANGLE = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
export const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** 8 个方向各一张独立图集（全部顶左上来光，无运行时翻转） */
export const UNIT_DIR_KEY = {
  N: 'units/anim/unit38_N_core_v2',
  NE: 'units/anim/unit38_NE_core_v2',
  E: 'units/anim/unit38_E_core_v2',
  SE: 'units/anim/unit38_SE_core_v2',
  S: 'units/anim/unit38_S_core_v2',
  SW: 'units/anim/unit38_SW_core_v2',
  W: 'units/anim/unit38_W_core_v2',
  NW: 'units/anim/unit38_NW_core_v2',
};
/** 旧版 NW/W/SW 复用了 NE/E/SE 图集并 flipX；v3 已补独立图集，保留空表仅为兼容导出 */
export const MIRROR_FROM = {};

export const TILE_FLIP_KEY = 'units/anim/tile_core_v2';
export const BARRACKS_KEY = 'units/anim/barracks_v2';

const UNIT_META = {
  // 基准批 v3：每帧为独立绘制的姿势（6 帧攻击 + 6 帧振翅），4×4 图集共 12 帧
  frameCount: 12,
  frameSize: 64,
  atlasSize: 256,
  anchor: [32, 60],
  groundContactY: 60,
  defaultZ: 14,
  depthBias: 1,
  events: { fx_frame: 2, hit_frame: 3, cancel_from: 4, move_loop: [6, 12] },
  attackFrames: 6,
  moveFrames: 6,
  moveStart: 6,
};
const TILE_META = { frameCount: 6, frameSize: 96, atlasSize: 384, defaultZ: 0, depthBias: -1 };
const BARRACKS_META = { frameCount: 9, frameSize: 96, atlasSize: 384, defaultZ: 0, depthBias: 0 };

/** 有帧动画的兵种序号（40 兵种顺序，38 = dragonling 幼龙） */
export const ANIM_UNIT_ID = 38;

/**
 * 4×4 图集裁剪参数（归一化比例，供 ArtSystem.draw 的 opts.crop 使用）
 * 帧序：从左到右、从上到下
 */
export function cropOf(frameIndex, grid = ANIM_GRID) {
  const i = Math.max(0, Math.min(grid * grid - 1, Math.floor(frameIndex)));
  const r = Math.floor(i / grid);
  const c = i % grid;
  return {
    left: c / grid,
    right: (grid - 1 - c) / grid,
    top: r / grid,
    bottom: (grid - 1 - r) / grid,
  };
}

/** 由行军/攻击方向向量求 8 方向（屏幕坐标：+x=E，+y=S） */
export function dirOf(ddx, ddy) {
  if (!Number.isFinite(ddx) || !Number.isFinite(ddy) || (ddx === 0 && ddy === 0)) return 'SE';
  const ang = Math.atan2(ddy, ddx);
  const idx = Math.round(ang / (Math.PI / 4));
  return DIR_BY_ANGLE[(idx + 8) % 8];
}

/**
 * 兵种当前帧描述；无图集时返回 null（调用方回退静态 unit_small_XX）
 * @param {number} unitId 1..40
 * @param {string} dir 8 方向之一
 * @param {'attack'|'move'} state
 * @param {number} tMs 状态内已持续毫秒
 */
export function unitAnimFrame(unitId, dir, state, tMs) {
  if (unitId !== ANIM_UNIT_ID) return null;
  const d = DIRS.includes(dir) ? dir : 'SE';
  const key = UNIT_DIR_KEY[d];
  const tick = Math.floor(Math.max(0, tMs) * ANIM_FPS / 1000);
  const isAttack = state === 'attack';
  const frameIndex = isAttack
    ? tick % UNIT_META.attackFrames
    : UNIT_META.moveStart + (tick % UNIT_META.moveFrames);
  return {
    key,
    frameIndex,
    crop: cropOf(frameIndex),
    flipX: !!MIRROR_FROM[d],
    dir: d,
    mirrorFrom: MIRROR_FROM[d] || null,
    state: isAttack ? 'attack' : 'move',
    defaultZ: UNIT_META.defaultZ,
    depthBias: UNIT_META.depthBias,
    groundContactY: UNIT_META.groundContactY,
  };
}

/** 地块翻开帧描述：progress 0→1 映射 6 帧，第 3 帧（index 2）换面 */
export function tileFlipFrame(progress) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  const frameIndex = Math.min(TILE_META.frameCount - 1, Math.floor(p * TILE_META.frameCount));
  return {
    key: TILE_FLIP_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
    defaultZ: TILE_META.defaultZ,
    depthBias: TILE_META.depthBias,
  };
}

/** 建筑帧描述：'hit' 用 0..2，'destroy' 用 3..8 */
export function barracksAnimFrame(state, elapsedMs) {
  const isDestroy = state === 'destroy';
  const start = isDestroy ? 3 : 0;
  const count = isDestroy ? 6 : 3;
  const tick = Math.floor(Math.max(0, elapsedMs) * ANIM_FPS / 1000);
  const frameIndex = start + Math.min(count - 1, tick);
  return {
    key: BARRACKS_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
    defaultZ: BARRACKS_META.defaultZ,
    depthBias: BARRACKS_META.depthBias,
  };
}

export default {
  ANIM_FPS, ANIM_GRID, DIRS, DIRECTIONS: DIR_BY_ANGLE,
  UNIT_DIR_KEY, MIRROR_FROM, TILE_FLIP_KEY, BARRACKS_KEY, ANIM_UNIT_ID,
  cropOf, dirOf, unitAnimFrame, tileFlipFrame, barracksAnimFrame,
};
