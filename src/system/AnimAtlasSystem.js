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
 * 帧序（地块 tile_core_v2，14 帧）：0~5 翻开（图上第 3 帧换面；v4.1 起运行时翻格改为 3D 石砖几何翻转，
 *   这 6 帧保留兼容 tileFlipFrame 查表）、6~9 易主扫光、10~13 边缘微光待机。
 * 帧序（建筑 bld_<key>_core_v2，15 帧）：0~5 build 升起、6~8 hit 受击、9~14 destroy 摧毁。
 * 帧序（building_fx_v2，16 帧）：0~7 fire 箭塔开火爆光（爆心=帧中心，clamp）、8~15 produce 产出微光
 *   （光池呼吸+上升光尘，锚点=帧中心，循环；渲染端以 lighter 叠加）。
 * 当前兵种帧动画：40 兵种全量接入 —— unit_38 幼龙（基准批-v3 逐帧）+ unit_01 剑士（基准批-v5 逐帧）
 * + unit_02~37/39/40（基准批-v5 转盘程序化：4×2 8 方向转盘图 + 6 帧补间，已接入列表见 ANIM_UNIT_IDS）；
 * 地块与建筑基座（barracks_1..4 / barracks_unit_01..40 / tower / mine / hq_ally / hq_enemy）
 * 全量有帧动画（基准批-v4），其余建筑仍回退静态贴图。
 */

export const ANIM_FPS = 12;
export const ANIM_GRID = 4; // 4×4 图集

/** 8 方向顺时针（屏幕坐标，y 向下） */
export const DIR_BY_ANGLE = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
export const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** 8 个方向各一张独立图集（全部顶左上来光，无运行时翻转）
 *  基准批 v5 起按兵种泛化：unit<NN>_<DIR>_core_v2（两份数字，如 unit01 / unit38） */
export function unitDirKey(unitId, dir) {
  return `units/anim/unit${String(unitId).padStart(2, '0')}_${dir}_core_v2`;
}
/** 幼龙（unit_38）8 方向 key 表；v5 起其它兵种用 unitDirKey(unitId, dir) 生成 */
export const UNIT_DIR_KEY = {
  N: unitDirKey(38, 'N'),
  NE: unitDirKey(38, 'NE'),
  E: unitDirKey(38, 'E'),
  SE: unitDirKey(38, 'SE'),
  S: unitDirKey(38, 'S'),
  SW: unitDirKey(38, 'SW'),
  W: unitDirKey(38, 'W'),
  NW: unitDirKey(38, 'NW'),
};
/** 旧版 NW/W/SW 复用了 NE/E/SE 图集并 flipX；v3 已补独立图集，保留空表仅为兼容导出 */
export const MIRROR_FROM = {};

/** 地块图集：flip 0~5 + capture 6~9 + idle 10~13（基准批-v4 扩展，旧 6 帧翻格保持不变） */
export const TILE_FLIP_KEY = 'units/anim/tile_core_v2';
export const TILE_CORE_KEY = TILE_FLIP_KEY;
/** 箭塔开火 / 通用产出呼吸（基准批-v4） */
export const BUILDING_FX_KEY = 'units/anim/building_fx_v2';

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
const TILE_META = {
  frameCount: 14, frameSize: 96, atlasSize: 384, defaultZ: 0, depthBias: -1,
  flip: { start: 0, count: 6 },
  capture: { start: 6, count: 4 },
  idle: { start: 10, count: 4 },
};
/** 建筑基座图集（每个静态建筑 key 一张，15 帧：build 0~5 / hit 6~8 / destroy 9~14） */
const BUILDING_META = {
  frameCount: 15, frameSize: 96, atlasSize: 384, defaultZ: 0, depthBias: 0,
  anchor: [48, 90],
  build: { start: 0, count: 6 },
  hit: { start: 6, count: 3 },
  destroy: { start: 9, count: 6 },
};
const BUILDING_FX_META = {
  frameCount: 16, frameSize: 96, atlasSize: 384, defaultZ: 0, depthBias: 0,
  // 基准批 v4.1：两段各扩到 8 帧（666ms），爆光/光池均以帧中心 (48,48) 为锚，渲染端可自由放大定位
  fire: { start: 0, count: 8 },
  produce: { start: 8, count: 8 },
};

/** 有帧动画的兵种序号表（40 兵种顺序，全量接入：38 幼龙·v3，1 剑士·v5 逐帧，2~37/39/40·v5 转盘程序化）
 *  未列入的兵种 unitAnimFrame 返回 null，调用方回退静态 unit_small_XX；新增兵种出一套 8 方向图集后把序号加进来即可 */
export const ANIM_UNIT_IDS = Array.from({ length: 40 }, (_, i) => i + 1);
/** 兼容旧导出：v3 时的单一兵种（幼龙） */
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
  if (!ANIM_UNIT_IDS.includes(unitId)) return null;
  const d = DIRS.includes(dir) ? dir : 'SE';
  const key = unitDirKey(unitId, d);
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

/** 12fps 档位下 elapsedMs 对应的离散帧序号（clamp 到 count-1） */
function clampedTick(elapsedMs, count) {
  const tick = Math.floor(Math.max(0, Number(elapsedMs) || 0) * ANIM_FPS / 1000);
  return Math.min(count - 1, tick);
}

/** 循环播放帧序号（elapsedMs → 0..count-1） */
function loopTick(elapsedMs, count) {
  const tick = Math.floor(Math.max(0, Number(elapsedMs) || 0) * ANIM_FPS / 1000);
  return ((tick % count) + count) % count;
}

/** 地块翻开帧描述：progress 0→1 映射 6 帧，第 3 帧（index 2）换面 */
export function tileFlipFrame(progress) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  const frameIndex = TILE_META.flip.start + Math.min(TILE_META.flip.count - 1, Math.floor(p * TILE_META.flip.count));
  return {
    key: TILE_FLIP_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
    defaultZ: TILE_META.defaultZ,
    depthBias: TILE_META.depthBias,
  };
}

/** 地块易主扫光帧描述：4 帧（333ms，透明底光效，叠在已翻格上），按 elapsedMs 取帧并 clamp */
export function tileCaptureFrame(elapsedMs) {
  const frameIndex = TILE_META.capture.start + clampedTick(elapsedMs, TILE_META.capture.count);
  return {
    key: TILE_CORE_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
    done: clampedTick(elapsedMs, TILE_META.capture.count) >= TILE_META.capture.count - 1,
  };
}

/** 地块待机微光帧描述：4 帧循环（透明底六边形边缘微光，渲染叠低 alpha） */
export function tileIdleFrame(tMs) {
  const frameIndex = TILE_META.idle.start + loopTick(tMs, TILE_META.idle.count);
  return {
    key: TILE_CORE_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
  };
}

/** 静态建筑 key（如 'buildings/barracks_1'）→ 对应基座帧动画图集 key */
export function buildingCoreKey(artKey) {
  if (!artKey) return null;
  const base = String(artKey).split('/').pop();
  if (!base) return null;
  return `units/anim/bld_${base}_core_v2`;
}

/**
 * 建筑基座帧描述（build 0~5 / hit 6~8 / destroy 9~14）
 * @param {string} artKey 静态图 key，如 'buildings/tower'
 * @param {'build'|'hit'|'destroy'} state
 * @param {number} elapsedMs 状态内已持续毫秒
 */
export function buildingCoreFrame(artKey, state, elapsedMs) {
  const seg = BUILDING_META[state] || BUILDING_META.hit;
  const tick = clampedTick(elapsedMs, seg.count);
  const frameIndex = seg.start + tick;
  return {
    key: buildingCoreKey(artKey),
    frameIndex,
    crop: cropOf(frameIndex),
    state,
    done: tick >= seg.count - 1,
  };
}

/** 建筑附属特效帧：'fire' 箭塔开火 8 帧 clamp；'produce' 产出微光 8 帧循环 */
export function buildingFxFrame(kind, elapsedMs) {
  const isFire = kind === 'fire';
  const seg = isFire ? BUILDING_FX_META.fire : BUILDING_FX_META.produce;
  const frameIndex = seg.start + (isFire ? clampedTick(elapsedMs, seg.count) : loopTick(elapsedMs, seg.count));
  return {
    key: BUILDING_FX_KEY,
    frameIndex,
    crop: cropOf(frameIndex),
    kind: isFire ? 'fire' : 'produce',
  };
}

export default {
  ANIM_FPS, ANIM_GRID, DIRS, DIRECTIONS: DIR_BY_ANGLE,
  UNIT_DIR_KEY, MIRROR_FROM, TILE_FLIP_KEY, TILE_CORE_KEY, BUILDING_FX_KEY, ANIM_UNIT_ID, ANIM_UNIT_IDS,
  unitDirKey, cropOf, dirOf, unitAnimFrame, tileFlipFrame, tileCaptureFrame, tileIdleFrame,
  buildingCoreKey, buildingCoreFrame, buildingFxFrame,
};
