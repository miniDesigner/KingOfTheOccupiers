/**
 * 渲染系统
 * 六边形地图 / 建筑 / 战士 / HP条 / HUD / 动画 / 战斗特效
 * 集成 AnimationManager 实现粒子/屏幕震动/高级动画
 */

import { HEX_SIZE, PLAYER_COLORS, TILE_BACK_COLOR, TILE_BACK_BORDER,
  BUILDING_CONFIG, getFlipCost, FLIP_ANIMATION_DURATION, RANDOM_REVEAL_DURATION } from '../config.js';
import { hexToPixel, pixelToHex, HEX_FLATTEN } from '../world/HexMath.js';
import ConfigLoader from '../data/ConfigLoader.js';
import DeploymentSystem, { UPGRADE_COST_GROWTH, MAX_UNIT_LEVEL, getUnitArtIndex } from '../meta/DeploymentSystem.js';
import { clampSafeArea } from './SafeArea.js';
import { AGE_RATING_ART_KEY } from './ComplianceSystem.js';
import { ArtSystem } from './ArtSystem.js';
import { FontSystem } from './FontSystem.js';
import { SCREEN_BG, RESULT_BG, ART_HOOKS, ART_PREFIXES, ART_INDEX } from './ArtManifest.js';
import { drawArtLayer, BATTLE_TONE_BY_LAYOUT, BG_BY_SCREEN, TERRITORY_EDGE,
  APP_ASSETS, FONT_CARDS, UNIT_SMALL_KEYS_ALL,
  pick_rewardCell, pick_qualityGlow,
  pick_tab, pick_tabIndicator, pick_techNode,
  pick_techLine, pick_shopCard,
  pick_combatFx, pick_buildBeam,
  pick_territoryWave, pick_ambient, pick_unitSmall,
  pick_unitDetail, pick_buildingDetail,
  pick_tutorialDots, pick_btnHover,
  iconKey, ICON_NAMES } from './ArtLayer.js';
import { rowItemWidth, rowStartX, adaptiveFontSize, techNodeWidth, techTabWidth, TECH_NODE_H, TECH_NODE_PAD, ladderBarWidth, resourceBarLayout, LAYOUT_DESIGN_MAX, LAYOUT_MIN, DEPLOY_UNIT_SLOT_H, lobbyDeployCardH, lobbyFuncBtnRect, lobbyPlayerCardRect, lobbySeasonCombo, lobbyDeployCardY, lobbyDeployLabelY, settingsSplitRect, ANNOUNCE_UI, announcePanelLayout, announceCloseLayout, MAIL_UI, mailPanelLayout, mailClipLayout, mailRowLayout, mailClaimLayout, mailClaimAllLayout, mailDeleteReadLayout, mailScrollBarLayout, mailMaxScroll, REALNAME_UI, realnamePanelLayout, realnameCloseLayout, realnameFieldLayout, realnameHintLayout, realnameConsentLayout, realnameSubmitLayout } from './Layout.js';
// 安全区常量的单一真相源在 SafeArea.js，这里 re-export 保持既有引用兼容
export { SAFE_AREA_MAX } from './SafeArea.js';

// 左下角返回按钮几何（与 Game.BACK_BUTTON 同源）：距左 16、距底 16、宽 80、高 35
const BACK_BTN = { x: 16, w: 80, h: 35, bottom: 16 };
// Toast 三态语义边框色：与 assets/ui/toast_{info,success,warn}.9.png 描边同源，
// 贴图加载失败时作为程序化兜底边框使用（2026-11-30 起取代固定红框）。
const TOAST_BORDER = { info: '#5BB8E8', success: '#22C55E', warn: '#FF8C42' };
// 4 类兵种风格语义色：羁绊卡边框使用（图鉴风格标签已于 2026-11-30 移除）
const STYLE_COLORS = { melee: '#ef4444', ranged: '#22c55e', defense: '#3b82f6', magic: '#a855f7' };
// 2026-11-25 底部分页：商店/科技/排行榜的分页按钮统一放到返回按钮上方一条带。
// 分页按钮底边与返回按钮顶边留 8px，既不重叠又与底部操作带形成一组。
const SUBPAGE_TAB_Y = 72;                 // 兼容旧引用（新布局不再使用，勿删）
const SUBPAGE_TAB_H = 30;                 // 三处分页按钮统一高度
const SUBPAGE_TAB_BACK_GAP = 8;           // 分页按钮底边 ↔ 返回按钮顶边
const SUBPAGE_CONTENT_TOP = 88;           // 页签下移后，列表/网格统一从资源栏下方 88 起
/** 底部分页按钮顶边 y（渲染与 Game 命中共用） */
function subpageTabY(screenH) {
  return screenH - BACK_BTN.bottom - BACK_BTN.h - SUBPAGE_TAB_BACK_GAP - SUBPAGE_TAB_H;
}
/** 底部分页按钮的列表裁剪底边：分页按钮上方再留 8px，列表不压页签 */
function subpageClipBottom(screenH) {
  return subpageTabY(screenH) - 8;
}
// 排行榜行高：24 → 32。原 24px 下 12px 文字上下仅约 5px，视觉顶格；
// 32px 让文字上下留白约 9px，20 行铺完仍高于玩家排名胶囊。
const LEADERBOARD_ROW_H = 32;
// 内容首行起点：页签下移后统一 88；排行榜 listStartY 为「行中心」，卡片顶 = listStartY - ROW_H/2 + 1。
const TECH_NODES_Y = SUBPAGE_CONTENT_TOP;                              // 88
const LEADERBOARD_LIST_Y = SUBPAGE_CONTENT_TOP + LEADERBOARD_ROW_H / 2 - 1; // 103
// 任务/成就条目高度：55 → 70。原 55px 下描述距上边框仅 6px、进度底几乎贴住奖励行。
// 70px 让描述/进度/奖励三行各得约 9~11px 均匀留白；渲染与 Game 命中共用同一 layout.itemH。
const QUEST_ITEM_H = 70;
export { SUBPAGE_TAB_Y, SUBPAGE_TAB_H, subpageTabY, subpageClipBottom, SUBPAGE_CONTENT_TOP,
  TECH_NODES_Y, LEADERBOARD_LIST_Y, LEADERBOARD_ROW_H, QUEST_ITEM_H };

// === 合规提示层布局（_drawComplianceOverlay 与 Game._handleComplianceTap 共用） ===
// 单一真相源：渲染与命中不能各写一套坐标，否则安全区/不同屏宽下会错位。
export function complianceCardLayout(screenW, screenH) {
  const w = 324;
  const h = 320;
  return { x: (screenW - w) / 2, y: (screenH - h) / 2, w, h };
}
/** index=0 实名引导（拦截态不显示）；index=1 主按钮（已知悉 / 我知道了） */
export function complianceButtonLayout(screenW, screenH, index) {
  const p = complianceCardLayout(screenW, screenH);
  const bw = 244;
  const bh = 44;
  const gap = 12;
  const firstY = p.y + p.h - 22 - bh * 2 - gap;
  return { x: (screenW - bw) / 2, y: firstY + index * (bh + gap), w: bw, h: bh };
}

// 水印占位图总闸（P0 收口）：effects/*、ui/*、tiles/*、buildings/* 前缀的素材均为
// 带「特效/界面/地块/建筑 + 编号参数表」的粉紫水印占位图，无正式美术。它们通过
// _artHex/_artBuilding/_artFx 等直连通道绕过装饰层过滤，把水印贴到棋盘/建筑/引导层。
// 正式素材同名覆盖后把这些设 true（config artEffectDecor）即可恢复叠加；在此之前，
// _art() 统一在此拦下，露出底层本就完整的程序化绘制。兵种 units/* 按需求保留占位，不在名单内。
const WATERMARK_PREFIXES = ['effects/', 'ui/', 'tiles/', 'buildings/'];
// bg/ 前缀不能一刀切：lobby/battle/result/battle_tone/loading_art 是正式夜景图，
// 只有下列氛围叠层是带水印占位图（拼版逐一确认）。
const WATERMARK_BG_KEYS = new Set([
  'bg/lobby_fg', 'bg/gacha_circle', 'bg/bp_banner', 'bg/match_panel',
  'bg/panel_bg', 'bg/subpage_bg',
]);
// 未替换水印图的精确拦截集合：原 hud_top/bottom/hp/synergy、tutorial_card 占位图
// 已于 2026-11-30 随资源一并删除，集合清空但保留结构；后续若同名正式图回归再按 key 放行。
const UNREPLACED_WATERMARK_KEYS = new Set([]);
// 已替换为正式美术的棋盘素材：这些 key 虽属 tiles/ 前缀，但不再是带水印占位图，
// 必须绕过 WATERMARK_PREFIXES 拦截。每出一版正式图并覆盖 assets/ 就往这里加一项。
// 注意：这些是「立体石砖」——自带六边形轮廓 + 厚度侧面，_artHex/_art 需走整图不裁剪 + 尺寸标定。
const SOLID_BOARD_KEYS = new Set(['tiles/hex_bright', 'tiles/mountain']);
// 已替换为正式美术的建筑素材（奇幻Q版 · 兵营4级/箭塔/金矿/双HQ/废墟，312² RGBA）：
// 同名覆盖 assets/buildings/ 后逐 key 放行，绕开 buildings/ 前缀水印拦截。
// 其余 buildings/*（若有未出图项）继续拦水印；程序化「兵/塔/金/王」兜底保留在其下。
const FORMAL_BUILDING_KEYS = new Set([
  'buildings/barracks_1', 'buildings/barracks_2', 'buildings/barracks_3', 'buildings/barracks_4',
  'buildings/tower', 'buildings/mine', 'buildings/hq_ally', 'buildings/hq_enemy', 'buildings/ruin',
]);
// 立体石砖顶面在 312×312 图内的实测占比（45° 俯视 OLD 石砖 / OLD-angle45-transparent.png）：
//   顶面 x≈35..277（宽 242 → 0.776）、y≈8..206（高 198 → 0.635）、中心 y≈107（0.343）。
// 2026-11-20：棋盘切到 45° 俯视。顶面宽高比 242/198≈1.222；网格用 HEX_FLATTEN=0.707(=sin45°)
//   把尖顶格子压成同样横扁(宽 √3·size、高 2·size·k，比≈1.225)。
//   两者比例一致 → 按宽/按高标定得到同一 draw，等比、不变形、严丝合缝，侧面/投影向下溢出格子。
const SOLID_BOARD_FACE_W_RATIO = 0.776;
const SOLID_BOARD_FACE_H_RATIO = 0.635;
const SOLID_BOARD_FACE_CY_RATIO = 0.343;
const SOLID_BOARD_FACE_OVERSCAN = 1.02; // 轻微过扫，消除六边形描边抗锯齿缝
/** 立体石砖绘制矩形：顶面精确填满格子，侧面/投影溢出格子下方（文明7式叠压） */
function solidBoardPlacement(x, y) {
  const cellW = Math.sqrt(3) * HEX_SIZE;
  const cellH = 2 * HEX_SIZE * HEX_FLATTEN;
  const drawW = (cellW / SOLID_BOARD_FACE_W_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
  const drawH = (cellH / SOLID_BOARD_FACE_H_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
  return { drawW, drawH, ox: x - drawW / 2, oy: y - drawH * SOLID_BOARD_FACE_CY_RATIO };
}
function isWatermarkArtKey(key) {
  if (typeof key !== 'string') return false;
  if (UNREPLACED_WATERMARK_KEYS.has(key)) return true;
  if (SOLID_BOARD_KEYS.has(key) || FORMAL_BUILDING_KEYS.has(key)) return false;
  // 40 张兵种专属兵营图（barracks_unit_01~40）为正式素材，整前缀放行
  if (key.indexOf('buildings/barracks_unit_') === 0) return false;
  for (let i = 0; i < WATERMARK_PREFIXES.length; i++) {
    if (key.indexOf(WATERMARK_PREFIXES[i]) === 0) return true;
  }
  return WATERMARK_BG_KEYS.has(key);
}

// 已接入 ScreenShell（晴空乐园浅色骨架）的界面集合：逐个界面接入时往这里加一项。
// 用途：跳过 ArtLayer 的深色占位装饰层，避免水印/脏底透过云白卡。
const SHELL_SCREENS = new Set(['deploy_select', 'gacha', 'shop', 'tech_panel', 'battle_pass', 'quest', 'achievement', 'leaderboard']);

// 子界面兜底底色：底图未加载时用它顶上，避免露白底。
// 底图本身走 SCREEN_BG（当前全部子界面已统一为 bg/lobby_bg），保持单一真相源。
const SUBPAGE_BG_FALLBACK = '#0E1A2E';

// 深底（大厅夜景）上的文字三级色阶：标题 / 正文 / 弱提示
const ON_DARK = {
  title: '#EAF8FF',
  body: 'rgba(234, 248, 255, 0.88)',
  hint: 'rgba(234, 248, 255, 0.55)',
  green: '#4ADE80',   // UI_THEME.green(#168A4A) 在夜景底上几乎看不见
};

// 2026-11-24 全局夜色体系 token：与布阵图鉴/上阵槽/详情面板同一套语言。
// 所有界面「云白卡底 + 深色字」统一替换为「深靛蓝渐变卡 + 浅色字 + 语义色边框」。
// 仅影响视觉，不改任何布局几何与点击命中。
const NIGHT = {
  card: ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)'], // 主卡面渐变（与布阵一致）
  cardSoft: ['rgba(40,64,102,0.88)', 'rgba(16,30,54,0.92)'], // 次级/密集列表卡，略透
  solid: 'rgba(20,36,62,0.97)',       // 纯色夜底（渐变不可用时的兜底）
  panel: 'rgba(13,24,44,0.97)',       // 弹窗/面板底（更深，压住背景）
  border: 'rgba(126,170,220,0.42)',   // 通用浅蓝边框
  borderDim: 'rgba(126,170,220,0.24)',// 弱化边框
  band: 'rgba(6,14,30,0.88)',         // 深底信息条
  title: '#EAF8FF',
  body: 'rgba(234,248,255,0.88)',
  hint: 'rgba(198,220,244,0.72)',
};

// 图标族语义键：与 assets/icons/ 下实际文件名一一对应；_artIcon 会在
// ART_INDEX 中做存在性检查，未命中即静默跳过，绝不产生 missing 统计。
// 大厅底部导航：商店 / 抽卡 / 布阵 / 科技 / 排行榜（第 6 项战斗复用 rank 兜底）
const NAV_ART_KEYS = ['shop', 'gacha', 'deploy', 'tech', 'rank', 'rank'];
// 大厅右上角功能按钮：分享 / 任务 / 成就 / 通行证（正式图标素材 icons/lobby_*.png）
const FUNC_ART_KEYS = ['share', 'quest', 'achieve', 'medal'];
// 右上角功能按钮文字（与图标一一对应，去掉底框后由图标+文字直接表达入口语义）
const FUNC_LABELS = ['分享', '任务', '成就', '通行证'];
// 商店分类：金币 / 钻石 / 兵种 / 道具 / 广告（P37 免费分页）
const SHOP_CAT_KEYS = ['coin', 'gem', 'unit', 'item', 'ad'];

// 品质色（Q1-Q6: 白/绿/蓝/紫/橙/红）—— 布阵槽位 / 兵种卡 / 大厅上阵预览共用
// 注意：这是功能色，独立于界面主调（docs/art/ART-STYLE.md 2.4），不要随晴空乐园配色改动。
const QUALITY_COLORS = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];

// === 战斗兵种角色动画规格（渲染层常量，与 docs/archive/art/ART-UNIT-BATTLE-ANIMATION.md 同步）===
// 角色主体用现有 40 张 unit_small_XX.png（真实兵种立绘裁切），不再叠通用红衣行走帧——
// 通用帧与 40 个兵种不是同族素材，叠上去就是拼凑感。动作由渲染层对真实角色图做变换实现。
const UNIT_ACTOR_SIZE = 46;       // 世界坐标下的角色贴图边长（≈0.9 格，直径不超格心距）
const UNIT_SPAWN_MS = 420;        // 出生：缩放弹入 + 淡入 + 阵营色扩散环
const UNIT_ATTACK_MS = 520;       // 攻击：前冲 → 回位的一个完整节奏
const UNIT_DEATH_MS = 560;        // 死亡：下沉 + 淡出 + 轻微旋转
const UNIT_ANIM_TERMINAL = new Set(['destroyed', 'disbanded', 'arrived']);

// 界面主调「晴空乐园」——与 docs/art/ART-STYLE.md 2.1 同源。
// 用于程序化绘制的 UI（按钮/卡片/文字），与贴图素材保持同一视觉语言；
// 只影响「看起来」，不改任何 Layout 几何与点击命中。
const UI_THEME = {
  sky: '#5BB8E8', skyLight: '#7FC9EC', skyDeep: '#3E9FD1',
  cloud: '#EAF8FF', cloudDim: '#D6EEFB',
  // 文字三级色阶：ink 正文主色（最深）/ navy 次级 / navySoft 弱提示（仅深色底备用）
  ink: '#16304F', navy: '#2B4A6F', navySoft: '#4A6B8F',
  gold: '#FFD23F', goldDeep: '#E8A838',
  orange: '#FF8C42', orangeDeep: '#E8722F',
  white: '#FFFFFF', green: '#168A4A',
};

/**
 * 十六进制颜色 → rgba() 字符串，用于功能色发光/描边。异常输入回落白色半透明。
 */
function hexToRgba(color, alpha) {
  let hex = String(color || '').trim();
  if (hex[0] === '#') hex = hex.slice(1);
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 由框体轮廓色/内容色派生「同色系淡底」，替代统一白底。
 * ratio = 原色占比（越小越接近白，保证深色文字可读）；返回不透明 rgb，彻底盖住背景地图。
 * 兼容 #RGB / #RRGGBB；异常输入回落到晴空乐园云白。
 */
function tintOf(color, ratio) {
  const k = Math.max(0.04, Math.min(0.55, ratio === undefined ? 0.14 : ratio));
  let hex = String(color || '').trim();
  if (hex[0] === '#') hex = hex.slice(1);
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return 'rgb(234,248,255)';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const mix = (c) => Math.round(c * k + 255 * (1 - k));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

// 滚动列表底部裁剪间隙：内容不进入返回按钮上方 8px 以内，避免与返回按钮重叠（P21）
const SCROLL_BOTTOM_GAP = 8;

export class RenderSystem {
  constructor(ctx, screenWidth, screenHeight) {
    this.ctx = ctx;
    this.screenWidth = screenWidth;
    this.screenHeight = screenHeight;

    // === 安全区适配（方案 B：内容区 1:1 不压缩）===
    // 本实例的 screenHeight 是「内容区逻辑高度」= 物理屏高 - top - bottom，
    // 由 Game 构造期换算后传入；浏览器环境 safeArea=0，等于物理屏高。
    // 渲染策略：renderScreen 只 ctx.translate(0, top)，不做任何缩放；
    //          顶部 [0, top] 与底部 [top+h, 物理h] 各画一道黑底覆盖刘海/home indicator。
    //          输入反推 inner_y = screen_y - top（见 Game 构造器）。
    this.safeAreaTop = 0;
    this.safeAreaBottom = 0;
    // 兼容字段：方案 B 恒为 1，渲染与输入都不再使用它做变换
    this.safeAreaScaleY = 1;

    // 战斗特效列表(旧系统，保留向后兼容)
    this.effects = [];

    // 兵种角色动画状态（渲染层私有，绝不写回 MarchGroup 数据）：
    //   _unitActors: group.id → { bornAt, stateAt, state, shot }；_deathGhosts: 已离场队伍的消散快照
    this._unitActors = new Map();
    this._deathGhosts = [];

    // AnimationManager 引用(由 Game 设置)
    this.animManager = null;

    // AudioManager 引用(用于UI按钮音效)
    this.audioManager = null;

    // 视口世界坐标边界（战斗渲染裁剪屏外格子/单位）
    this._viewBounds = null;

    // === 美术资源层（占位图 / 后续正式素材共用）===
    // 只负责「画」，不改任何 Layout / 命中几何；图片未加载或环境不支持时静默兜底。
    this._curScreen = 'playing';
    this._curGameStatus = 'playing';
    this._artEnabled = true;

  }

  /**
   * 异步对战匹配 overlay 的命中/绘制单一真相源。
   * 数值与原 Game._handleMatchOverlayClick / _drawMatchOverlay 完全一致，仅换视觉容器。
   */
  static matchOverlayLayout(w, h) {
    const panelW = 300, panelH = 240;
    const panel = { x: (w - panelW) / 2, y: (h - panelH) / 2, w: panelW, h: panelH };
    const btnW = 220, btnH = 44;
    const cancelBtn = { x: (w - btnW) / 2, y: panel.y + panelH - btnH - 20, w: btnW, h: btnH, r: 12 };
    return { panel, cancelBtn };
  }

  /**
   * 设置安全区（刘海上沿高度 + home indicator 高度），从 wx.getWindowInfo().safeArea 解出
   * @param {{ top: number, bottom: number, left: number, right: number }|null|undefined} safeArea
   */
  setSafeArea(safeArea) {
    if (!safeArea) return;
    // 方案 B：只取钳制后的 top/bottom 用于「顶部平移 + 底部黑底」；
    // 逻辑屏高由 Game 在构造期按 (物理高 - top - bottom) 换算后传入构造器，
    // 缩放系数恒为 1（不再缩放内容，图片零变形）。
    const clamped = clampSafeArea(safeArea, this.screenHeight);
    this.safeAreaTop = clamped.top;
    this.safeAreaBottom = clamped.bottom;
    this.safeAreaScaleY = 1;
  }

  /**
   * 视角颜色映射：按玩家颜色设置（异步对战下玩家=蓝、对手=红恒定）
   * @param {number} ownerId 玩家 id
   * @param {object} gameState
   * @returns {string} 颜色 CSS
   */
  _ownerColor(ownerId, gameState) {
    const p = gameState ? gameState.players.find(pl => pl.id === ownerId) : null;
    return p ? p.color : (PLAYER_COLORS[ownerId] || '#888');
  }

  /**
   * 格子阵营色（敌我二值）：本地玩家=蓝，其余敌人=红。
   * 与 _ownerColor 区分——后者保留各玩家自身颜色，用于行军队伍等单位；
   * 棋盘格只按敌我读，避免多人对战出现橙/紫格破坏辨识。
   */
  _tileOwnerColor(ownerId, gameState) {
    return ownerId === (gameState ? gameState.localPlayerId : null) ? '#3b82f6' : '#ef4444';
  }

  /**
   * 已占格阵营染色层：叠在石砖贴图之上，让敌我一眼可辨。
   * 之前只把淡色画在贴图底下、被 alpha=0.92 的 hex_bright 盖住，蓝/红几乎看不出。
   * 这里在贴图之上叠一层半透明饱和色（保留石砖纹理与侧面厚度）+ 加粗描边强化边界。
   * @param {number} x 中心 x
   * @param {number} y 中心 y
   * @param {string} color 阵营色
   * @param {number} alpha 染色强度，默认 0.45（翻开格敌我色）；障碍格传 0.18 保留卡通山峰明暗
   */
  _drawTileOwnerTint(x, y, color, alpha = 0.45) {
    const { ctx } = this;
    ctx.save();
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 按钮按压缩放反馈：按下位置在按钮矩形内且 250ms 内 → 整体 0.95 缩放（松手回弹）
   * @param {{x:number,y:number,w:number,h:number}} rect - 按钮矩形
   * @param {{x:number,y:number,t:number}|null} press - gameState.press（按下位置与时间）
   * @param {Function} drawFn - 按钮绘制函数（在缩放变换内执行）
   */
  _drawPressed(rect, press, drawFn) {
    const { ctx } = this;
    let pressed = false;
    if (press && rect) {
      const age = Date.now() - (press.t || 0);
      if (age >= 0 && age < 250 &&
          press.x >= rect.x && press.x <= rect.x + rect.w &&
          press.y >= rect.y && press.y <= rect.y + rect.h) {
        pressed = true;
      }
    }
    if (!pressed) { drawFn(); return; }
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(0.95, 0.95);
    ctx.translate(-cx, -cy);
    drawFn();
    ctx.restore();
  }

  /**
   * 卡片式圆角绘制：用圆角路径裁剪画布后执行 drawFn（内部照常 fillRect/strokeRect）。
   * 这样几何与 fillRect 调用不变（测试断言不受影响），只在视觉上把直角方块变成圆角卡片。
   * 圆角半径随卡片高度自适应，避免小卡片过度圆润。
   * @param {{x:number,y:number,w:number,h:number,r?:number}} rect
   * @param {Function} drawFn
   */
  _drawCard(rect, drawFn) {
    const { ctx } = this;
    // 老基础库 / 测试桩可能没有 clip/arcTo：退化为直角绘制，视觉降级但几何与调用不变
    if (typeof ctx.clip !== 'function' || typeof ctx.arcTo !== 'function') {
      drawFn();
      return;
    }
    const r = Math.max(2, Math.min(rect.r === undefined ? 8 : rect.r, rect.w / 2, rect.h / 2));
    ctx.save();
    this._roundRectPath(rect.x, rect.y, rect.w, rect.h, r);
    ctx.clip();
    try {
      drawFn();
    } finally {
      ctx.restore();
    }
  }

  /**
   * 悬浮卡片：建立 UI 与背景的前后景层次。
   * 先在卡片矩形外扩一圈画柔和深色投影（不裁切、不落进 clip），
   * 再交给 _drawCard 用原有几何/fillRect 画卡片本体——测试断言与点击命中均不变。
   * 仅用于大厅；老基础库无 arcTo/fill 时静默跳过投影，视觉降级但不报错。
   */
  _drawRaisedCard(rect, drawFn) {
    const { ctx } = this;
    const r = Math.max(2, Math.min(rect.r === undefined ? 8 : rect.r, rect.w / 2, rect.h / 2));
    if (typeof ctx.arcTo === 'function' && typeof ctx.fill === 'function') {
      ctx.save();
      // 2026-11-21 轮廓均匀化：旧厚底只在 rect.y+4 向下偏移一层，
      // 导致下缘比上/左/右粗 4px（按钮/卡片"一边粗一边细"的根因）。
      // 改为四边各外扩 2px 的对称深色底 + 无方向偏移的柔光阴影，
      // 保留前后景分离又让四边描边等宽。
      const pad = 2;
      ctx.fillStyle = 'rgba(22, 48, 79, 0.22)';
      this._roundRectPath(rect.x - pad, rect.y - pad, rect.w + pad * 2, rect.h + pad * 2, r + pad);
      ctx.fill();
      // 柔和阴影：无方向偏移，四边等量晕开
      ctx.shadowColor = 'rgba(20, 48, 84, 0.26)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      // 2026-11-24 夜色统一：旧纯白垫底会让半透夜色卡叠成灰白板，
      // 改深靛蓝垫底；实色卡面（主 CTA 等）由 paint 覆盖，视觉不变。
      ctx.fillStyle = 'rgba(24,44,74,0.88)';
      this._roundRectPath(rect.x, rect.y, rect.w, rect.h, r);
      ctx.fill();
      ctx.restore();
    }
    this._drawCard(rect, drawFn);
  }

  /**
   * 信息胶囊底板：给「直接压在地图/天空上的裸文字」加一层云白承载区，
   * 让文字/图标与复杂背景分离。只画底板，不碰文字——调用方照常 ctx.fillText，
   * 因此测试的 fillText 断言与点击命中都不受影响。
   * @param {number} cx 文字水平中心
   * @param {number} cy 文字垂直中心
   * @param {string} text 文字内容（用于估算胶囊宽度）
   * @param {string} font 与文字一致的 font 字符串（用于解析字号）
   * @param {{padX?:number,padY?:number,border?:string,tint?:string}} opts
   *        tint: 底色来源色（轮廓/内容色），会派生同色系淡底；缺省用 border。
   */
  _drawTextPillBg(cx, cy, text, font, opts) {
    const { ctx } = this;
    const o = opts || {};
    const padX = o.padX === undefined ? 9 : o.padX;
    const padY = o.padY === undefined ? 3 : o.padY;
    const border = o.border || 'rgba(43,74,111,0.32)';
    const tint = o.tint || border;
    let fontSize = 12;
    const fm = /(\d+(?:\.\d+)?)px/.exec(font || '');
    if (fm) fontSize = parseFloat(fm[1]);
    let tw = fontSize * String(text || '').length * 0.82;
    if (typeof ctx.measureText === 'function') {
      ctx.save();
      ctx.font = font;
      const mt = ctx.measureText(text);
      if (mt && mt.width) tw = mt.width;
      ctx.restore();
    }
    const pillW = Math.min(this.screenWidth - 12, tw + padX * 2);
    const pillH = fontSize + padY * 2;
    const x = cx - pillW / 2;
    const y = cy - pillH / 2;
    const r = Math.min(pillH / 2, 12);
    // 薄厚底：与悬浮卡片同一视觉语言，但更轻
    if (typeof ctx.arcTo === 'function' && typeof ctx.fill === 'function') {
      ctx.save();
      ctx.fillStyle = 'rgba(22,48,79,0.16)';
      this._roundRectPath(x, y + 2, pillW, pillH, r);
      ctx.fill();
      ctx.restore();
    }
    this._drawCard({ x, y, w: pillW, h: pillH, r }, () => {
      ctx.fillStyle = tintOf(tint, 0.10);
      ctx.fillRect(x, y, pillW, pillH);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, pillW, pillH);
    });
  }

  // ===================== 统一纵向栅格 L-SCALE（方案 M1）=====================
  // 子界面没有底部导航（大厅独有），用独立一套三段栅格，所有屏共用同一基线：
  //   状态带 8→60 / 内容区 72→h-80 / 操作带 h-80→h-16，安全底 16。
  // 设计稿见 docs/archive/ui/layout-grid.html，规格见 docs/archive/ui/UI-LAYOUT-PLAN.md §1。
  // 纯计算、不依赖 ctx，渲染与命中两侧都可读，杜绝各屏自填 88/90/95 三套顶边。
  static L_SCALE(w, h) {
    const sw = Number(w) || 375;
    const sh = Number(h) || 667;
    const STATUS_Y = 8;
    const STATUS_H = 52;
    const CONTENT_TOP = 72;
    const FOOTER_H = 56;
    const FOOTER_GAP = 16;
    const CONTENT_BOTTOM = sh - 80; // = h - FOOTER_GAP - FOOTER_H - 8
    const SIDE = 16;
    const tier = (sw <= 360 || sh <= 640) ? 'S' : (sw <= 400 ? 'M' : 'L');
    // 主 CTA：返回按钮右侧起步（BACK_BTN.x + w + 12），右留 SIDE
    const ctaX = BACK_BTN.x + BACK_BTN.w + 12;
    const ctaW = Math.max(80, sw - ctaX - SIDE);
    const ctaY = sh - FOOTER_GAP - 48;
    return {
      w: sw, h: sh, tier,
      STATUS_Y, STATUS_H, CONTENT_TOP, FOOTER_H, FOOTER_GAP, CONTENT_BOTTOM, SIDE,
      statusRect: { x: SIDE, y: STATUS_Y, w: sw - SIDE * 2, h: STATUS_H },
      contentRect: { x: SIDE, y: CONTENT_TOP, w: sw - SIDE * 2, h: Math.max(0, CONTENT_BOTTOM - CONTENT_TOP) },
      footerRect: { x: SIDE, y: sh - FOOTER_GAP - FOOTER_H, w: sw - SIDE * 2, h: FOOTER_H },
      ctaRect: { x: ctaX, y: ctaY, w: ctaW, h: 48 },
    };
  }

  /** 标题胶囊左限：资源栏簇右缘 + 8 呼吸位。渲染侧算好传给 _screenHeader，保证命中/绘制同源。 */
  static headerLeftLimit(values, w) {
    const layout = resourceBarLayout(values || [], w, w - 103);
    return BACK_BTN.x + layout.clusterW + 8;
  }

  /**
   * 任务 / 成就 / 通行证共用的一键领取按钮几何：屏幕右下角，与返回按钮同一底边。
   * 水平 x=W-116..W-16，与返回按钮 x=16..96 相距至少 218px，绝不重叠；
   * 垂直 y=H-48..H-16，落在滚动裁剪底之下，因此绘制必须放在 _endScrollClip 之后。
   * 渲染与 Game 命中共用本方法返回的同一 rect。
   */
  static claimAllButtonLayout(screenW, screenH) {
    const w = 100, h = 32, edge = 16;
    return { x: screenW - edge - w, y: screenH - BACK_BTN.bottom - h, w, h };
  }

  // ===================== 子界面统一骨架 ScreenShell =====================
  // 规格见 docs/archive/ui/UI-SCREENS.md §3：夜景舞台底 + 云白厚底卡 + 海军蓝文字三级。
  // 全部为纯绘制，不改 Layout 几何、不改点击命中；各界面按制作顺序逐个接入。

  /**
   * 子界面统一背景：直接复用大厅底图（`bg/lobby_bg`），再叠一层压暗层当「舞台底」。
   *
   * 为什么不各自画渐变：大厅是深靛夜景，子界面若用天蓝→云白，切换时色调割裂。
   * 共用同一张底图后，远山/雾面/云海的层次在子界面同样成立，只是被压暗，
   * 让云白内容卡成为唯一亮面——背景负责氛围，卡片负责信息。
   *
   * @param {string} [bgKey] 覆盖底图 key（默认 SCREEN_BG[screen]）
   * @param {number} [artAlpha] 底图不透明度，缺省取 features.artSubpageBgAlpha
   */
  _screenBg(bgKey, artAlpha) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const a = artAlpha === undefined ? ArtSystem.subpageBgAlpha : artAlpha;

    // 兜底底色：底图未加载 / 加载失败时不能露出白底
    ctx.fillStyle = SUBPAGE_BG_FALLBACK;
    ctx.fillRect(0, 0, w, h);

    const drawn = a > 0 && this._art(bgKey || this._screenBgKey(), 0, 0, w, h, { fit: 'cover', alpha: a });
    if (!drawn) {
      // 底图缺失时退化为一层夜景渐变，至少保持「深底 + 云白卡」的对比关系
      if (typeof ctx.createLinearGradient === 'function') {
        const fb = ctx.createLinearGradient(0, 0, 0, h);
        fb.addColorStop(0, '#0B1424');
        fb.addColorStop(0.55, '#16243A');
        fb.addColorStop(1, '#0A1220');
        ctx.fillStyle = fb;
      } else {
        ctx.fillStyle = SUBPAGE_BG_FALLBACK;
      }
      ctx.fillRect(0, 0, w, h);
    }

    // 压暗层：中段留亮（保住远山与雾面层次），两端沉下去托住资源栏与底部按钮
    if (typeof ctx.createLinearGradient === 'function') {
      const veil = ctx.createLinearGradient(0, 0, 0, h);
      veil.addColorStop(0, 'rgba(6, 14, 28, 0.52)');
      veil.addColorStop(0.42, 'rgba(6, 14, 28, 0.24)');
      veil.addColorStop(0.72, 'rgba(6, 14, 28, 0.34)');
      veil.addColorStop(1, 'rgba(6, 14, 28, 0.58)');
      ctx.fillStyle = veil;
    } else {
      ctx.fillStyle = 'rgba(6, 14, 28, 0.34)';
    }
    ctx.fillRect(0, 0, w, h);
  }

  /**
   * 子界面标题胶囊：云白厚底，居中标题 + 可选强调竖条。
   * 只画标题与底板，不改原有标题 baseline 语义（调用方不再单独 fillText）。
   * @param {string} title
   * @param {{cy?:number, accent?:string, icon?:string}} [opts]
   */
  _screenHeader(title, opts) {
    const { ctx } = this;
    const o = opts || {};
    const w = this.screenWidth;
    const text = String(title || '');
    const fontSize = o.fontSize || 17;
    const font = `bold ${fontSize}px sans-serif`;
    let tw = fontSize * text.length * 0.9;
    if (typeof ctx.measureText === 'function') {
      ctx.save();
      ctx.font = font;
      const mt = ctx.measureText(text);
      if (mt && mt.width) tw = mt.width;
      ctx.restore();
    }
    const padX = o.accent ? 16 : 18;
    // 标题在「资源栏簇右缘 → 右安全边」区间居中，不再全屏居中（方案 M1，关闭 G1）。
    // leftLimit 由调用方按 resourceBarLayout 真实结果传入；未传时用最窄簇(120)估算，
    // 保证即使漏传也不会压到货币格。删掉原 w<380→104 硬编码，三档共用同一算法。
    const leftLimit = o.leftLimit === undefined
      ? (BACK_BTN.x + Math.min(120, w - BACK_BTN.x - 95) + 8)
      : o.leftLimit;
    const rightLimit = o.rightLimit === undefined ? RenderSystem.L_SCALE(w, this.screenHeight).SIDE : o.rightLimit;
    const availW = Math.max(80, w - leftLimit - rightLimit);
    const pillW = Math.min(availW, tw + padX * 2);
    const pillH = 34;
    const S = RenderSystem.L_SCALE(w, this.screenHeight);
    const cy = o.cy === undefined ? S.STATUS_Y + S.STATUS_H / 2 - 4 : o.cy;
    // 2026-11-21 栅格收口：标题胶囊右缘统一贴右安全边（SIDE=16，430 屏 x=414），
    // 不再按可用区居中——短标题会留出一大段右空隙。左缘按胶囊实际宽度回退，
    // 且被 availW 兜底（资源栏簇很宽时也不会压到货币格）。
    const x = w - rightLimit - pillW;
    const cx = x + pillW / 2;
    const y = cy - pillH / 2;
    // 缓存本帧标题几何：遮罩（资源栏暗条 / 模态层）之后由 redrawTopChrome 原样重绘到最前
    this._lastHeader = { title: text, opts: { ...o, cy, leftLimit, rightLimit } };

    const paintHeader = () => {
      ctx.fillStyle = 'rgba(20,38,68,0.94)';
      ctx.fillRect(x, y, pillW, pillH);
      if (o.accent) {
        ctx.fillStyle = o.accent;
        ctx.fillRect(x + 8, y + 9, 4, pillH - 18);
      }
    };
    const headerRect = { x, y, w: pillW, h: pillH, r: 12 };
    // 遮罩后重绘走无阴影版本，避免与原绘制的抬起阴影叠加把标题底板压成硬块
    if (o.noShadow) this._drawCard(headerRect, paintHeader);
    else this._drawRaisedCard(headerRect, paintHeader);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = NIGHT.title;
    ctx.font = font;
    ctx.fillText(text, cx + (o.accent ? 4 : 0), cy + 1);
  }

  /**
   * 大厅右上角设置按钮：几何与 Game 命中（x∈[w-45,w-10], y∈[10,40]）同源。
   * 抽成独立方法供 drawLobby 与遮罩后的顶栏重绘共用，保证两处像素完全一致。
   * 始终位于所有顶部遮罩之前，任何状态（含设置/公告/账号面板打开）都保持常态亮度。
   */
  _drawLobbySettingButton() {
    const { ctx } = this;
    const w = this.screenWidth;
    const rect = { x: w - 45, y: 10, w: 35, h: 30, r: 9 };
    this._cardBg(rect, { tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
    if (!this._artIcon(ART_PREFIXES.hud, 'setting', rect.x + rect.w / 2, rect.y + rect.h / 2, 18, 1)) {
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚙', rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
    }
  }

  /**
   * 模态遮罩之后重绘顶栏：大厅设置按钮 + 当前界面右上角标题胶囊。
   * 只重绘本帧已经画过的元素，不改几何、不改命中；每帧统一调用，避免阴影重复叠加。
   */
  redrawTopChrome(gameState) {
    const state = gameState || {};
    // 设置按钮与标题同属顶部 chrome，统一置于遮罩之前、保持常态亮度。
    // 此前设置/公告/账号面板打开时传 dim=true(alpha 0.6) 手动压暗，等于把它退回遮罩之后；
    // 用户要求「放到遮罩图层前面」——所有模态下一律常亮重绘，入口始终清晰可辨。
    if (state.screenState === 'lobby') this._drawLobbySettingButton();
    const cached = this._lastHeader;
    // noShadow：遮罩后再画一遍卡面本体即可，抬起阴影只保留首次绘制的那层
    if (cached) this._screenHeader(cached.title, { ...cached.opts, noShadow: true });
  }

  /**
   * 区块标题：左侧 3px 竖条 + 12px bold 海军蓝，可选右侧弱提示。
   * @param {string} text 主标题
   * @param {number} x 左边界
   * @param {number} y 文字垂直中心
   * @param {{accent?:string, hint?:string, hintRight?:number}} [opts]
   */
  _sectionLabel(text, x, y, opts) {
    const { ctx } = this;
    const o = opts || {};
    const accent = o.accent || UI_THEME.skyDeep;
    // 子界面底已改为大厅夜景：标题直接压背景，必须用浅色；压在云白卡内时传 onLight
    const onLight = !!o.onLight;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y - 7, 3, 14);
    ctx.fillStyle = onLight ? UI_THEME.navy : ON_DARK.title;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(text, x + 8, y);
    if (o.hint) {
      ctx.textAlign = 'right';
      ctx.fillStyle = onLight ? 'rgba(22,48,79,0.45)' : ON_DARK.hint;
      ctx.font = '9px sans-serif';
      ctx.fillText(o.hint, o.hintRight === undefined ? this.screenWidth - 15 : o.hintRight, y);
      ctx.textAlign = 'left';
    }
  }

  /**
   * 内容卡底：圆角卡面 + 可选左侧/顶部强调色条（底色由调用方 tint 决定）。
   * 只负责底板，卡内内容仍由调用方按原几何绘制（因此点击命中完全不变）。
   * @param {{x:number,y:number,w:number,h:number,r?:number}} rect
   * @param {{tint?:string, border?:string, edge?:string, edgeSide?:'left'|'top', dashed?:boolean}} [opts]
   */
  _cardBg(rect, opts) {
    const { ctx } = this;
    const o = opts || {};
    const r = o.r === undefined ? 12 : o.r;
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;

    const paint = () => {
      // 2026-11-23：可选竖向渐变底（[topColor, bottomColor]），用于夜色兵种卡等需要
      // 明暗层次的卡面；未传则沿用纯色 tint，对既有调用方零影响。
      if (o.tintGradient && o.tintGradient.length >= 2 && typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, o.tintGradient[0]);
        g.addColorStop(1, o.tintGradient[1]);
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = o.tint || 'rgba(255,255,255,0.90)';
      }
      ctx.fillRect(x, y, cw, ch);
      if (o.edge) {
        ctx.fillStyle = o.edge;
        if (o.edgeSide === 'top') ctx.fillRect(x, y, cw, 3);
        else ctx.fillRect(x, y, 3, ch);
      }
    };

    // flat：只画平面底，不带厚底与投影。
    // 用于「容器底 / 空槽位」这类本该比内容更弱的面——_drawRaisedCard 的垫底与投影
    // 只服务于悬浮层次，容器底不需要这层额外厚度。
    if (o.flat) {
      if (typeof ctx.arcTo === 'function') {
        ctx.save();
        this._roundRectPath(x, y, cw, ch, Math.max(2, Math.min(r, cw / 2, ch / 2)));
        ctx.clip();
        paint();
        ctx.restore();
      } else {
        paint();
      }
    } else {
      this._drawRaisedCard({ x, y, w: cw, h: ch, r }, paint);
    }
    if (o.border) {
      // 老基础库没有 arcTo：退化为直角描边，视觉降级但绝不能让整个界面抛错
      if (typeof ctx.arcTo === 'function') {
        ctx.save();
        // 2026-11-23 轮廓修复：路径整体内缩 1px + 2px 线宽，让描边完整落在卡面内。
        // 旧实现把 1px 线压在填充边界上，外侧半条落进深色背景几乎不可见，
        // 圆角处曲率大最明显——表现为"轮廓断续、圆角出不来"。
        const inset = 1.5;
        const iw = Math.max(2, cw - inset * 2), ih = Math.max(2, ch - inset * 2);
        this._roundRectPath(x + inset, y + inset, iw, ih,
          Math.max(1, Math.min(r - inset, iw / 2, ih / 2)));
        ctx.strokeStyle = o.border;
        ctx.lineWidth = 2.5; // 2026-11-23：2→2.5px 加粗，深底上轮廓更清晰
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = o.border;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, cw, ch);
      }
    }
  }

  /**
   * 主 CTA 按钮：明黄→活力橙竖渐变 + 云白描边 + 深棕文字。
   * @param {{x:number,y:number,w:number,h:number,r?:number}} rect
   * @param {string} label
   * @param {{disabled?:boolean, labelY?:number, labelFontSize?:number}} [opts] labelY 为文案中心相对按钮顶部的偏移（默认垂直居中）；labelFontSize 默认 16
   */
  _primaryButton(rect, label, opts) {
    const { ctx } = this;
    const o = opts || {};
    const r = rect.r === undefined ? 14 : rect.r;
    const x = rect.x, y = rect.y, bw = rect.w, bh = rect.h;
    const labelY = o.labelY === undefined ? y + bh / 2 + 1 : y + o.labelY;
    const labelFont = o.labelFontSize === undefined ? 16 : o.labelFontSize;
    if (o.disabled) {
      // 禁用态用平面暗块：亮灰块在夜景底上会显得"可点"，与语义相反
      this._cardBg({ x, y, w: bw, h: bh, r }, {
        tint: 'rgba(255,255,255,0.14)',
        border: 'rgba(234,248,255,0.20)',
        flat: true,
      });
      ctx.fillStyle = 'rgba(234,248,255,0.45)';
      ctx.font = `bold ${labelFont}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + bw / 2, labelY);
      return;
    }
    this._drawRaisedCard(rect, () => {
      if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(0, y, 0, y + bh);
        g.addColorStop(0, UI_THEME.gold);
        g.addColorStop(1, UI_THEME.orange);
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = UI_THEME.gold;
      }
      ctx.fillRect(x, y, bw, bh);
    });
    // 白描边：老基础库无 arcTo 时退化为直角描边，绝不抛错（覆盖层 also 复用本组件）
    ctx.save();
    if (typeof ctx.arcTo === 'function') {
      // 2026-11-23：同 _cardBg，描边内缩 1px 保证四边与圆角完整贴在按钮内侧
      const iw = Math.max(2, bw - 3), ih = Math.max(2, bh - 3);
      this._roundRectPath(x + 1.5, y + 1.5, iw, ih, Math.max(1, Math.min(r - 1.5, iw / 2, ih / 2)));
      ctx.strokeStyle = 'rgba(255,255,255,0.96)';
      ctx.lineWidth = 2.5; // 2026-11-23：2→2.5px 加粗
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.96)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, bw, bh);
    }
    ctx.restore();
    ctx.fillStyle = '#4A2A00';
    ctx.font = `bold ${labelFont}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + bw / 2, labelY);
  }

  /**
   * 次级按钮：夜色卡底 + 浅蓝描边与浅色文字，语义为「取消 / 返回」而非主行动。
   * 2026-11-24 夜色统一：旧云白按钮在夜景里是刺眼白块，与布阵卡语言不一致。
   * 与 _primaryButton 共用几何参数，老基础库无 arcTo 时退化为直角，绝不抛错。
   */
  _secondaryButton(rect, label, opts) {
    const { ctx } = this;
    const o = opts || {};
    const r = rect.r === undefined ? 12 : rect.r;
    const x = rect.x, y = rect.y, bw = rect.w, bh = rect.h;
    // 2026-11-23：描边统一交给 _cardBg（内缩 1px + 2px），
    // 旧实现在这里又 stroke 一次，双重描边导致深浅不均、圆角处发虚。
    this._cardBg({ x, y, w: bw, h: bh, r }, {
      tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
      border: o.border || NIGHT.border,
      flat: true,
    });
    ctx.fillStyle = o.color || NIGHT.title;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + bw / 2, y + bh / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 进度条：低饱和槽底 + 强调色填充（任务 / 通行证 / 科技 / 图鉴等所有进度复用）。
   * 只画底板与填充，不改调用方几何；ratio 自动夹在 0~1。
   * @param {{x:number,y:number,w:number,h:number}} rect
   * @param {number} ratio 0~1
   * @param {{color?:string, track?:string, r?:number}} [opts]
   */
  _progressBar(rect, ratio, opts) {
    const { ctx } = this;
    const o = opts || {};
    const x = rect.x, y = rect.y, bw = rect.w, bh = rect.h;
    const r = Math.max(1, Math.min(bh / 2, o.r === undefined ? bh / 2 : o.r));
    const v = Math.max(0, Math.min(1, Number(ratio) || 0));
    const track = o.track || 'rgba(90,130,175,0.30)';
    const fill = o.color || UI_THEME.skyDeep;
    if (typeof ctx.arcTo !== 'function') {
      ctx.fillStyle = track;
      ctx.fillRect(x, y, bw, bh);
      if (v > 0) {
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, bw * v, bh);
      }
      return;
    }
    ctx.save();
    this._roundRectPath(x, y, bw, bh, r);
    ctx.fillStyle = track;
    ctx.fill();
    ctx.restore();
    if (v > 0) {
      ctx.save();
      // 填充段最小宽度取一个条高，避免 1% 时视觉上「消失」
      this._roundRectPath(x, y, Math.max(bh, bw * v), bh, r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * 分段页签：云白胶囊底 + 激活项强调色实底药丸。
   * 用于商店品类、排行榜分类、任务/成就切换等「同一屏内多列表」的场景。
   * 返回值与各段几何一致，调用方可直接用来对齐原有命中框。
   * @param {{x:number,y:number,w:number,h:number}} rect 页签整条区域（不含外扩内边距）
   * @param {string[]} labels
   * @param {number} activeIndex
   * @param {{accent?:string}} [opts]
   * @returns {Array<{x:number,y:number,w:number,h:number,cx:number}>}
   */
  _tabs(rect, labels, activeIndex, opts) {
    const { ctx } = this;
    const o = opts || {};
    const accent = o.accent || UI_THEME.skyDeep;
    const list = Array.isArray(labels) ? labels : [];
    const n = Math.max(1, list.length);
    const gap = 4;
    const segW = (rect.w - gap * (n - 1)) / n;
    const cells = [];

    // 整体槽底：夜色半透胶囊，托住所有页签
    this._cardBg(
      { x: rect.x - 4, y: rect.y - 4, w: rect.w + 8, h: rect.h + 8, r: (rect.h + 8) / 2 },
      { tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.borderDim }
    );

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const x = rect.x + i * (segW + gap);
      const isActive = i === activeIndex;
      if (isActive) {
        if (typeof ctx.arcTo === 'function') {
          ctx.save();
          this._roundRectPath(x, rect.y, segW, rect.h, rect.h / 2);
          ctx.fillStyle = accent;
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = accent;
          ctx.fillRect(x, rect.y, segW, rect.h);
        }
      }
      ctx.fillStyle = isActive ? '#FFFFFF' : NIGHT.hint;
      ctx.font = isActive ? 'bold 13px sans-serif' : '12px sans-serif';
      ctx.fillText(list[i], x + segW / 2, rect.y + rect.h / 2 + 1);
      cells.push({ x, y: rect.y, w: segW, h: rect.h, cx: x + segW / 2 });
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    return cells;
  }

  /**
   * 列表行底（任务 / 成就 / 排行榜通用）：云白卡 + 可选左侧强调条 + 可选交错底色。
   * 只画底板，行内图标/文字/按钮由调用方按原几何绘制。
   * @param {{x:number,y:number,w:number,h:number,r?:number}} rect
   * @param {{alt?:boolean, tint?:string, border?:string, edge?:string, edgeSide?:'left'|'top', r?:number}} [opts]
   */
  _listRow(rect, opts) {
    const o = opts || {};
    this._cardBg(rect, {
      tintGradient: o.tint ? null : (o.alt ? NIGHT.cardSoft : NIGHT.card),
      tint: o.tint || NIGHT.solid,
      border: o.border || NIGHT.borderDim,
      edge: o.edge || null,
      edgeSide: o.edgeSide || 'left',
      r: o.r === undefined ? 12 : (rect.h <= 32 ? 8 : o.r),
    });
    // leading 名次槽：方案 M2 要求 _listRow 支持 leading:'rank'。名次文字在两档都画，
    // compact 只额外把圆角收到 8px、字号调到 11px。行内其他内容仍由调用方按原几何绘制。
    if (o.leadingText !== undefined || o.compact) {
      const { ctx } = this;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = NIGHT.body;
      ctx.font = `${o.compact ? 11 : 13}px sans-serif`;
      if (o.leadingText !== undefined) ctx.fillText(String(o.leadingText), rect.x + 10, rect.y + rect.h / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  /**
   * 商品卡（方案 M2）：云白卡 + 图标位 + 名称/副文 + 价格或购买按钮 + 可选「免费」角标。
   * 全部文字与孔洞按 rect 相对定位，调用方只需给卡几何与商品数据，不改点击命中。
   * @param {{x,y,w,h}} rect
   * @param {{icon?:string,name:string,desc?:string,price?:string,button?:string,
   *          free?:boolean,disabled?:boolean,iconKey?:string}} item
   */
  _goodsCard(rect, item) {
    const { ctx } = this;
    const d = item || {};
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;
    this._cardBg(rect, {
      tintGradient: NIGHT.card, tint: NIGHT.solid,
      border: d.disabled ? NIGHT.borderDim : 'rgba(255,210,63,0.42)',
      r: 12,
    });
    const iconS = Math.min(48, ch - 20);
    const iconX = x + 10, iconY = y + 10;
    // 图标位：贴图优先，未加载画云白凹槽占位，绝不出现裸 emoji
    const drawn = d.iconKey ? this._artIcon(d.iconKey.icon, d.iconKey.name, iconX + iconS / 2, iconY + iconS / 2, iconS * 0.8) : false;
    if (!drawn) {
      this._cardBg({ x: iconX, y: iconY, w: iconS, h: iconS, r: 8 },
        { tint: 'rgba(90,130,175,0.22)', flat: true });
      if (d.icon) {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = `${Math.round(iconS * 0.42)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.icon, iconX + iconS / 2, iconY + iconS / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
    }
    const tx = x + 68;
    const tw = Math.max(20, cw - 78);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = d.disabled ? NIGHT.hint : NIGHT.title;
    ctx.font = 'bold 12px sans-serif';
    this._fitText(String(d.name || ''), tx, y + 16, tw, 12);
    if (d.desc) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px sans-serif';
      this._fitText(String(d.desc), tx, y + 33, tw, 9);
    }
    // 价格文案或购买按钮
    const btnW = Math.min(76, tw);
    const btnH = 26;
    const bx = tx, by = y + ch - btnH - 10;
    if (d.button) {
      if (d.disabled) {
        this._cardBg({ x: bx, y: by, w: btnW, h: btnH, r: 8 },
          { tint: 'rgba(90,130,175,0.22)', flat: true, border: NIGHT.borderDim });
        ctx.fillStyle = NIGHT.hint;
      } else {
        this._cardBg({ x: bx, y: by, w: btnW, h: btnH, r: 8 },
          { tint: d.free ? UI_THEME.gold : UI_THEME.skyDeep, flat: true });
        ctx.fillStyle = d.free ? '#4A2A00' : '#FFFFFF';
      }
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.button), bx + btnW / 2, by + btnH / 2 + 1);
      ctx.textAlign = 'left';
    } else if (d.price) {
      ctx.fillStyle = UI_THEME.gold;
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(String(d.price), bx, by + btnH / 2);
    }
    // 免费角标：左上明黄小旗，盖在卡边角
    if (d.free) {
      const tagW = 52, tagH = 20;
      if (typeof ctx.arcTo === 'function') {
        ctx.save();
        this._roundRectPath(x, y, tagW, tagH, Math.min(10, tagW / 2));
        ctx.fillStyle = UI_THEME.gold;
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = UI_THEME.gold;
        ctx.fillRect(x, y, tagW, tagH);
      }
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('免费', x + tagW / 2, y + tagH / 2 + 1);
      ctx.textAlign = 'left';
    }
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 科技节点卡（方案 M2）：品质竖条 + 图标位 + 名称 + Lv/MAX 角标 + 花费条。
   * state: 'locked' | 'available' | 'max'；三态只改描边/文字明度，几何不变。
   * @param {{x,y,w,h}} rect
   * @param {{name:string,state?:string,quality?:string,level?:number,cost?:string,icon?:string,iconKey?:object}} d
   */
  _nodeCard(rect, d) {
    const { ctx } = this;
    d = d || {};
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;
    const state = d.state || 'available';
    const locked = state === 'locked';
    const max = state === 'max';
    this._cardBg(rect, {
      tintGradient: NIGHT.card, tint: NIGHT.solid,
      border: locked ? NIGHT.borderDim : (max ? 'rgba(74,222,128,0.55)' : 'rgba(255,210,63,0.55)'),
      r: 12,
    });
    // 左侧 4px 品质竖条
    ctx.fillStyle = d.quality || UI_THEME.skyDeep;
    ctx.fillRect(x, y, 4, ch);
    const iconS = Math.min(40, ch - 40);
    const ix = x + 12, iy = y + 12;
    const drawn = d.iconKey ? this._artIcon(d.iconKey.icon, d.iconKey.name, ix + iconS / 2, iy + iconS / 2, iconS * 0.8) : false;
    if (!drawn) {
      this._cardBg({ x: ix, y: iy, w: iconS, h: iconS, r: 8 },
        { tint: 'rgba(90,130,175,0.22)', flat: true });
      if (d.icon) {
        ctx.fillStyle = locked ? NIGHT.hint : NIGHT.body;
        ctx.font = `${Math.round(iconS * 0.42)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.icon, ix + iconS / 2, iy + iconS / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
    }
    const tx = x + 60;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = locked ? NIGHT.hint : NIGHT.title;
    ctx.font = 'bold 12px sans-serif';
    this._fitText(String(d.name || ''), tx, y + 22, Math.max(20, cw - 130), 12);
    // 右上 Lv / MAX 角标
    const badgeW = 30, badgeH = 16;
    const bgx = x + cw - badgeW - 8, bgy = y + 8;
    ctx.fillStyle = max ? 'rgba(74,222,128,0.22)' : 'rgba(90,130,175,0.28)';
    if (typeof ctx.arcTo === 'function') {
      ctx.save();
      this._roundRectPath(bgx, bgy, badgeW, badgeH, 6);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillRect(bgx, bgy, badgeW, badgeH);
    }
    ctx.fillStyle = max ? '#4ADE80' : NIGHT.body;
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(max ? 'MAX' : `Lv${d.level || 1}`, bgx + badgeW / 2, bgy + badgeH / 2 + 1);
    ctx.textAlign = 'left';
    // 底部花费条
    const barW = cw - 24, barH = 22, barX = x + 12, barY = y + ch - barH - 10;
    if (locked) {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: 'rgba(90,130,175,0.22)', flat: true });
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('前置未解锁', barX + barW / 2, barY + barH / 2 + 1);
    } else if (max) {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: 'rgba(74,222,128,0.22)', flat: true });
      ctx.fillStyle = '#4ADE80';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('已满级', barX + barW / 2, barY + barH / 2 + 1);
    } else {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: UI_THEME.gold, flat: true });
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.cost || ''), barX + barW / 2, barY + barH / 2 + 1);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 通行证奖励格（方案 M2）：四态（locked/claimable/claimed/premiumLock），
   * 可领态顶部 3px 明黄亮条，已领压暗显示「已领取」，高级锁走暗底 + 小锁文案。
   * @param {{x,y,w,h}} rect
   * @param {{label:string,state?:string}} d
   */
  _rewardCell(rect, d) {
    const { ctx } = this;
    d = d || {};
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;
    const state = d.state || 'locked';
    const premium = state === 'premiumLock';
    const claimed = state === 'claimed';
    const claimable = state === 'claimable';
    this._cardBg(rect, {
      tintGradient: claimable ? NIGHT.card : NIGHT.cardSoft,
      tint: NIGHT.solid,
      border: claimable ? 'rgba(255,210,63,0.65)' : (premium ? NIGHT.borderDim : NIGHT.border),
      flat: true,
      r: 8,
    });
    if (claimable) {
      ctx.fillStyle = UI_THEME.gold;
      ctx.fillRect(x, y, cw, 3);
    }
    // premium 态：加明黄小锁图标 + 深色文字，替代原来整列发虚的浅灰块（文案不变）
    if (premium && typeof ctx.arc === 'function') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + 16, y + ch / 2, 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,210,63,0.85)';
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('锁', x + 16, y + ch / 2 + 1);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = premium ? NIGHT.hint : (claimable ? NIGHT.title : NIGHT.body);
    ctx.font = `${claimable ? 'bold ' : ''}10px sans-serif`;
    const text = premium ? '需高级' : (claimed ? '已领取' : (claimable ? `${d.label || ''} · 领` : String(d.label || '')));
    this._fitText(text, x + cw / 2 + (premium ? 6 : 0), y + ch / 2, cw - (premium ? 18 : 6), 10, 'center');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 排行榜行（方案 M2）：名次槽 + 头像位 + 名称/副文 + 数值，前三名升格高亮。
   * @param {{x,y,w,h}} rect
   * @param {{rank:number,name:string,sub?:string,value:string,self?:boolean}} d
   */
  _rankRow(rect, d) {
    const { ctx } = this;
    d = d || {};
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;
    const rank = Math.max(1, Number(d.rank) || 1);
    const self = !!d.self;
    const top3 = rank <= 3;
    this._cardBg(rect, {
      tintGradient: self ? ['rgba(78,66,36,0.94)', 'rgba(40,34,20,0.97)'] : NIGHT.cardSoft,
      tint: self ? 'rgba(40,34,20,0.97)' : NIGHT.solid,
      border: self ? 'rgba(255,210,63,0.65)' : NIGHT.borderDim,
      edge: self ? UI_THEME.gold : null,
      edgeSide: 'left',
      flat: true,
      r: 10,
    });
    // 名次槽 32：前三金银铜圆角底，4 名后纯数字
    const rankX = x + 8, rankW = 32, rankY = y + (ch - 26) / 2;
    if (top3) {
      const medal = ['#FFD23F', '#C7D2E0', '#E8A838'][rank - 1];
      ctx.fillStyle = medal;
      if (typeof ctx.arcTo === 'function') {
        ctx.save();
        this._roundRectPath(rankX, rankY, rankW, 26, 8);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillRect(rankX, rankY, rankW, 26);
      }
      ctx.fillStyle = '#4A2A00';
    } else {
      ctx.fillStyle = NIGHT.body;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(String(rank), rankX + rankW / 2, rankY + 13);
    // 头像位 36
    const avS = Math.min(36, ch - 12);
    const avX = x + 48, avY = y + (ch - avS) / 2;
    ctx.fillStyle = 'rgba(90,130,175,0.28)';
    if (typeof ctx.arcTo === 'function') {
      ctx.save();
      this._roundRectPath(avX, avY, avS, avS, 8);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillRect(avX, avY, avS, avS);
    }
    const tx = avX + avS + 8;
    ctx.textAlign = 'left';
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 12px sans-serif';
    this._fitText(self ? '我' : String(d.name || ''), tx, y + ch / 2 - 7, Math.max(20, cw - (tx - x) - 90), 12);
    if (d.sub) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px sans-serif';
      this._fitText(String(d.sub), tx, y + ch / 2 + 9, Math.max(20, cw - (tx - x) - 90), 9);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = self ? UI_THEME.gold : '#7FC9EC';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(String(d.value || ''), x + cw - 12, y + ch / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 顶部数据条（方案 M2）：赛季名/标题 + 等级胶囊 + EXP 进度条，通行证与招募图鉴共用。
   * @param {{x,y,w,h}} rect
   * @param {{title:string,level?:string,ratio?:number,ratioText?:string,color?:string,onDark?:boolean}} d
   */
  _statStrip(rect, d) {
    const { ctx } = this;
    d = d || {};
    const x = rect.x, y = rect.y, cw = rect.w, ch = rect.h;
    this._cardBg(rect, { tintGradient: NIGHT.card, tint: NIGHT.solid, border: 'rgba(255,210,63,0.45)', r: 12 });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 14px sans-serif';
    this._fitText(String(d.title || ''), x + 16, y + ch / 2 - 8, cw - 120, 14);
    if (d.level) {
      const lx = x + cw - 76;
      ctx.fillStyle = UI_THEME.gold;
      if (typeof ctx.arcTo === 'function') {
        ctx.save();
        this._roundRectPath(lx, y + 10, 60, 22, 8);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillRect(lx, y + 10, 60, 22);
      }
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.level), lx + 30, y + 21);
      ctx.textAlign = 'left';
    }
    this._progressBar({ x: x + 16, y: y + ch - 22, w: cw - 32, h: 10 }, d.ratio || 0,
      { color: d.color || UI_THEME.skyDeep });
    if (d.ratioText) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.ratioText), x + cw / 2, y + ch - 17);
      ctx.textAlign = 'left';
    }
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 文本按可用宽自动缩放字号，超出则截断（部件页「行内文字不溢出」硬规则的落地）。
   * 只画文字，返回实际使用字号；measureText 不可用时按字宽估算。
   * @param {string} [baseline] 默认 middle；传 top 时 y 为文字上沿，避免压住卡片上边框
   */
  _fitText(text, x, y, maxW, size, align, baseline) {
    const { ctx } = this;
    if (!text) return size;
    let fs = size;
    const measure = (t) => {
      if (typeof ctx.measureText === 'function') {
        ctx.save(); ctx.font = `${fs}px sans-serif`;
        const mw = ctx.measureText(t); ctx.restore();
        return mw && mw.width ? mw.width : String(t).length * fs;
      }
      return String(t).length * fs * 0.9;
    };
    while (fs > 8 && measure(text) > maxW) fs -= 1;
    ctx.save();
    ctx.font = `bold ${fs}px sans-serif`;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = baseline || 'middle';
    // 仍超宽则逐字截断加省略号
    let out = String(text);
    if (measure(out) > maxW && typeof ctx.measureText === 'function') {
      while (out.length > 1 && measure(out + '…') > maxW) out = out.slice(0, -1);
      out += '…';
    }
    ctx.fillText(out, x, y);
    ctx.restore();
    return fs;
  }

  /**
   * 按当前字体真实宽度裁文本并加省略号（按 Unicode code point 迭代，emoji 不被劈开）。
   * 作为公告折行的最后兜底：布局层已按保守估算折行，这里防御字体度量差异。
   */
  _clipTextByWidth(text, maxW) {
    const { ctx } = this;
    const src = String(text || '');
    if (typeof ctx.measureText !== 'function' || ctx.measureText(src).width <= maxW) return src;
    const chars = Array.from(src);
    let out = '';
    for (const ch of chars) {
      if (ctx.measureText(out + ch + '…').width > maxW) break;
      out += ch;
    }
    return out + '…';
  }

  /**
   * 空态提示：居中图标 + 主文案 + 可选副文案（列表为空 / 未解锁 / 无数据）。
   * @param {number} cx @param {number} cy 图标中心
   * @param {string} text 主文案
   * @param {{icon?:string, hint?:string}} [opts]
   */
  _emptyState(cx, cy, text, opts) {
    const { ctx } = this;
    const o = opts || {};
    const onLight = !!o.onLight;
    // card:true 时先垫一张夜色卡，避免空态裸文字浮在夜景上显得悬空（非交互，不碰命中）
    if (o.card) {
      const ew = Math.min(280, this.screenWidth - 48), eh = 116;
      this._cardBg({ x: cx - ew / 2, y: cy - 46, w: ew, h: eh, r: 14 }, {
        r: 14, tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border,
      });
    }
    const iconDrawn = o.iconPrefix && o.iconName
      ? this._artIcon(o.iconPrefix, o.iconName, cx, cy - 4, 30, 0.9)
      : false;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!iconDrawn) {
      ctx.fillStyle = onLight ? 'rgba(43,74,111,0.26)' : (o.card ? 'rgba(126,170,220,0.30)' : 'rgba(234,248,255,0.24)');
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText(o.icon || '▤', cx, cy);
    }
    ctx.fillStyle = onLight ? 'rgba(22,48,79,0.58)' : (o.card ? NIGHT.title : ON_DARK.body);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(text, cx, cy + 34);
    if (o.hint) {
      ctx.fillStyle = onLight ? 'rgba(22,48,79,0.40)' : (o.card ? NIGHT.hint : ON_DARK.hint);
      ctx.font = '10px sans-serif';
      ctx.fillText(o.hint, cx, cy + 52);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // ===================== 美术资源层接入 =====================
  // 铁律：只负责「画」，不改任何 Layout 几何 / 点击命中；
  //       图片未加载、加载失败、环境不支持时一律返回 false，调用方继续程序化绘制。

  /** 画一张贴图，返回是否真的用图片绘制了 */
  _art(key, x, y, w, h, opts) {
    if (!this._artEnabled) return false;
    // 水印占位图总闸：未显式开启 artEffectDecor 时，拦截所有带水印的占位图前缀，
    // 让调用方的程序化兜底绘制接管（六边形/建筑汉字/粒子/云白卡等本就完整）。
    // 例外集合 UNREPLACED_WATERMARK_KEYS 保留为精确拦截结构；原水印资源已于 2026-11-30 删除，
    // 集合为空。后续若同名正式图回归，从集合移除对应 key 即可恢复显示，几何/命中全程不变。
    if (UNREPLACED_WATERMARK_KEYS.has(key) || (this._artEffectDecor !== true && isWatermarkArtKey(key))) return false;
    return ArtSystem.draw(this.ctx, key, x, y, w, h, opts);
  }

  /** 当前界面应使用的背景 key */
  _screenBgKey() {
    return SCREEN_BG[this._curScreen] || SCREEN_BG.playing;
  }

  /** 界面清屏后叠加占位底图（cover 等比裁切，正式素材可设 alpha=1） */
  _drawBackdrop(w, h, alpha) {
    const a = alpha === undefined ? ArtSystem.alpha : alpha;
    const ok = this._art(this._screenBgKey(), 0, 0, w, h, { fit: 'cover', alpha: a });

    // === 氛围叠层：bg/* 与 tiles/* 共 16 张按「界面 + 本局布局」选择 ===
    // 全部为低不透明度叠加，不删改任何既有绘制；未启用 / 图片失败静默跳过。
    if (!this._artEnabled || this._artLayerEnabled === false) return ok;
    const scale = typeof this._artLayerAlpha === 'number' ? this._artLayerAlpha : 1;
    if (scale <= 0) return ok;

    // 1) 界面专属氛围底图（lobby_fg / gacha_circle / bp_banner / match_panel / panel_bg）
    const sceneBg = BG_BY_SCREEN[this._curScreen];
    if (sceneBg && ART_INDEX[sceneBg]) {
      this._art(sceneBg, 0, 0, w, h, { fit: 'cover', alpha: 0.12 * scale });
    }

    // 2) 战斗态：按本局 layoutId 选 5 套地图色调（bg + tiles 各一张）+ 领土边界纹理
    if (this._curScreen === 'playing') {
      const tone = BATTLE_TONE_BY_LAYOUT[this._layoutId];
      if (tone) {
        if (ART_INDEX[tone[0]]) this._art(tone[0], 0, 0, w, h, { fit: 'cover', alpha: 0.10 * scale });
        if (ART_INDEX[tone[1]]) this._art(tone[1], 0, 0, w, h, { fit: 'cover', alpha: 0.08 * scale });
      }
      if (ART_INDEX[TERRITORY_EDGE]) {
        this._art(TERRITORY_EDGE, 0, h * 0.24, w, 48, { alpha: 0.10 * scale });
      }
    }
    return ok;
  }

  /** 六边形裁剪内贴图：方形素材被裁成六边形，不破坏 TL-01 轮廓 */
  _artHex(key, x, y, alpha) {
    const { ctx } = this;
    if (!this._artEnabled || !ArtSystem.available) return false;
    // 正式立体石砖（如 hex_bright）：自带六边形轮廓 + 厚度侧面，不能再裁剪。
    // 等比缩放贴入格子（solidBoardPlacement），保持顶面横扁比例不形变。
    if (SOLID_BOARD_KEYS.has(key)) {
      const p = solidBoardPlacement(x, y);
      return this._art(key, p.ox, p.oy, p.drawW, p.drawH,
        { alpha: alpha === undefined ? 0.92 : alpha });
    }
    ctx.save();
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.clip();
    const ok = this._art(key, x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2,
      { alpha: alpha === undefined ? 0.8 : alpha });
    ctx.restore();
    return ok;
  }

  /**
   * 建筑贴图：按 type/level 精确构造 key，不做模糊匹配。
   * 兵营若有 unitId（玩家上阵抽中 / 敌方补映射），优先显示该兵种专属兵营图；
   * 无 unitId 时回落 Lv1~4 通用骨架图。
   * @param {string} unitId 兵种 id（字符串，如 swordsman），可选
   */
  _artBuilding(type, level, isEnemy, x, y, size, unitId) {
    let key;
    if (type === 'barracks') {
      const artIdx = unitId ? (getUnitArtIndex(unitId) || 0) : 0;
      if (artIdx >= 1 && artIdx <= 40) {
        key = ART_PREFIXES.barracksUnit + String(artIdx).padStart(2, '0');
      } else {
        key = ART_PREFIXES.barracks + String(Math.max(1, Math.min(4, level || 1)));
      }
    }
    else if (type === 'arrow_tower') key = ART_HOOKS.tower;
    else if (type === 'gold_mine') key = ART_HOOKS.mine;
    else if (type === 'headquarters') key = isEnemy ? ART_HOOKS.hqEnemy : ART_HOOKS.hqAlly;
    else return false;
    if (!ART_INDEX[key]) return false;
    return this._art(key, x - size / 2, y - size / 2, size, size, { alpha: 0.92 });
  }

  /**
   * 建筑落地投影：把"贴"在石砖上的建筑图变成"立"在砖上的实体。
   * 三层羽化椭圆（外宽淡→内窄浓），落在建筑底部接触点，消除抠图贴纸感。
   * @param {number} x 建筑中心 x
   * @param {number} y 接触点 y（建筑底部）
   * @param {number} size 建筑图尺寸（用于等比缩放投影）
   */
  _drawBuildingGroundShadow(x, y, size) {
    const { ctx } = this;
    ctx.save();
    const layers = [
      { rx: 0.46, ry: 0.13, a: 0.10 },
      { rx: 0.36, ry: 0.10, a: 0.14 },
      { rx: 0.27, ry: 0.07, a: 0.18 },
    ];
    for (const l of layers) {
      ctx.fillStyle = `rgba(10,18,32,${l.a})`;
      ctx.beginPath();
      ctx.ellipse(x, y, size * l.rx, size * l.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 兵种贴图：序号精确构造 unit_01..40 / unit_small_01..40 */
  _artUnit(n, x, y, w, h, small, opts) {
    if (!n || n < 1 || n > 40) return false;
    const key = (small ? ART_PREFIXES.unitSmall : ART_PREFIXES.unit) + String(n).padStart(2, '0');
    if (!ART_INDEX[key]) return false;
    return this._art(key, x, y, w, h, opts || { alpha: 0.92 });
  }

  // ===================== 全量静态元素贴图通道 =====================
  // 全部为「叠加」语义：只负责在既有程序化图形之上叠一层素材，不删改任何
  // fillRect / fillText / Layout 几何；Node 测试环境 _art() 恒 false，零影响。
  // 正式素材同名覆盖后，把 config/game.json 的 artAlpha 设为 1 即可完全替代。
  // 本组方法把 34 个 ART_HOOKS 与 21 个 ART_PREFIXES 全部登记为可达通道。

  /** 图标族取图：prefix + name；key 不存在时静默跳过（不产生 missing 统计） */
  _artIcon(prefix, name, x, y, size, alpha) {
    if (!prefix || !name) return false;
    const key = prefix + name;
    if (!ART_INDEX[key]) return false;
    return this._art(key, x - size / 2, y - size / 2, size, size,
      { alpha: alpha === undefined ? 0.55 : alpha });
  }

  /**
   * 统一关闭按钮：图片优先（icons/state_close，透明底金色 X），失败时回落到各调用点原程序化样式。
   * rect 由调用方给定，与点击命中同源，绝不改动几何。
   * @param {{x:number,y:number,w:number,h:number}} rect
   * @param {{style?:'night'|'detail'|'card'|'round', fontSize?:number, color?:string, glyph?:string}} [opts]
   */
  _drawCloseButton(rect, opts) {
    const o = opts || {};
    const { ctx } = this;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    ctx.save();
    // 留 8% 内边距：贴图自带高光描边，贴满会让圆底边缘显脏
    if (this._artIcon(ART_PREFIXES.state, 'close', cx, cy, Math.min(rect.w, rect.h) * 0.92, 1)) {
      ctx.restore();
      return;
    }

    const style = o.style || 'round';
    const r = Math.min(rect.w, rect.h) / 2;
    if (style === 'round') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,64,102,0.95)';
      ctx.fill();
      ctx.strokeStyle = NIGHT.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      const bg = {
        night: { tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border },
        detail: { tint: 'rgba(8,18,38,0.92)', border: 'rgba(234,248,255,0.34)' },
        card: { tint: 'rgba(8,18,38,0.6)', border: 'rgba(234,248,255,0.32)' },
      }[style] || {};
      this._cardBg(rect, { r, flat: true, ...bg });
    }
    ctx.fillStyle = o.color || (style === 'night' ? NIGHT.title : UI_THEME.cloud);
    ctx.font = `bold ${o.fontSize || 14}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(o.glyph || '✕', cx, cy + 1);
    ctx.restore();
  }

  /**
   * 资源串：图标 + 数字，统一把奖励/消耗行从裸符号升级成正式贴图。
   * 贴图未加载/失败时逐个回落文字符号（◆✧✦券¥），保证任何环境可读。
   * 只负责画，不改任何 Layout 几何与点击命中。
   * @param {Array<[key:string,value:number]>} entries  [['gold',500],['heroTickets',1]]
   * @param {number} x 起点（align=left）或中心点（align=center）
   * @param {number} y 垂直中心（与 ctx.textBaseline='middle' 配合）
   * @param {{align?:'left'|'center',iconSize?:number,fontSize?:number,alpha?:number,
   *          color?:string,bold?:boolean,tokenGap?:number,iconGap?:number,plus?:boolean,prefix?:string}} opts
   */
  _drawCurrencyRun(entries, x, y, opts) {
    const ctx = this.ctx;
    const o = opts || {};
    const iconSize = o.iconSize || 13;
    const fontSize = o.fontSize || 12;
    const tokenGap = o.tokenGap === undefined ? 10 : o.tokenGap;
    const iconGap = o.iconGap === undefined ? 3 : o.iconGap;
    const alpha = o.alpha === undefined ? 0.95 : o.alpha;
    const plus = o.plus !== false;
    const prefix = o.prefix || '';
    // 资源 key → currency 贴图名；符号兜底；realMoney 无贴图用 ¥。
    // trophies/trophy 补映射：icons/currency_trophy 已是正式素材，此前只存在文件却没有渲染入口。
    const artName = {
      gold: 'coin', diamond: 'gem', stardust: 'stardust',
      heroTickets: 'ticket', trophies: 'trophy', trophy: 'trophy',
    };
    const symbol = {
      gold: '◆', diamond: '✧', stardust: '✦', heroTickets: '券',
      trophies: '奖杯', trophy: '奖杯', realMoney: '¥',
    };

    // 2026-11-26 养成审查 M0-3：heroTickets 为预留死货币（src/ 无消费点），
    // 统一在资源串渲染入口隐藏，避免玩家看到无法使用的奖励；抽卡系统立项后撤销此过滤。
    const visible = entries.filter(e => String(e[0]) !== 'heroTickets');
    if (visible.length === 0) return;

    const prevAlign = ctx.textAlign, prevBaseline = ctx.textBaseline;
    ctx.save();
    ctx.font = `${o.bold === false ? '' : 'bold '}${fontSize}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if (o.color) ctx.fillStyle = o.color;

    // 预组装每个 token 的文字与宽度（prefix 计入总宽用于居中）
    const tokens = [];
    let totalW = 0;
    if (prefix) {
      totalW += ctx.measureText(prefix).width;
    }
    for (let i = 0; i < visible.length; i++) {
      const key = String(visible[i][0]);
      const val = visible[i][1];
      const nm = artName[key];
      const sym = symbol[key] || key;
      const hasArt = nm && ART_INDEX[ART_PREFIXES.currency + nm];
      const txt = (plus ? '+' : '') + val;
      const txtW = ctx.measureText(txt).width;
      const fallbackW = hasArt ? ctx.measureText(sym).width + iconGap : 0;
      const w = (hasArt ? iconSize + iconGap : 0) + txtW;
      tokens.push({ nm, sym, hasArt, txt, txtW, fallbackW, w });
      totalW += w + (i < visible.length - 1 ? tokenGap : 0);
    }

    let curX = x;
    // 2026-11-23：补 right 对齐——此前只实现了 center，传 right 时会错误地
    // 从 x 起向右绘制导致溢出（未拥有详情的解锁消耗数字曾跑出面板）。
    if (o.align === 'center') curX = x - totalW / 2;
    else if (o.align === 'right') curX = x - totalW;
    const cy = y;
    if (prefix) {
      ctx.fillText(prefix, curX, cy);
      curX += ctx.measureText(prefix).width;
    }
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.hasArt && this._artIcon(ART_PREFIXES.currency, t.nm, curX + iconSize / 2, cy, iconSize, alpha)) {
        curX += iconSize + iconGap;
      } else {
        ctx.fillText(t.sym, curX, cy);
        curX += t.fallbackW || (ctx.measureText(t.sym).width + iconGap);
      }
      ctx.fillText(t.txt, curX, cy);
      curX += t.txtW + (i < tokens.length - 1 ? tokenGap : 0);
    }
    ctx.restore();
    ctx.textAlign = prevAlign;
    ctx.textBaseline = prevBaseline;
  }

  /** 按钮 4 态（normal / pressed / disabled / selected）；叠加在按钮底色之上 */
  _artButton(x, y, w, h, state) {
    const map = {
      normal: ART_HOOKS.btnNormal,
      pressed: ART_HOOKS.btnPressed,
      disabled: ART_HOOKS.btnDisabled,
      selected: ART_HOOKS.btnSelected,
    };
    return this._art(map[state] || map.normal, x, y, w, h, { alpha: 0.5 });
  }

  /** 面板 / 卡片 / 空卡 / 空槽 / 拖拽槽 */
  _artPanel(x, y, w, h, kind) {
    const map = {
      panel: ART_HOOKS.panel,
      card: ART_HOOKS.card,
      cardEmpty: ART_HOOKS.cardEmpty,
      slotEmpty: ART_HOOKS.slotEmpty,
      slotDrag: ART_HOOKS.slotDrag,
    };
    return this._art(map[kind] || map.panel, x, y, w, h, { alpha: 0.4 });
  }

  /** 进度条：底轨 + 填充两层叠加 */
  _artBar(x, y, w, h, ratio) {
    const a = this._art(ART_HOOKS.barTrack, x, y, w, h, { alpha: 0.45 });
    const fw = w * Math.min(1, Math.max(0, ratio));
    const b = fw > 0 ? this._art(ART_HOOKS.barFill, x, y, fw, h, { alpha: 0.45 }) : false;
    return a || b;
  }

  /** Toast 3 类（info / success / warn） */
  _artToast(x, y, w, h, kind) {
    const map = {
      info: ART_HOOKS.toastInfo,
      success: ART_HOOKS.toastSuccess,
      warn: ART_HOOKS.toastWarn,
    };
    return this._art(map[kind] || map.warn, x, y, w, h, { alpha: 0.95 });
  }

  /** 段位 / 奖章 / 品质标：圆形区域内贴图 */
  _artBadge(prefix, name, cx, cy, r) {
    if (!prefix || !name) return false;
    const key = prefix + name;
    if (!ART_INDEX[key]) return false;
    return this._art(key, cx - r, cy - r, r * 2, r * 2, { alpha: 0.6 });
  }

  /**
   * 杂项 / 特效贴图：集中登记剩余 ART_HOOKS，保证全部活跃钩子可达。
   * name ∈ hexEmpty / river / ruin / medalGold / settingNotify /
   *        firework / tutorialHalo / backPressed
   */
  _artFx(name, x, y, w, h, alpha) {
    const FX_KEYS = {
      hexEmpty: ART_HOOKS.hexEmpty,
      river: ART_HOOKS.river,
      ruin: ART_HOOKS.ruin,
      medalGold: ART_HOOKS.medalGold,
      settingNotify: ART_HOOKS.settingNotify,
      firework: ART_HOOKS.firework,
      tutorialHalo: ART_HOOKS.tutorialHalo,
      backPressed: ART_HOOKS.backPressed,
    };
    const key = FX_KEYS[name];
    if (!key || !ART_INDEX[key]) return false;
    return this._art(key, x, y, w, h, { alpha: alpha === undefined ? 0.45 : alpha });
  }

  /**
   * 主渲染入口：先渲染当前界面，再叠加设置/公告覆盖层
   */
  render(gameState, inputSystem, dt) {
    // P8：账号面板 / 设置窗口原在 renderScreen 之后（restore 外）绘制，不受安全区保护 ——
    // 刘海机上遮罩从 y=0 铺起、面板按全屏 h 居中，导致顶部被刘海物理遮挡、底部落进
    // home indicator 手势区。现已移入 renderScreen 的 safeArea 包裹内（见该方法）。
    this.renderScreen(gameState, inputSystem, dt);
  }

  /**
   * 按屏幕状态渲染对应界面。
   * 顶层 wrap（方案 B：内容区 1:1 不压缩）：
   *   this.screenHeight 已是「内容区逻辑高度」hInner = 物理高 - top - bottom，
   *   所有 Scene 按 hInner 布局（顶部 y=0、底部按钮 y=hInner-80 等）。
   *   渲染只做 ctx.translate(0, top)，把 inner [0, hInner] 直接落在屏幕 [top, 物理高-bottom]，
   *   不做任何 scale —— 图片零变形（圆不变椭圆、立绘不变矮）。
   *   顶部刘海与底部 home indicator 区在 Scene 画完后用两道黑底 fillRect 覆盖。
   *   输入坐标由 Game 端对称反推 inner_y = screen_y - top，命中 Scene 内 rect.y。
   *   浏览器环境 top/bottom 均为 0，translate(0,0) 略过，行为完全等同未启用安全区。
   */
  renderScreen(gameState, inputSystem, dt) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight; // 内容区逻辑高度 hInner
    const top = this.safeAreaTop;
    const bottom = this.safeAreaBottom;
    // 记录当前界面 / 战斗结果，供美术资源层选择底图
    this._curScreen = (gameState && gameState.screenState) || 'playing';
    this._curGameStatus = (gameState && gameState.gameStatus) || 'playing';
    // 本局棋盘布局 id（供 bg/battle_tone_* 与 tiles/territory_tone_* 5 套色调选图）
    this._layoutId = (gameState && gameState.layoutId) || 'plains';
    // 顶栏重绘缓存每帧清零：模态遮罩之后按本帧实际绘制结果重画，跨界面不串台
    this._lastHeader = null;
    this._modalDimActive = false;
    // 返回按钮按下态：与 UI-08/09 两态贴图配套，几何与 BACK_BTN 同源（不改命中）
    const _bp = (gameState && gameState.press) || null;
    const _bpy = this.screenHeight - BACK_BTN.bottom - BACK_BTN.h;
    this._backPressed = !!(_bp &&
      _bp.x >= BACK_BTN.x && _bp.x <= BACK_BTN.x + BACK_BTN.w &&
      _bp.y >= _bpy && _bp.y <= _bpy + BACK_BTN.h &&
      Date.now() - (_bp.t || 0) < 250);

    // 安全区包裹（方案 B）：只 translate(0, top)，不做非等比缩放
    ctx.save();
    if (top > 0) ctx.translate(0, top);
    this._renderScreenInner(gameState, inputSystem, dt);

    // 美术装饰层：把上一轮审查判定「有素材但零引用」的占位图按界面语义叠加。
    // 放在场景绘制之后、模态覆盖层之前 —— 只画不改几何，模态窗口仍盖在最上。
    // 由 Game.start() 从 features.artExtendedLayer 注入开关；图片失败静默兜底。
    // 已接入晴空乐园骨架的界面不再叠加占位装饰层：装饰层是深色面板/卡片占位图，
    // 压在云白卡上会显出水印与脏底；正式素材到位后若需要氛围层再单独按界面开。
    // 结算态：drawGameOver 已画在战斗画面之上，ArtLayer 的占位背景会盖住结算内容，
    // 故结算期间跳过装饰层；战斗进行中仍保留氛围层。
    const isGameOver = gameState.screenState === 'playing' && gameState.gameStatus !== 'playing';
    if (!SHELL_SCREENS.has(gameState.screenState) && !isGameOver) drawArtLayer(this, gameState);

    // P8：最上层覆盖层同样纳入安全区包裹（画在 inner 之后保证盖在最上，
    // 但坐标系与 Scene 一致，面板顶部不会被刘海遮挡、底部不会落进 indicator 区）
    if (gameState.accountOpen) {
      this._drawAccountOverlay(gameState);
    }
    if (gameState.settingsOpen || gameState.announceOpen) {
      this._drawSettingsOverlay(gameState);
    }
    if (gameState.mailOpen) {
      this._drawMailOverlay(gameState);
    }
    // 实名认证表单子窗口：画在设置/邮箱之上、合规提示层之下
    if (gameState.realnameOpen) {
      this._drawRealnameOverlay(gameState);
    }
    // 合规提示层：适龄提示 / 未成年人拦截，画在设置窗口之上、安全区包裹之内
    if (gameState.compliance && (gameState.compliance.needsNotice || gameState.compliance.blocked)) {
      this._drawComplianceOverlay(gameState);
    }
    // 顶栏在「资源栏暗条 / 模态遮罩」之后统一重绘一次，保证标题永远位于所有顶部遮罩之前。
    // 之前仅在 _modalDimActive 时才重绘，导致常驻的资源栏暗条（_drawResourceBar 的 0.55 深条）
    // 把标题压暗——这才是「标题在遮罩下面」的根因。无模态时也重绘，几何同源、无位移。
    this.redrawTopChrome(gameState);
    this._modalDimActive = false;
    ctx.restore();

    // 刘海黑底（顶部）
    if (top > 0) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, top);
    }
    // home indicator 黑底（底部）：内容区底 = top + hInner，物理屏底再往下 bottom 像素
    if (bottom > 0) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, top + h, w, bottom);
    }
  }

  /**
   * renderScreen 主体：菜单分发 + 游戏中地图/HUD 渲染（被 renderScreen 的 ctx.save/translate 包裹）
   */
  _renderScreenInner(gameState, inputSystem, dt) {
    const { ctx } = this;

    // 根据屏幕状态选择渲染
    switch (gameState.screenState) {
      case 'lobby':
        this.drawLobby(gameState);
        this._drawResourceBar(gameState); // P16：大厅资源栏统一左上角（与子界面一致）
        this._drawTutorialOverlay(gameState, inputSystem);
        return;
      case 'deploy_select':
        this.drawDeploySelect(gameState);
        // 统一资源栏在界面(含兵种详情/招募/羁绊弹窗)之后叠加，弹窗打开时依然可见
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx); // P16：返回按钮统一最上层，避免被滚动列表覆盖
        this._drawTutorialOverlay(gameState, inputSystem);
        return;
      case 'tech_panel':
        this.drawTechPanel(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'shop':
        this.drawShop(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'quest':
        this.drawQuest(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'achievement':
        this.drawAchievement(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'battle_pass':
        this.drawBattlePass(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'gacha':
        this.drawGacha(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'leaderboard':
        this.drawLeaderboard(gameState);
        this._drawResourceBar(gameState);
        this._drawBackButton(ctx);
        return;
      case 'playing':
      default:
        break;
    }

    // === 游戏中渲染 ===
    const { map, players, marchGroups } = gameState;

    // 清屏
    ctx.fillStyle = '#1a202c';
    ctx.fillRect(0, 0, this.screenWidth, this.screenHeight);
    this._drawBackdrop(this.screenWidth, this.screenHeight);

    // 应用相机变换(含屏幕震动偏移)
    const shake = this.animManager ? this.animManager.getShakeOffset() : { offsetX: 0, offsetY: 0 };
    ctx.save();
    ctx.translate(inputSystem.cameraX + shake.offsetX, inputSystem.cameraY + shake.offsetY);
    ctx.scale(inputSystem.scale, inputSystem.scale);

    // 计算视口世界坐标边界（供 isVisible 裁剪屏外格子/单位）
    {
      const s = inputSystem.scale || 1;
      const camX = inputSystem.cameraX + shake.offsetX;
      const camY = inputSystem.cameraY + shake.offsetY;
      const inv = 1 / s;
      const pad = HEX_SIZE * 1.5; // 外扩边距，避免边缘格子闪烁
      this._viewBounds = {
        minX: -camX * inv - pad,
        minY: -camY * inv - pad,
        maxX: (this.screenWidth - camX) * inv + pad,
        maxY: (this.screenHeight - camY) * inv + pad,
      };
    }

    // 绘制地图
    this.drawMap(map, players, gameState);

    // 绘制行军队伍
    this.drawMarchGroups(marchGroups, map, gameState);

    // 绘制旧版战斗特效(向后兼容)
    this.drawEffects(dt || 0.016);

    // 绘制 AnimationManager 世界空间特效(粒子/光环/飘字)
    if (this.animManager) {
      this.animManager.renderWorld(ctx);
    }

    ctx.restore();

    // 绘制 AnimationManager 屏幕空间特效(烟花/闪光)
    if (this.animManager) {
      this.animManager.renderScreen(ctx);
    }

    // 绘制HUD：结算态直接跳过，否则战斗 HUD 会透过半透明结算遮罩在顶部留下
    // 「PvP对战 vs … / VS / 金币数」等残影（2026-11-24 结算实拍确认）。
    const isGameOver = gameState.gameStatus !== 'playing';
    if (!isGameOver) {
      this.drawHUD(gameState);
      // 新手引导分步教学叠加（战斗中：高亮第一个可翻格子）；结算时不该再压在结果卡上
      this._drawTutorialOverlay(gameState, inputSystem);
    }

    // 游戏结束画面（暂停界面已移除：战斗中不再有暂停态）
    if (isGameOver) {
      this.drawGameOver(gameState);
    }
  }

  /**
   * 统一顶部资源栏：所有独立界面（布阵/科技/商店/任务/通行证/招募/排行榜）叠加绘制。
   * 由 renderScreen 在各界面绘制完成后调用——布阵界面的兵种详情/招募/羁绊弹窗
   * 也是在界面内绘制的，因此弹窗打开时资源栏依然可见（升级决策需对照当前余额）。
   * 大厅已有自己的居中式资源栏，不重复叠加。
   * 顶栏区域(0~50)与各界面既有的返回按钮(左)和标题(居中)位置重合，仅轻微压暗不遮挡；
   * 货币簇固定左上角 2×2 网格（金币/钻石/星尘），奖杯属天梯段位信息、不计入资源。
   */
  _drawResourceBar(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const profile = gameState.profile;

    // 顶栏底色 + 底部分隔线：深底上用压暗条，浅色条会变成一道亮带把画面切开
    ctx.fillStyle = 'rgba(6,14,28,0.55)';
    ctx.fillRect(0, 0, w, 50);
    ctx.fillStyle = 'rgba(234,248,255,0.14)';
    ctx.fillRect(0, 50, w, 1);

    // 左上角货币簇（2×2 网格，当前 3 项）—— 自适应宽度（详见 Layout.resourceBarLayout）
    const cells = [
      { icon: '◆', value: profile ? profile.gold : 0, color: UI_THEME.gold },
      { icon: '✧', value: profile ? profile.diamond : 0, color: '#7FC9EC' },
      { icon: '✦', value: profile ? profile.stardust : 0, color: NIGHT.body },
    ];

    // safeRight：右上角预留区（大厅设置按钮在 [w-45, w-10]，此处取更保守的 w-103 留间隙；
    // 战斗界面设置按钮已于 2026-11-20 移除，不再占用右上角）
    const layout = resourceBarLayout(cells.map(c => c.value), w, w - 103);
    const cellW = layout.cellW;
    const cellH = layout.cellH;
    const pad = layout.pad;
    const fontSize = layout.fontSize;
    const clusterW = layout.clusterW;
    const clusterH = cellH * 2 + pad * 2;
    const clusterX = 8;
    const clusterY = 4;
    // 货币簇夜色卡（2026-11-24 全局统一）：深底上的浅蓝描边看得清
    this._cardBg(
      { x: clusterX, y: clusterY, w: clusterW, h: clusterH, r: 9 },
      { tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border, flat: false }
    );

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < cells.length; i++) {
      const cx = clusterX + pad + (i % 2) * cellW;
      const cy = clusterY + pad + Math.floor(i / 2) * cellH + cellH / 2;
      ctx.font = '11px sans-serif';
      ctx.fillStyle = NIGHT.hint;
      // 贴图优先：IC-01 货币图标 3 张（132×132 @3x → 44×44 逻辑）
      const _currencyKeys = [ART_PREFIXES.currency + 'coin', ART_PREFIXES.currency + 'gem',
        ART_PREFIXES.currency + 'stardust'];
      if (!this._art(_currencyKeys[i], cx - 1, cy - 7, 14, 14, { alpha: 0.95 })) {
        ctx.fillText(cells[i].icon, cx, cy);
      }
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.fillStyle = cells[i].color === UI_THEME.navySoft ? NIGHT.body : cells[i].color;
      ctx.fillText(String(cells[i].value), cx + 16, cy);
    }
  }

  /**
   * 绘制地图
   */
  drawMap(map, players, gameState) {
    const { ctx } = this;
    const player = players.find(p => p.id === gameState.localPlayerId); // 本地玩家

    for (const tile of map.getAllTiles()) {
      const { x, y: worldY } = map.hexToPixel(tile.q, tile.r);
      const y = worldY;

      // 视口裁剪
      if (!this.isVisible(x, y)) continue;

      // 障碍格(山脉/河流)：始终可见，不参与翻转
      if (tile.isObstacle) {
        this.drawObstacleTile(tile, x, y);
        continue;
      }

      // 判断格子可见性
      const isAdjacent = player && tile.isAdjacentTo(map, player.id);
      const isOwned = tile.owner > 0 && tile.isFlipped;

      if (tile.isFlipping > 0 && tile.isFlipping < 1) {
        // 翻转动画中
        this.drawFlippingTile(tile, x, y, map, gameState);
      } else if (tile.isFlipped) {
        // 已翻转格子
        this.drawFlippedTile(tile, x, y, map, gameState);
      } else if (isAdjacent) {
        // 相邻可见的未翻转格子
        this.drawAdjacentTile(tile, x, y, map);
      } else {
        // 不可见的未翻转格子(暗色背面)
        this.drawHiddenTile(x, y);
      }
    }

    // 进攻方向指示：敌方大本营目标标记（玩家永远在下方向上进攻）
    const targetEnemy = players.find(p => p.id !== gameState.localPlayerId && p.isAlive && p.isAlive());
    if (targetEnemy && targetEnemy.base) {
      const { x, y: worldY } = map.hexToPixel(targetEnemy.base.q, targetEnemy.base.r);
      const y = worldY;
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 350);
      ctx.save();
      // 呼吸准星圈
      ctx.strokeStyle = `rgba(239,68,68,${(0.35 + 0.55 * pulse).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * (0.75 + 0.2 * pulse), 0, Math.PI * 2);
      ctx.stroke();
      // 方向标签
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⬆ 敌方大本营', x, y - HEX_SIZE - 10);
      ctx.restore();
    }
  }

  /**
   * 绘制障碍格(山脉/河流)：与已翻开格共用同一套表达——
   *   同款立体石砖(mountain.png 与 hex_bright.png 同为 312² 同角度石砖，placement 一致)
   * + 贴图之上的半透明染色层 + 3px 描边（_drawTileOwnerTint）。
   * 差异只在颜色语义：已占格用敌我蓝/红，障碍格用中性岩灰 #64748b，
   * 于是障碍读起来是「翻开后不可占据的地块」，而不是一块脱离棋盘体系的亮色卡片。
   * 贴图未就绪时程序化兜底仍是六边形石砖，不露天。
   */
  drawObstacleTile(tile, x, y) {
    const { ctx } = this;
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.fillStyle = this.lightenColor('#475569', 0.15);
    ctx.fill();
    this._artHex(ART_HOOKS.mountain, x, y);
    // 同一染色管线、中性色：alpha 0.18（障碍格专用，保留 2.5D 卡通山峰的厚涂明暗，
    // 0.45 会把雪顶与山体阴影压差掉 45% 变闷）+ 3px 描边维持与翻开格同族的边界
    this._drawTileOwnerTint(x, y, '#64748b', 0.18);
  }

  /**
   * 绘制暗色背面格子
   */
  /**
   * 立体石砖底：整盘统一用 OLD 石砖，靠底色/透明度区分状态（文明7式满屏地块）。
   * @param {number} x 世界坐标
   * @param {number} y 世界坐标
   * @param {string} baseColor 暗底色（未探索更深、可翻更亮）
   * @param {number} brickAlpha 石砖叠加透明度（越小越暗）
   */
  _drawBrickCell(x, y, baseColor, brickAlpha) {
    const { ctx } = this;
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.fillStyle = baseColor;
    ctx.fill();
    this._artHex(ART_HOOKS.hexBright, x, y, brickAlpha);
  }

  drawHiddenTile(x, y) {
    const { ctx } = this;
    // 未探索格：深色石砖（满铺但压暗），保留暗格线框与问号，一眼可辨未翻状态
    this._drawBrickCell(x, y, '#1c2431', 0.42);
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.strokeStyle = TILE_BACK_BORDER;
    ctx.lineWidth = 1;
    ctx.stroke();
    // 背面图案（石砖压暗后原 #4a5568 与底同色不可见，提亮到可读的冷灰）
    ctx.fillStyle = '#8b9bb0';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y);
  }

  /**
   * 绘制相邻可见格子(显示预设建筑和消耗)
   */
  drawAdjacentTile(tile, x, y, map) {
    const { ctx } = this;
    const preset = tile.presetBuilding;

    // 可翻格：中亮石砖（满铺但比已占领暗），保留建筑/消耗信息
    this._drawBrickCell(x, y, '#2b3646', 0.72);
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.strokeStyle = '#718096';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 显示预设建筑信息
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (preset) {
      // 未翻格：统一风格剪影"预告"翻开后的建筑类型；精细大图只在翻开后(drawFlippedTile)出现。
      // 随机格翻前不知结果 → 用通用问号，保持惊喜感。
      if (preset.type === 'random') {
        this._drawBuildingSilhouette('?', x, y - 8, 34, '#fbbf24');
      } else {
        const config = BUILDING_CONFIG[preset.type];
        const levelConfig = config ? (config[preset.level || 1] || config[1]) : null;
        const typeColor = levelConfig ? this.lightenColor(levelConfig.color, 0.42) : '#cbd5e1';
        this._drawBuildingSilhouette(preset.type, x, y - 8, 36, typeColor);
      }

      // 消耗（沿用原口径：随机格固定 5 金，其余按配置）
      const cost = preset.type === 'random' ? 5 : getFlipCost(preset);
      ctx.fillStyle = cost <= 30 ? '#4ade80' : cost <= 60 ? '#fbbf24' : '#f87171';
      ctx.font = '10px sans-serif';
      ctx.fillText(cost + '金', x, y + 12);
    }
  }

  /**
   * 绘制已翻转格子
   */
  drawFlippedTile(tile, x, y, map, gameState) {
    const { ctx } = this;
    const color = this._tileOwnerColor(tile.owner, gameState);

    // 格子底色
    this.drawHexShape(x, y, HEX_SIZE);
    ctx.fillStyle = this.lightenColor(color, 0.15);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    this._artHex(ART_HOOKS.hexBright, x, y);
    // 贴图之上叠阵营染色：让蓝/红一眼可辨（贴图 alpha=0.92 会盖住底下的淡色）
    this._drawTileOwnerTint(x, y, color);

    if (tile.building) {
      const building = tile.building;

      // 建筑图标：兵营显示所产兵种的具体图标（unitData.icon），其余显示建筑图标
      let icon = this.getBuildingIcon(building.type, building.level);
      if (building.type === 'barracks' && building.unitData && building.unitData.icon) {
        icon = building.unitData.icon;
      }
      // 金矿/箭塔使用建筑自身颜色，兵营/大本营使用兵种风格色
      if (building.type === 'gold_mine' || building.type === 'arrow_tower') {
        ctx.fillStyle = building.color;
      } else {
        ctx.fillStyle = building.variantColor || building.color;
      }
      // 2026-11-21：建筑图放大到 72px，中心上移量按尺寸等比（LIFT_RATIO），改尺寸无需再手调偏移
      // 72px 主体高约 68px，石砖顶面约 75px：上移 0.25·size≈18px 让建筑重心明显抬到顶面中上部，
      // 底部给投影留位；同时减小被相邻格盖住的概率。
      const ART_SIZE = 72;
      const ART_LIFT_RATIO = 0.25;
      const ART_CY = y - ART_SIZE * ART_LIFT_RATIO;
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // 先落投影再贴图：投影接触点在建筑底部
      this._drawBuildingGroundShadow(x, ART_CY + ART_SIZE * 0.42, ART_SIZE);
      // 贴图优先：BL-01/02 建筑图标
      const _bldUnitId = building.unitData && building.unitData.unitId;
      if (!this._artBuilding(building.type, building.level, false, x, ART_CY, ART_SIZE, _bldUnitId)) {
        ctx.fillText(icon, x, ART_CY);
      }

      // 2026-12-04：移除建筑下方 Lv 文字。兵营属性兵种化后地块 lv 只作 maxQuality 门槛，
      // 金矿属性也来自局外强化，建筑上的等级数字已无玩法含义且会显示 Lv0。

      // HP条
      if (building.currentHp < building.maxHp) {
        this.drawHPBar(x, y - HEX_SIZE + 4, building.currentHp / building.maxHp, HEX_SIZE * 0.8);
      }

      // 2026-12-04：建筑底部常驻「下一次产出」进度条。
      // 金矿/主城 = 下一枚金币；兵营 = 下一名单位；箭塔无产出进度，不绘制。
      const production = this._buildingProductionProgress(building);
      if (production) {
        this.drawProgressBar(x, y + HEX_SIZE - 6, production.progress, HEX_SIZE * 0.7, production.color);
      }
    } else {
      // 空地
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('~', x, y);
    }
  }

  /**
   * 绘制翻转动画中的格子
   * 表现分层：翻转轴压缩(缓动) + 砖体抬升/落地影 + 轴心高光带 + 落定回弹与光环。
   * 只改绘制层，不动 tile.isFlipping 的线性数据语义（随机格 0.5 roll 时机不变）。
   */
  drawFlippingTile(tile, x, y, map, gameState) {
    const { ctx } = this;
    const progress = tile.isFlipping;

    // 对称缓动：起步/落定慢、中段快，避免匀速翻转的机械感；f(0.5)=0.5 保持换面时机不变
    const p = progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;
    // Y 轴压缩：p=0/1 满高，p=0.5 压到薄片；保留 0.1 厚度下限，让换面瞬间仍有实体侧边而非消失成线
    const rawScale = Math.max(0.1, Math.abs(Math.cos(p * Math.PI)));
    // 抬升弧线：翻转中砖体离地最高，落地归零
    const lift = Math.sin(p * Math.PI) * HEX_SIZE * 0.16;
    const showFront = progress >= 0.5;
    // 落定回弹：末段轻微放大后收回（归一到 1）
    const settleT = Math.max(0, (progress - 0.86) / 0.14);
    const settle = 1 + Math.sin(settleT * Math.PI) * 0.06;

    // 落地影：抬升时缩小变淡，落定恢复——给翻转一个"离地/落地"的体积关系
    const shadowScale = 1 - Math.sin(p * Math.PI) * 0.32;
    ctx.save();
    ctx.globalAlpha = 0.3 * shadowScale;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x, y + HEX_SIZE * 0.44, HEX_SIZE * 0.78 * shadowScale, HEX_SIZE * 0.2 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y - lift);
    ctx.scale(settle, Math.max(0.05, rawScale) * settle);

    // 翻格过渡帧：正面亮格 / 背面可翻格贴图，跟随同一 scaleY 变换
    // 正式立体石砖需按主体占比放大（同 _artHex），否则翻格瞬间石砖缩水。
    const flipKey = showFront ? 'tiles/hex_bright' : 'tiles/hex_flippable';
    if (SOLID_BOARD_KEYS.has(flipKey)) {
      const pp = solidBoardPlacement(0, 0);
      this._art(flipKey, pp.ox, pp.oy, pp.drawW, pp.drawH, { alpha: 0.22 });
    } else {
      this._art(flipKey, -HEX_SIZE, -HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2, { alpha: 0.22 });
    }

    this.drawHexShape(0, 0, HEX_SIZE);

    if (showFront) {
      // 翻转后半段：显示正面
      const color = this._tileOwnerColor(tile.owner, gameState);
      ctx.fillStyle = this.lightenColor(color, 0.15);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 翻转后半段同步叠阵营染色，翻开瞬间蓝/红即清晰
      this._drawTileOwnerTint(0, 0, color);

      // 翻转后半段（正面）：与未翻格同一套剪影语言，翻完在 drawFlippedTile 换成精细大图。
      // 随机格中途 roll 出结果时用结果剪影提前揭晓，未出结果保持问号。
      if (tile.presetBuilding) {
        let silType = '?';
        let silColor = '#fbbf24';
        if (tile.presetBuilding.type !== 'random' && tile.presetBuilding.type !== 'empty') {
          silType = tile.presetBuilding.type;
          const cfg = BUILDING_CONFIG[silType];
          const lc = cfg ? (cfg[tile.presetBuilding.level || 1] || cfg[1]) : null;
          silColor = lc ? this.lightenColor(lc.color, 0.42) : '#cbd5e1';
        } else if (tile.isRandomResult && tile.isRandomResult.type !== 'empty') {
          silType = tile.isRandomResult.type;
          const cfg = BUILDING_CONFIG[silType];
          const lc = cfg ? (cfg[tile.isRandomResult.level || 1] || cfg[1]) : null;
          silColor = lc ? this.lightenColor(lc.color, 0.42) : '#cbd5e1';
        }
        // 64px：约为精细大图(72)的 0.89 倍，中心上移按同比例，减小翻完瞬间的尺寸/位置跳变
        this._drawBuildingSilhouette(silType, 0, -7, 64, silColor);
      }

      // 揭晓高光：随翻转展开从轴心向外掠过的一道亮带，收尾时淡出
      const sweep = (progress - 0.5) / 0.5; // 0→1（后半段）
      const sweepAlpha = Math.sin(sweep * Math.PI) * 0.28;
      if (sweepAlpha > 0.01) {
        ctx.save();
        this.drawHexShape(0, 0, HEX_SIZE);
        ctx.clip();
        const gy = -HEX_SIZE * 0.9 + sweep * HEX_SIZE * 1.8;
        const grad = ctx.createLinearGradient(0, gy - HEX_SIZE * 0.34, 0, gy + HEX_SIZE * 0.34);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, `rgba(255,255,255,${sweepAlpha.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(-HEX_SIZE, -HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2);
        ctx.restore();
      }
    } else {
      // 翻转前半段：显示背面
      ctx.fillStyle = TILE_BACK_COLOR;
      ctx.fill();
      ctx.strokeStyle = TILE_BACK_BORDER;
      ctx.lineWidth = 1;
      ctx.stroke();
      // 背面轴心暗带：翻起时中部压暗，模拟背光面转动的体积感
      const bandAlpha = Math.sin(progress * 2 * Math.PI) * 0.22;
      if (bandAlpha > 0.01) {
        ctx.save();
        this.drawHexShape(0, 0, HEX_SIZE);
        ctx.clip();
        ctx.globalAlpha = bandAlpha;
        ctx.fillStyle = '#0b1220';
        ctx.fillRect(-HEX_SIZE, -HEX_SIZE * 0.2, HEX_SIZE * 2, HEX_SIZE * 0.4);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  /** 每局开局清空角色动画状态，避免上一局残留队伍被误判为死亡出虚影 */
  resetUnitActors() {
    this._unitActors.clear();
    this._deathGhosts.length = 0;
  }

  /** 取（或初始化）队伍的动画状态；状态切换时重置该态计时 */
  _unitActorState(group, now) {
    let st = this._unitActors.get(group.id);
    if (!st) {
      st = { bornAt: now, stateAt: now, state: group.state, shot: null };
      this._unitActors.set(group.id, st);
    }
    if (st.state !== group.state) {
      st.state = group.state;
      st.stateAt = now;
    }
    return st;
  }

  /** 角色外观快照：队伍从 marchGroups 移除后，死亡动画仍需要这些外观数据 */
  _unitActorShot(group, playerColor, qColor) {
    return {
      x: group.pixelX, y: group.pixelY,
      unitId: group._unitId || 1,
      ownerId: group.owner,
      playerColor, qColor,
    };
  }

  /**
   * 以角色中心为原点画兵种立绘；外层已完成 translate / rotate / scale。
   * unitId 有两种来源：敌方/旧数据给数字序号；玩家兵营走 deploymentBundle，
   * 从 getUnitStats() 继承的是字符串 id（如 'swordsman'）。字符串必须经
   * getUnitArtIndex 映射到 1~40，否则全部回落 01 号，战斗里看不出上阵差异。
   */
  _drawUnitSprite(shot, alpha) {
    const id = typeof shot.unitId === 'number'
      ? shot.unitId
      : (getUnitArtIndex(shot.unitId) || 1);
    const s = UNIT_ACTOR_SIZE;
    return this._art(pick_unitSmall(id), -s / 2, -s / 2, s, s, { alpha });
  }

  /** 出生扩散环：阵营色圆环由小放大并淡出，0.42s */
  _drawSpawnRing(x, y, color, p) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = (1 - p) * 0.7;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, UNIT_ACTOR_SIZE * (0.34 + 0.42 * p), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** 死亡消散：已离场队伍的下沉 + 淡出 + 轻微旋转，0.56s */
  _drawUnitDeathGhosts(now) {
    const { ctx } = this;
    const kept = [];
    for (const gh of this._deathGhosts) {
      const p = (now - gh.diedAt) / UNIT_DEATH_MS;
      if (p >= 1) continue;
      kept.push(gh);
      ctx.save();
      ctx.translate(gh.x, gh.y + p * 14);
      ctx.rotate((gh.ownerId === 1 ? 1 : -1) * p * 0.45);
      ctx.scale(1 - 0.18 * p, 1 - 0.18 * p);
      this._drawUnitSprite(gh, 0.85 * (1 - p));
      ctx.restore();
      // 三点尘屑：自上向下散开，强化"消散"而不是"瞬间消失"
      ctx.save();
      ctx.globalAlpha = 0.5 * (1 - p);
      ctx.fillStyle = gh.qColor;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + p * 1.2;
        ctx.beginPath();
        ctx.arc(gh.x + Math.cos(a) * (7 + 12 * p), gh.y + Math.sin(a) * (5 + 8 * p),
          2.2 * (1 - p) + 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    this._deathGhosts = kept;
  }

  /**
   * 绘制行军队伍
   */
  drawMarchGroups(marchGroups, map, gameState) {
    const { ctx } = this;
    const now = Date.now();
    const seen = new Set();

    for (const group of marchGroups) {
      // 先登记再裁剪：屏外队伍不生成死亡虚影，屏内队伍离场才生成
      seen.add(group.id);
      if (!group.isAlive() && group.state !== 'fighting_building' && group.state !== 'fighting_warrior') continue;

      const x = group.pixelX;
      const y = group.pixelY;
      if (!this.isVisible(x, y)) continue;

      const st = this._unitActorState(group, now);
      const playerColor = this._ownerColor(group.owner, gameState);
      const quality = group._quality || 1;
      const qColor = QUALITY_COLORS[quality - 1] || '#9ca3af';
      st.shot = this._unitActorShot(group, playerColor, qColor);

      const attackRange = group.getAttackRange ? group.getAttackRange() : 1;
      const isRanged = attackRange > 1;
      const combatStyles = group._combatStyles || group.combatStyles || ['melee'];
      const isMagic = combatStyles.includes('magic');
      const isDefense = combatStyles.includes('defense');
      const fighting = group.state === 'fighting_warrior' || group.state === 'fighting_building';

      // 基础半径：战士数 + 品质加成（高品质兵种略大）——与圆盘/命中格心距约束同源
      const baseRadius = 10 + Math.min(8, group.warriors / 4) + (quality - 1) * 0.6;

      // === 四态时序：出生 > 攻击 > 移动 ===
      const spawnP = (now - st.bornAt) / UNIT_SPAWN_MS;
      const isSpawn = spawnP < 1;
      const attackP = ((now - st.stateAt) % UNIT_ATTACK_MS) / UNIT_ATTACK_MS;

      // 朝向：优先交战目标，其次行军目标；用于攻击前冲与移动倾斜
      const ft = group.fightTarget;
      const tx = ft && Number.isFinite(ft.pixelX) ? ft.pixelX : group.targetPixelX;
      const ty = ft && Number.isFinite(ft.pixelY) ? ft.pixelY : group.targetPixelY;
      const ddx = (Number.isFinite(tx) ? tx : x) - x;
      const ddy = (Number.isFinite(ty) ? ty : y) - y;
      const dlen = Math.hypot(ddx, ddy) || 1;
      const dirX = ddx / dlen, dirY = ddy / dlen;

      // === 落地投影：让角色立在底盘上，而不是贴纸飘着 ===
      ctx.save();
      ctx.fillStyle = 'rgba(10,18,32,0.32)';
      ctx.beginPath();
      ctx.ellipse(x, y + baseRadius * 0.62, UNIT_ACTOR_SIZE * 0.32, UNIT_ACTOR_SIZE * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // === 阵营底盘 + 品质描边（保留编队辨识，角色立在其上） ===
      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = playerColor;
      ctx.beginPath();
      ctx.arc(x, y, baseRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = qColor;
      ctx.lineWidth = isDefense ? 3 : 2;
      ctx.stroke();
      ctx.restore();

      // === 远程虚线环 / 法术光晕（底盘层，不盖住角色） ===
      if (isRanged) {
        ctx.save();
        ctx.strokeStyle = isMagic ? 'rgba(192, 132, 252, 0.6)' : 'rgba(96, 165, 250, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (isMagic) {
        const gradient = ctx.createRadialGradient(x, y, baseRadius, x, y, baseRadius + 10);
        gradient.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
        gradient.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // === 角色本体：四态变换（只动渲染，不改 MarchGroup 任何字段） ===
      let scale = 1, alpha = 1, ox = 0, oy = 0, rot = 0;
      if (isSpawn) {
        // 出生：back-ease 弹入 + 淡入 + 从下往上落位
        const e = 1 + 2.2 * Math.pow(spawnP - 1, 3) + 1.2 * Math.pow(spawnP - 1, 2);
        scale = 0.55 + 0.45 * Math.max(0, Math.min(1.08, e));
        alpha = Math.min(1, spawnP * 2.6);
        oy = (1 - spawnP) * 8;
      } else if (fighting) {
        // 攻击：前 22% 前冲 + 放大，后 78% 回位；节奏每 520ms 一轮
        const lunge = attackP < 0.22 ? Math.sin((attackP / 0.22) * Math.PI) : 0;
        ox = dirX * lunge * 7;
        oy = dirY * lunge * 5 - 2;
        scale = 1 + lunge * 0.12;
      } else {
        // 移动：上下踏步 + 朝行进方向轻微倾斜（不改变世界坐标与命中）
        const step = Math.sin(now / 135 + group.id * 0.7);
        oy = step * 2.2 - 2;
        scale = 1 + Math.abs(step) * 0.025;
        rot = dirX * 0.08;
      }
      ctx.save();
      ctx.translate(x + ox, y + oy);
      if (rot) ctx.rotate(rot);
      if (scale !== 1) ctx.scale(scale, scale);
      this._drawUnitSprite(st.shot, alpha);
      ctx.restore();

      // 出生扩散环画在角色之上，0.42s 内消失
      if (isSpawn) this._drawSpawnRing(x, y, playerColor, spawnP);

      // === 品质光晕：极弱，只做边缘提亮，不盖角色 ===
      this._art(pick_qualityGlow(quality), x - UNIT_ACTOR_SIZE / 2 - 6, y - UNIT_ACTOR_SIZE / 2 - 10,
        UNIT_ACTOR_SIZE + 12, UNIT_ACTOR_SIZE + 12, { alpha: 0.12 });

      // === 队伍血条（新增）：比例口径 warriors / max(_initialWarriors, 当前) ===
      const hpMax = Math.max(1, group._initialWarriors || group.warriors || 1);
      const hpRatio = Math.max(0, Math.min(1, (group.warriors || 0) / hpMax));
      this.drawUnitHPBar(x, y - UNIT_ACTOR_SIZE - 4, hpRatio, baseRadius * 2 + 8, qColor);

      // === 有效生命值（战士数 × 生命系数，反映兵种耐久差异） ===
      const effectiveHP = Math.round(group.warriors * (group.hpCoeff || 1.0));
      ctx.save();
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,18,32,0.9)';
      ctx.strokeText(effectiveHP, x, y + baseRadius + 9);
      ctx.fillStyle = '#fff';
      ctx.fillText(effectiveHP, x, y + baseRadius + 9);
      // === 战斗状态标记 ===
      if (fighting) {
        ctx.fillStyle = '#f87171';
        ctx.fillText('⚔', x + baseRadius + 8, y - UNIT_ACTOR_SIZE - 1);
      }
      ctx.restore();
    }

    // 本帧未出现的已登记队伍 → 生成死亡/离场消散动画（数据层已移除，这里只做表现）
    for (const [id, st] of this._unitActors) {
      if (seen.has(id)) continue;
      if (st.shot) this._deathGhosts.push({ ...st.shot, diedAt: now });
      this._unitActors.delete(id);
    }
    this._drawUnitDeathGhosts(now);
  }

  /**
   * 绘制HP条
   */
  drawHPBar(x, y, ratio, width) {
    const { ctx } = this;
    const height = 3;
    const startX = x - width / 2;

    ctx.fillStyle = '#1a202c';
    ctx.fillRect(startX, y, width, height);

    ctx.fillStyle = ratio > 0.5 ? '#4ade80' : ratio > 0.25 ? '#fbbf24' : '#f87171';
    ctx.fillRect(startX, y, width * ratio, height);
    this._artBar(startX, y, width, height, ratio);
  }

  /**
   * 行军队伍血条：建筑血条(3px)的战斗强化版——4px + 深色外框 + 品质色描边，
   * 在 430 宽屏上缩小后仍有 2~3px 可读高度。颜色阈值与 drawHPBar 完全一致。
   */
  drawUnitHPBar(x, y, ratio, width, edgeColor) {
    const { ctx } = this;
    const h = 4, startX = x - width / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(10,18,32,0.88)';
    ctx.fillRect(startX - 1, y - 1, width + 2, h + 2);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(startX, y, width, h);
    ctx.fillStyle = ratio > 0.5 ? '#4ade80' : ratio > 0.25 ? '#fbbf24' : '#f87171';
    ctx.fillRect(startX, y, width * Math.max(0, Math.min(1, ratio)), h);
    if (edgeColor) {
      ctx.strokeStyle = edgeColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(startX - 1, y - 1, width + 2, h + 2);
    }
    ctx.restore();
  }

  /**
   * 建筑底部「下一次产出」进度。
   * 返回 null 表示该建筑不显示进度条（箭塔等）。
   *
   * 财政侧：EconomySystem 每帧按 goldRate*dt 累积 goldBuffer，满 1 扣 1，
   * 因此小数部分就是下一枚金币的进度。
   * 产兵侧：warriorBuffer 每帧累加 warriorRate*dt，攒够 groupThreshold 后
   * 生成一队并减去整数部分；下一次单兵产出进度同样是小数部分。
   */
  _buildingProductionProgress(building) {
    if (!building || building.type === 'arrow_tower') return null;
    // 仅用于绘制，保留 3 位小数即可；避免 2.3 这类浮点值出现 0.30000000000000004 的抖动。
    const fraction = (value) => {
      const raw = Math.max(0, Number(value) || 0);
      return Math.round((raw - Math.floor(raw)) * 1000) / 1000;
    };

    // 主城与金矿都产金币；主城即使带其他速率口径，也优先按金币进度表达。
    if (building.type === 'headquarters' || building.producesGold?.()) {
      return { progress: fraction(building.goldBuffer), color: '#fbbf24' };
    }

    if (building.producesWarriors?.()) {
      return { progress: fraction(building.warriorBuffer), color: '#60a5fa' };
    }

    return null;
  }

  /**
   * 绘制进度条
   */
  drawProgressBar(x, y, ratio, width, color = '#60a5fa') {
    const { ctx } = this;
    const height = 3;
    const startX = x - width / 2;

    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(startX, y, width, height);

    ctx.fillStyle = color;
    ctx.fillRect(startX, y, width * Math.min(1, ratio), height);
    this._artBar(startX, y, width, height, ratio);
  }

  /**
   * 绘制HUD
   */
  drawHUD(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const player = gameState.players.find(p => p.id === gameState.localPlayerId);
    const enemies = gameState.players.filter(p => p.id !== gameState.localPlayerId);

    // 昵称截断：血条标签宽度有限，超长昵称截断（保留前 N 个字符）
    const truncateName = (name, max = 8) => {
      if (!name) return '';
      return name.length > max ? name.slice(0, max) + '…' : name;
    };

    // ===== B-SCALE 战斗界面栅格（430×932 基准，见 docs/archive/ui/battle-grid.html）=====
    // 状态带A 0–55 / 对战态势带 55–112 / 棋盘视口 120–h-96 / 手势提示带 h-96–h-16 / 安全底 h-16–h
    // ⚠ 本作是 realtime 210s 制，无「回合」；领地数取 player.tiles.length（与超时裁定同源）。

    // --- 状态带 A 底（深色）---
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(0, 0, w, 55);
    // 计时已在状态带 A 中部以文字呈现（「0:04 · ⬆布局」），移除右上角孤立 timer 图标，
    // 避免与敌方资源/设置按钮在右上角挤成一团（HUD 复查 2026-11-20）。

    // 状态带 A 中：PvP 标题 + 计时·布局名（⬆向上进攻为方向指示，非按钮）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e2e8f0';
    // 标题自适应：居中绘制，右端不得越过右侧敌资源(enemyRight=w-109)左缘留出的安全区，
    // 否则长昵称（如「PvP对战 vs 荣耀守护者」）会与敌金币贴边重叠（HUD 复查 2026-11-20）。
    // 用 measureText 逐字收缩昵称，保留完整前缀「PvP对战 vs」。
    ctx.font = 'bold 13px sans-serif';
    const prefix = 'PvP对战 vs ';
    const enemyName = String(gameState.enemyName || 'AI');
    // 居中标题右端 = w/2 + textW/2，须 ≤ 敌资源左缘(enemyRight-8)。→ textW ≤ 2×(w/2 -117) = w-234
    const titleMaxW = Math.max(96, w - 234);
    let titleText = prefix + enemyName;
    if (ctx.measureText && ctx.measureText(titleText).width > titleMaxW) {
      let name = enemyName;
      while (name.length > 1 && ctx.measureText(prefix + name + '…').width > titleMaxW) {
        name = name.slice(0, -1);
      }
      titleText = prefix + name + '…';
    }
    ctx.fillText(titleText, w / 2, 13);
    const minutes = Math.floor(gameState.elapsedTime / 60);
    const seconds = Math.floor(gameState.elapsedTime % 60);
    const timeStr = minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    ctx.fillStyle = '#a0aec0';
    ctx.font = '11px sans-serif';
    const layoutTag = gameState.layoutName ? ' ⬆' + gameState.layoutName : ' ⬆向上进攻';
    ctx.fillText(timeStr + ' ·' + layoutTag, w / 2, 32);

    // 状态带 A 左：金币 / 战士数（正式货币图标，不再用 emoji）
    ctx.textAlign = 'left';
    const goldText = String(Math.floor(player.gold));
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 15px sans-serif';
    if (!this._artIcon(ART_PREFIXES.currency, 'coin', 15, 17, 14, 1)) ctx.fillText('◆', 8, 18);
    ctx.fillText(goldText, 24, 18);
    const marchingWarriors = player.getTotalMarchingWarriors(gameState.marchGroups);
    const bufferedWarriors = player.getBufferedWarriors();
    const warText = String(Math.floor(marchingWarriors + bufferedWarriors));
    ctx.fillStyle = '#EAF8FF';
    ctx.font = 'bold 13px sans-serif';
    if (!this._artIcon(ART_PREFIXES.hud, 'battle', 15, 37, 14, 1)) ctx.fillText('⚔', 8, 38);
    ctx.fillText(warText, 24, 38);

    // 状态带 A 右：敌方金币 / 战士数（右对齐到 enemyRight，与设置按钮左缘保持 ≥14px 呼吸位）
    const enemyRight = w - 109;
    if (enemies.length > 0) {
      const firstEnemy = enemies[0];
      ctx.textAlign = 'right';
      const eGold = String(Math.floor(firstEnemy.gold));
      ctx.fillStyle = '#FCA5A5';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(eGold, enemyRight, 18);
      const eWar = String(Math.floor(firstEnemy.getTotalMarchingWarriors(gameState.marchGroups) + firstEnemy.getBufferedWarriors()));
      ctx.fillText(eWar, enemyRight, 38);
      this._artIcon(ART_PREFIXES.currency, 'coin', enemyRight - ctx.measureText(eGold).width - 10, 18, 12, 0.9);
      this._artIcon(ART_PREFIXES.hud, 'battle', enemyRight - ctx.measureText(eWar).width - 10, 38, 12, 0.9);
    }

    // ===== 对战态势带 55–112：双方大本营 HP 加宽 + VS 徽章 =====
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(0, 55, w, 57);
    const barW = Math.min(150, Math.max(88, w * 0.33));
    const leftCX = w * 0.25;
    const rightCX = w * 0.75;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (player.base && player.base.building) {
      const hpRatio = player.base.building.currentHp / player.base.building.maxHp;
      ctx.fillStyle = '#4ade80';
      ctx.font = '10px sans-serif';
      ctx.fillText(truncateName(player.name) || '我方', leftCX, 69);
      this.drawHPBar(leftCX, 81, hpRatio, barW);
    }
    if (enemies.length > 0) {
      const aliveEnemies = enemies.filter(e => e.isAlive());
      if (aliveEnemies.length > 0 && aliveEnemies[0].base && aliveEnemies[0].base.building) {
        const firstEnemy = aliveEnemies[0];
        const hpRatio = firstEnemy.base.building.currentHp / firstEnemy.base.building.maxHp;
        ctx.fillStyle = '#f87171';
        ctx.font = '10px sans-serif';
        ctx.fillText(truncateName(firstEnemy.name) || '敌方', rightCX, 69);
        this.drawHPBar(rightCX, 81, hpRatio, barW);
      }
    }
    // VS 徽章（纯文字装饰，标记对战关系，非按钮）
    ctx.fillStyle = '#FFD23F';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('VS', w / 2, 79);

    // ===== 棋盘视口内浮层胶囊（栅格图 docs/archive/ui/battle-grid.html：right 2%，top 13.6% ≈ y124）=====
    // 2026-11-20：羁绊胶囊按用户要求移除，仅保留领地 chip。尺寸常量沿用，避免牵动右侧布局。
    const chipY = 124;
    const chipH = 22;
    const chipW = 104;
    const chipR = 9;

    // --- 领地 chip（真实数据 tiles.length，与超时裁定同源）---
    if (player.tiles) {
      const myTiles = player.tiles.length;
      const foeTiles = enemies.length > 0 && enemies[0].tiles ? enemies[0].tiles.length : 0;
      const terrPillX = w - 8 - chipW;
      ctx.fillStyle = 'rgba(6,14,28,0.66)';
      this._roundRectPath(terrPillX, chipY, chipW, chipH, chipR);
      ctx.fill();
      ctx.strokeStyle = 'rgba(234,248,255,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#EAF8FF';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('领地 ' + myTiles + ' : ' + foeTiles, terrPillX + chipW / 2, chipY + chipH / 2 + 1);
    }

    // ===== 手势提示带 h-96–h-16（纯提示，非按钮；战斗操作全靠手势）=====
    const hintY = h - 96;
    ctx.fillStyle = 'rgba(6,14,28,0.70)';
    ctx.fillRect(0, hintY, w, 80);
    const hints = ['点击 · 翻转', '拖动 · 平移', '双指 · 缩放'];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#a0aec0';
    for (let i = 0; i < hints.length; i++) {
      ctx.fillText(hints[i], w * (i + 0.5) / 3, hintY + 40);
    }
  }

  /**
   * 绘制上阵选择界面
   * 玩家在战斗前安排兵种/羁绊上阵
   * 支持拖拽上阵 + 滚动浏览兵种/羁绊卡
   */
  drawDeploySelect(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const summary = gameState.deploymentSummary;
    const drag = gameState.deployDrag || { active: false };
    const profile = gameState.profile;
    const scrollY = gameState.metaScrollY || 0;

    // === 布局（P36：统一走 RenderSystem.deployLayout，与 Game 命中框同源）===
    // 横排元素宽度按屏宽自适应（iPhone 5 320 屏宽下硬编码会溢出左右屏），
    // 区块垂直锚点由 deployLayout 一次性算好，渲染与点击共用同一份，杜绝双源漂移。
    const L = RenderSystem.deployLayout(w, h);
    const autoSynergies = gameState.autoSynergies || [];
    const unitListY = L.unit.listY;

    // 背景 / 标题：接入晴空乐园统一骨架（天蓝→云白 + 底图占位期仅作纹理）
    const leftLimit = RenderSystem.headerLeftLimit(
      [profile?.gold, profile?.diamond, profile?.stardust], w);
    this._screenBg();
    this._screenHeader('对战准备', { cy: L.titleY, accent: UI_THEME.orange, leftLimit });

    // 品质色（Q1-Q6: 白/绿/蓝/紫/橙/红）—— 槽位与卡片共用
    const QUALITY_COLORS = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
    const QUALITY_NAMES = ['普通', '精良', '稀有', '史诗', '传说', '神话'];
    const qualityColor = (q) => QUALITY_COLORS[(q || 1) - 1] || '#9ca3af';

    // === 兵种槽位 ===
    this._sectionLabel('兵种槽位', 15, L.slot.labelY, { accent: UI_THEME.skyDeep, hint: '点击详情 · 长按0.5秒' });

    const uslot = L.slot;
    const uStartX = (w - (uslot.count * uslot.w + (uslot.count - 1) * uslot.gap)) / 2;
    const unitSlots = summary?.units || [];
    for (let i = 0; i < uslot.count; i++) {
      const sx = uStartX + i * (uslot.w + uslot.gap);
      const slotData = unitSlots[i] || { empty: true, slot: i };
      const isDragTarget = drag.active && drag.type === 'unit' &&
        drag.x >= sx && drag.x <= sx + uslot.w && drag.y >= uslot.y && drag.y <= uslot.y + uslot.h;
      const isDragSource = drag.active && drag.type === 'unit' && drag.fromSlot === i;
      const qColor = qualityColor(slotData.quality);

      // 2026-11-23 夜色统一：上阵槽与图鉴卡同族，实槽改深靛蓝渐变底 + 品质色整卡边框，
      // 消除上白下暗的风格割裂；空槽仍为半透暗块表示"待填"。
      const _q = slotData.quality || 1;
      this._cardBg({ x: sx, y: uslot.y, w: uslot.w, h: uslot.h, r: 10 }, {
        tintGradient: slotData.empty ? null : ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)'],
        tint: slotData.empty ? 'rgba(255,255,255,0.10)' : 'rgba(20,36,62,0.97)',
        border: isDragTarget ? UI_THEME.gold : (slotData.empty ? 'rgba(150,180,215,0.40)' : qColor),
        flat: true,
      });
      // 拖拽目标槽：金色光晕 + 呼吸描边，明确"松手放入这里"
      if (isDragTarget && typeof ctx.createRadialGradient === 'function') {
        const tCX = sx + uslot.w / 2, tCY = uslot.y + uslot.h / 2;
        const tg = ctx.createRadialGradient(tCX, tCY, 6, tCX, tCY, uslot.w * 0.8);
        tg.addColorStop(0, hexToRgba(UI_THEME.gold, 0.34));
        tg.addColorStop(1, hexToRgba(UI_THEME.gold, 0));
        ctx.fillStyle = tg;
        ctx.fillRect(sx - 8, uslot.y - 8, uslot.w + 16, uslot.h + 16);
        this._roundRectPath(sx + 1.5, uslot.y + 1.5, uslot.w - 3, uslot.h - 3, 10);
        ctx.strokeStyle = UI_THEME.gold;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      // 2026-11-23 与图鉴一致：立绘按卡高放大、横向溢出由圆角裁剪收口，铺满卡面主体；
      // 名称不再绘制，底部只留品质名 + Lv 细带（见下）。
      let slotArtDrawn = false;
      if (!slotData.empty) {
        const _uid = slotData.artIndex || Number(slotData.unitId || slotData.id || slotData.unitIndex || 0);
        if (_uid >= 1 && _uid <= 40) {
          ctx.save();
          this._roundRectPath(sx, uslot.y, uslot.w, uslot.h, 10);
          ctx.clip();
          const artSpan = uslot.h - 22;
          slotArtDrawn = this._artUnit(_uid, sx + (uslot.w - artSpan) / 2, uslot.y + 2,
            artSpan, artSpan, false, { alpha: 0.98, fit: 'contain' });
          ctx.restore();
        }
      }
      // 高品质(紫及以上)槽位内部微光，强化品质感
      if (!slotData.empty && !isDragSource && (slotData.quality || 1) >= 4) {
        ctx.fillStyle = qColor;
        ctx.globalAlpha = 0.08;
        ctx.fillRect(sx, uslot.y, uslot.w, uslot.h);
        ctx.globalAlpha = 1;
      }
      // 2026-11-30：移除左上角 #N 槽位编号胶囊——上阵顺序改由图鉴卡的「上阵」标记表达，
      // 槽位本身用品质边框 + 立绘区分，编号对玩家无决策价值且遮挡立绘。

      if (slotData.empty && !isDragSource) {
        ctx.fillStyle = 'rgba(234,248,255,0.55)';
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('空槽位', sx + uslot.w / 2, uslot.y + uslot.h / 2);
      } else if (!isDragSource) {
        // emoji 兜底：立绘加载失败时才画，避免与人物图叠字
        if (!slotArtDrawn) {
          ctx.fillStyle = qColor;
          ctx.font = 'bold 26px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(slotData.icon || '?', sx + uslot.w / 2, uslot.y + uslot.h * 0.46);
        }
        // 底部信息细带：深底半透明 + 品质色左条，叠在立绘下缘（与图鉴卡信息条同语言）
        const bandY = uslot.y + uslot.h - 20;
        this._roundRectPath(sx + 2, bandY, uslot.w - 4, 17, 5);
        ctx.fillStyle = 'rgba(6,14,30,0.86)';
        ctx.fill();
        const qNames = ['普通', '精良', '稀有', '史诗', '传说', '神话'];
        ctx.textBaseline = 'middle';
        if (uslot.w < 50) {
          // 窄卡只放居中 Lv，品质已由整卡边框色表达
          ctx.fillStyle = UI_THEME.gold;
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Lv.' + (slotData.level || 1), sx + uslot.w / 2, bandY + 9);
        } else {
          ctx.fillStyle = qColor;
          ctx.font = 'bold 8px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(qNames[(slotData.quality || 1) - 1] || '普通', sx + 5, bandY + 9);
          ctx.fillStyle = UI_THEME.gold;
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText('Lv.' + (slotData.level || 1), sx + uslot.w - 5, bandY + 9);
        }
        ctx.textBaseline = 'alphabetic';
        // P35：品质改由外框颜色 + 品质名表达，移除 ★ 重复计数
      } else {
        // 源槽（正在被拖走）：夜色压暗 + 品质色虚线框 + 中央提示，与跟随卡形成"取出"关系
        ctx.save();
        ctx.fillStyle = 'rgba(8,16,32,0.72)';
        ctx.fillRect(sx, uslot.y, uslot.w, uslot.h);
        if (typeof ctx.setLineDash === 'function') {
          ctx.setLineDash([4, 3]);
          this._roundRectPath(sx + 2, uslot.y + 2, uslot.w - 4, uslot.h - 4, 9);
          ctx.strokeStyle = qColor;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = 'rgba(234,248,255,0.62)';
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('移出中', sx + uslot.w / 2, uslot.y + uslot.h / 2 + 3);
        ctx.restore();
      }
    }

    // === 自动羁绊预览面板（4 类风格羁绊，按上阵兵种自动派生，无需手选） ===
    this._sectionLabel('羁绊', 15, L.synergy.labelY, { accent: '#A855F7', hint: '点击详情 · 自动派生' });

    const ap = L.synergy;
    const aStartX = ap.startX; // 与 Game 点击命中同源（autoSynergyCardLayout）
    for (let i = 0; i < ap.count; i++) {
      const sx = aStartX + i * (ap.size + ap.gap);
      const syn = autoSynergies[i];
      const isActive = syn && syn.level > 0;
      const styleKey = syn?.style || ['melee', 'ranged', 'defense', 'magic'][i];
      const styleColor = STYLE_COLORS[styleKey] || '#a855f7';
      // 2026-11-23 夜色统一：激活态改深靛蓝渐变 + 语义色整卡边框，与兵种卡同族；
      // 未激活保持半透暗块（弱化），文字统一浅色保证暗底可读。
      this._cardBg({ x: sx, y: ap.y, w: ap.size, h: ap.size, r: 10 }, {
        tintGradient: isActive ? ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)'] : null,
        tint: isActive ? 'rgba(20,36,62,0.97)' : 'rgba(255,255,255,0.10)',
        border: isActive ? styleColor : 'rgba(150,180,215,0.38)',
        flat: true,
      });
      // 品质色光晕：激活态图标背后透出风格色径向光，强化主视觉（老基础库无渐变时跳过）
      const synCX = sx + ap.size / 2;
      if (isActive && typeof ctx.createRadialGradient === 'function') {
        const halo = ctx.createRadialGradient(synCX, ap.y + 34, 4, synCX, ap.y + 34, ap.size * 0.52);
        halo.addColorStop(0, hexToRgba(styleColor, 0.34));
        halo.addColorStop(1, hexToRgba(styleColor, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(sx, ap.y, ap.size, ap.size);
      }
      // 2026-11-23 图标放大：正式 synergy 贴图 48px 占卡面上部主体，emoji 仅兜底
      let synArtDrawn = this._artIcon(ART_PREFIXES.synergy, styleKey, synCX, ap.y + 34, 48, isActive ? 0.98 : 0.42);
      if (!synArtDrawn) {
        ctx.fillStyle = isActive ? styleColor : 'rgba(234,248,255,0.42)';
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(syn?.icon || '?', synCX, ap.y + 45);
      }
      // 底部深底信息条：名称 + Lv（与兵种图鉴卡同语言，暗底可读）
      const synBandY = ap.y + ap.size - 27;
      this._roundRectPath(sx + 3, synBandY, ap.size - 6, 24, 7);
      ctx.fillStyle = isActive ? 'rgba(6,14,30,0.90)' : 'rgba(6,14,30,0.76)';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isActive ? UI_THEME.cloud : 'rgba(234,248,255,0.58)';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(syn?.name || '羁绊', synCX, synBandY + 9);
      ctx.fillStyle = isActive ? UI_THEME.gold : 'rgba(234,248,255,0.50)';
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(isActive ? `Lv.${syn.level}/${syn.maxLevel || 6}` : '未激活', synCX, synBandY + 18);
      ctx.textBaseline = 'alphabetic';
    }

    // === 建筑强化展示 ===
    this._sectionLabel('建筑强化', 15, L.building.labelY, { accent: UI_THEME.orange, hint: '点击升级' });

    const bldSlotW = L.building.w, bldSlotH = L.building.h, bldGap = L.building.gap;
    const bldStartX = (w - (3 * bldSlotW + 2 * bldGap)) / 2;
    const bldSlotY = L.building.y;
    const buildings = summary?.buildings || {};
    // 2026-12-04：原「兵营强化」卡改为「主城强化」（兵营属性已由兵种决定）。
    // 主城暂无专用 building_up 贴图，复用城堡语义最接近的 barracks 图标 + 🏰 兜底。
    const bldKeys = ['headquarters', 'arrow_tower', 'gold_mine'];
    const bldNames = { headquarters: '主城', arrow_tower: '箭塔', gold_mine: '金矿' };
    const bldArtKeys = ['barracks', 'tower', 'mine'];
    const bldFallback = ['🏰', '➶', '◆'];
    for (let i = 0; i < 3; i++) {
      const bldType = bldKeys[i];
      const bldData = buildings[bldType] || { level: 1, maxLevel: 1 };
      const sx = bldStartX + i * (bldSlotW + bldGap);
      // 2026-11-23 夜色统一：建筑卡同族深靛蓝渐变 + 橙色整卡边框/左条
      this._cardBg({ x: sx, y: bldSlotY, w: bldSlotW, h: bldSlotH, r: 10 }, {
        tintGradient: ['rgba(58,50,86,0.96)', 'rgba(28,28,52,0.97)'],
        tint: 'rgba(28,28,52,0.97)',
        border: 'rgba(249,138,66,0.92)',
        edge: UI_THEME.orange,
        edgeSide: 'left',
        flat: true,
      });
      // 2026-11-23 图标放大：正式 building_up 贴图 40px 占卡面上部主体，emoji 仅兜底
      let bldArtDrawn = this._artIcon(ART_PREFIXES.buildingUp, bldArtKeys[i],
        sx + bldSlotW / 2, bldSlotY + 27, 40, 0.98);
      if (!bldArtDrawn) {
        ctx.fillStyle = UI_THEME.orangeDeep;
        ctx.font = 'bold 30px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bldFallback[i], sx + bldSlotW / 2, bldSlotY + 38);
      }
      // 底部深底信息条：名称 + Lv + 可升级提示（与图鉴卡同语言）
      const bldBandY = bldSlotY + bldSlotH - 25;
      this._roundRectPath(sx + 3, bldBandY, bldSlotW - 6, 23, 7);
      ctx.fillStyle = 'rgba(8,10,26,0.88)';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = UI_THEME.cloud;
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(bldNames[bldType] || bldType, sx + bldSlotW / 2, bldBandY + 8);
      const isMaxLevel = bldData.level >= bldData.maxLevel;
      ctx.fillStyle = isMaxLevel ? '#4ADE80' : UI_THEME.gold;
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(`Lv.${bldData.level}/${bldData.maxLevel}` + (isMaxLevel ? '' : '  ▸'),
        sx + bldSlotW / 2, bldBandY + 17);
      ctx.textBaseline = 'alphabetic';
    }
    // 旧版"已拥有羁绊列表"已废弃（2026-09-09 改造：羁绊不再手选）
    // 当前等级加成由上方 autoSynergyPanel 卡片直接展示

    // === 「兵种图鉴」标题栏（固定区，不随兵种列表滚动） ===
    const unitCards = gameState.unitCards || gameState.collectedUnits || [];
    const ownedCount = unitCards.filter(u => u.owned !== false).length;
    const totalCount = unitCards.length || 40;
    this._sectionLabel(`兵种图鉴  ${ownedCount}/${totalCount}`, 15, L.unit.labelY, {
      accent: UI_THEME.skyDeep, hint: '点击详情 · 长按0.5秒',
    });

    // === 列表容器底：填满可视区（图鉴40张卡恒超过一屏，不再需要自适应空态） ===
    const _listTop = unitListY - 6;
    const _listMaxH = L.scrollAreaBottom - unitListY + 4;
    const _unitRows = Math.ceil(Math.max(1, unitCards.length) / Math.max(1, L.unit.perRow));
    const _contentH = _unitRows * (L.unit.h + L.unit.gap) - L.unit.gap + 16;
    const _listH = Math.min(_listMaxH, Math.max(_contentH, 128));
    this._cardBg(
      { x: 8, y: _listTop, w: w - 16, h: _listH, r: 14 },
      { tint: 'rgba(6,14,28,0.34)', flat: true }
    );

    // === 可滚动区域：兵种卡列表（clip 顶部 = unitListY，标题成为固定头不随滚动） ===
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, unitListY, w, L.scrollAreaBottom - unitListY);
    ctx.clip();

    // --- 兵种卡列表（4列大卡：立绘为主视觉，已拥有亮卡 / 未拥有暗卡） ---
    const card = L.unit;
    const cardStartX = (w - (card.perRow * card.w + (card.perRow - 1) * card.gap)) / 2;
    const deployedUnits = profile?.deployment?.units || [];
    // 2026-11-23 比例还原：图鉴卡不再用 96×96 裁切小图（会把 174×216 原图裁成方形）。
    // 取景框固定按原图 174:216 计算，与卡宽无关；这样 375 与 430 屏宽下角色裁切一致。
    // cover 在等比例框内不裁源图，只做缩放；窄屏卡宽不足时由圆角裁剪收掉极少左右边缘。
    const cardArtH = card.h;
    const cardArtW = card.h * (174 / 216);

    for (let i = 0; i < unitCards.length; i++) {
      const col = i % card.perRow;
      const row = Math.floor(i / card.perRow);
      const cx = cardStartX + col * (card.w + card.gap);
      const cy = unitListY + row * (card.h + card.gap) - scrollY;
      const unit = unitCards[i];
      const owned = unit.owned !== false;
      const isDeployed = deployedUnits.includes(unit.id);
      const isDragging = drag.active && drag.id === unit.id && drag.type === 'unit';
      const qColor = qualityColor(unit.quality);
      const centerX = cx + card.w / 2;

      // 2026-11-24：未拥有卡同样表达品质——降透明度的品质色整卡边框 + 信息条品质名。
      // 描边不交给 _cardBg —— 立绘会盖住卡内描边，改到本卡绘制末尾统一补画。
      const cardBorder = isDragging ? UI_THEME.gold
        : (owned ? qColor : hexToRgba(qColor, 0.66));
      this._cardBg({ x: cx, y: cy, w: card.w, h: card.h, r: 12 }, {
        tintGradient: isDragging ? ['rgba(58,92,140,0.96)', 'rgba(32,54,86,0.96)']
          : (owned ? ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)']
                   : ['rgba(20,34,58,0.94)', 'rgba(10,19,36,0.96)']),
        edge: isDragging ? null : (owned ? qColor : hexToRgba(qColor, 0.5)),
        edgeSide: 'left',
        flat: true, // 夜色卡面必须平面底：_drawRaisedCard 预填白柔光会把夜色冲成灰白板
      });

      // 2026-11-24：抽出补画描边，拖拽中只留卡底占位时也必须走一次，
      // 否则原卡只剩 _cardBg 的左侧品质色条，四边轮廓断裂（用户截图的空框问题）。
      const strokeCardBorder = () => {
        this._roundRectPath(cx + 1.5, cy + 1.5, card.w - 3, card.h - 3, 10.5);
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = 3; // 品质边框加粗到 3px，夜色底上清晰可辨
        ctx.stroke();
      };
      if (isDragging) {
        strokeCardBorder();
        continue;
      }

      // ---- 立绘：按卡高放大铺满整卡，圆角裁剪收口；底部信息条随后叠在立绘上 ----
      ctx.save();
      this._roundRectPath(cx, cy, card.w, card.h, 12);
      ctx.clip();
      let unitArtDrawn = false;
      ctx.save();
      if (!owned) ctx.globalAlpha = 0.46; // 未拥有：压暗但仍可辨认是哪只兵种
      if (unit.artIndex >= 1 && unit.artIndex <= 40) {
        unitArtDrawn = this._artUnit(unit.artIndex, cx + (card.w - cardArtW) / 2, cy,
          cardArtW, cardArtH, false, { alpha: 0.98, fit: 'cover' });
      }
      ctx.restore();
      if (!unitArtDrawn) {
        ctx.save();
        if (!owned) ctx.globalAlpha = 0.4;
        ctx.fillStyle = qColor;
        ctx.font = 'bold 40px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(unit.icon || '?', centerX, cy + card.h * 0.52);
        ctx.restore();
      }
      ctx.restore();

      // ---- 底部信息条：半透明深底框叠在立绘上（角色名不再占卡面） ----
      // 2026-11-30：压到单行高度（10px 字 + 上下各 4px），已拥有/未拥有都收敛为单行。
      const infoH = 18;
      const infoY = cy + card.h - infoH - 2;
      // 2026-11-30：文字距卡边 10px，距信息条内边 7px，避免顶到描边。
      const infoInset = 10;
      const infoMidY = infoY + infoH / 2;
      this._roundRectPath(cx + 3, infoY, card.w - 6, infoH, 7);
      ctx.fillStyle = owned ? 'rgba(6,14,30,0.88)' : 'rgba(4,10,22,0.92)';
      ctx.fill();
      ctx.strokeStyle = owned ? 'rgba(234,248,255,0.34)' : 'rgba(234,248,255,0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      if (owned) {
        // 2026-11-30：风格标签移除，信息条只保留一行——等级（左）+ 招募进度（右，无「招募」字样），垂直居中。
        ctx.textAlign = 'left';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillStyle = UI_THEME.gold;
        ctx.fillText('Lv.' + unit.level, cx + infoInset, infoMidY);
        ctx.textAlign = 'right';
        ctx.font = 'bold 10px sans-serif';
        if (unit.level >= MAX_UNIT_LEVEL) {
          ctx.fillStyle = '#6ee7a8';
          ctx.fillText('MAX', cx + card.w - infoInset, infoMidY);
        } else if (unit.recruitRequired > 0) {
          const needed = unit.recruitRequired * unit.level;
          const current = unit.recruitCount || 0;
          ctx.fillStyle = current >= needed ? '#6ee7a8' : 'rgba(234,248,255,0.86)';
          ctx.fillText(current + '/' + needed, cx + card.w - infoInset, infoMidY);
        }
      } else {
        // 2026-11-24：图鉴不是招募商店，解锁花费数值放在卡下无决策语境，去掉。
        // 2026-11-30：信息条压到单行，品质名（左）+ 行动提示（右）同排；卡框已表达品质色。
        ctx.textAlign = 'left';
        ctx.font = 'bold 9px sans-serif';
        ctx.fillStyle = qColor;
        ctx.fillText(QUALITY_NAMES[(unit.quality || 1) - 1] || '普通', cx + infoInset, infoMidY);
        ctx.textAlign = 'right';
        ctx.font = '9px sans-serif';
        ctx.fillStyle = 'rgba(234,248,255,0.72)';
        ctx.fillText('去招募', cx + card.w - infoInset, infoMidY);
      }
      ctx.textBaseline = 'alphabetic';

      // ---- 角标：上阵标记 / 可升级 / 未拥有锁 ----
      // 2026-11-30：上阵编号「阵N」统一改为「上阵」——玩家只需知道已上阵，顺序在图鉴排序中已表达。
      if (isDeployed) {
        const tagW = 24, tagH = 12;
        const tagX = cx + 4, tagY = cy + 4;
        ctx.save();
        this._roundRectPath(tagX, tagY, tagW, tagH, tagH / 2);
        ctx.fillStyle = UI_THEME.skyDeep;
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = UI_THEME.white;
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('上阵', tagX + tagW / 2, tagY + tagH / 2 + 0.5);
        ctx.textBaseline = 'alphabetic';
      } else if (owned && DeploymentSystem.isUnitUpgradeable(unit.id)) {
        // 2026-11-23：原 #22c55e 与 Q2 绿色品质边框同色，无法分辨；
        // 改明黄 + 深棕描边，与 Q1~Q6 品质色全部区分，↑ 语义也更醒目。
        ctx.beginPath();
        ctx.arc(cx + card.w - 9, cy + 9, 8, 0, Math.PI * 2);
        ctx.fillStyle = UI_THEME.gold;
        ctx.fill();
        ctx.strokeStyle = '#8A5A00';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#7A4A00';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('↑', cx + card.w - 9, cy + 9 + 0.5);
        ctx.textBaseline = 'alphabetic';
      } else if (!owned) {
        // 「未拥有」胶囊（左上角）
        const tagW = 40, tagH = 13;
        const tagX = cx + 4, tagY = cy + 4;
        ctx.save();
        this._roundRectPath(tagX, tagY, tagW, tagH, tagH / 2);
        ctx.fillStyle = 'rgba(6,14,28,0.72)';
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(234,248,255,0.9)';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('未拥有', tagX + tagW / 2, tagY + tagH / 2 + 0.5);
        ctx.textBaseline = 'alphabetic';
      }

      // ---- 描边补画：立绘与信息条会盖住卡底描边，最后统一描一次保证四边与圆角完整 ----
      strokeCardBorder();
    }

    ctx.restore(); // 恢复 clip（滚动区仅兵种卡列表）

    // === 底部提示（开战入口在大厅「开战」按钮，本界面仅布阵） ===
    // 2026-11-21 A 类 P2-7：两行提示收进一个云白操作带，消除悬空文字；去 ⚔ emoji。
    // 2026-11-23：提示带几何收进 deployLayout（与滚动区底边同一真相源），
    // 底边与返回按钮齐平(距底16)，避免渲染与布局两处硬编码漂移。
    // 2026-11-24：随布阵整体夜色化——去云白纯底，改深靛蓝渐变 + 浅色字，与图鉴卡同族。
    const tip = L.tipBand;
    this._cardBg({ x: tip.x, y: tip.y, w: tip.w, h: tip.h, r: 10 }, {
      tintGradient: ['rgba(46,72,112,0.94)', 'rgba(16,30,54,0.96)'],
      tint: 'rgba(16,30,54,0.96)', border: 'rgba(126,170,220,0.42)', flat: true,
    });
    ctx.fillStyle = '#EAF8FF';
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('点击卡片查看详情  |  长按0.5秒后拖动兵种卡上阵', tip.x + tip.w / 2, tip.y + 16);
    ctx.fillStyle = 'rgba(198,220,244,0.82)';
    ctx.fillText('布阵完成后回大厅点「开战」出战', tip.x + tip.w / 2, tip.y + 34);
    ctx.textBaseline = 'alphabetic';

    // === 拖拽视觉反馈（仅兵种）===
    // 2026-11-23 升级：跟随卡从白底 emoji 旧样式改为与图鉴卡同语言的夜色立绘卡，
    // 品质色整卡边框 + 立绘铺满 + 深底信息条，拿起状态一眼可辨。
    if (drag.active && drag.type === 'unit') {
      const deployables = ConfigLoader.getSafe('deployables');
      const cfg = deployables?.units?.[drag.id];
      if (cfg) {
        const dqColor = qualityColor(cfg.quality);
        const dCX = drag.x, dTop = drag.y - 46, dW = 76, dH = 92;
        ctx.save();
        ctx.globalAlpha = 0.94;
        // 品质色光晕（跟手卡轻微提亮，强化"已拿起"）
        if (typeof ctx.createRadialGradient === 'function') {
          const halo = ctx.createRadialGradient(dCX, drag.y, 8, dCX, drag.y, dW * 0.72);
          halo.addColorStop(0, hexToRgba(dqColor, 0.30));
          halo.addColorStop(1, hexToRgba(dqColor, 0));
          ctx.fillStyle = halo;
          ctx.fillRect(dCX - dW, dTop - 10, dW * 2, dH + 20);
        }
        // 夜色卡底
        this._cardBg({ x: dCX - dW / 2, y: dTop, w: dW, h: dH, r: 12 }, {
          tintGradient: ['rgba(46,72,112,0.97)', 'rgba(20,36,62,0.98)'],
          tint: 'rgba(20,36,62,0.98)', flat: true,
        });
        // 立绘铺满，圆角裁剪收口
        ctx.save();
        this._roundRectPath(dCX - dW / 2, dTop, dW, dH, 12);
        ctx.clip();
        let dragArtDrawn = false;
        const dArtIdx = getUnitArtIndex(drag.id);
        if (dArtIdx >= 1 && dArtIdx <= 40) {
          dragArtDrawn = this._artUnit(dArtIdx, dCX - dW / 2, dTop, dW, dH, true, { alpha: 1, fit: 'contain' });
        }
        ctx.restore();
        if (!dragArtDrawn) {
          ctx.fillStyle = dqColor;
          ctx.font = 'bold 40px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cfg.icon || '?', dCX, drag.y - 6);
        }
        // 深底信息条：名称 + Lv
        const dBandY = dTop + dH - 26;
        this._roundRectPath(dCX - dW / 2 + 3, dBandY, dW - 6, 23, 7);
        ctx.fillStyle = 'rgba(6,14,30,0.90)';
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = UI_THEME.cloud;
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(cfg.name || '?', dCX, dBandY + 8);
        ctx.fillStyle = UI_THEME.gold;
        ctx.font = 'bold 9px sans-serif';
        const collectedUnit = profile?.collectedUnits?.[drag.id];
        ctx.fillText('Lv.' + (collectedUnit?.level || 1), dCX, dBandY + 17);
        ctx.textBaseline = 'alphabetic';
        // 品质色整卡描边补画（立绘会盖住卡底描边）
        this._roundRectPath(dCX - dW / 2 + 1.5, dTop + 1.5, dW - 3, dH - 3, 11);
        ctx.strokeStyle = dqColor;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
    }

    // === 招募面板覆盖层 ===
    if (gameState.showRecruitPanel && gameState.recruitableUnits) {
      this._drawRecruitPanel(gameState);
    }

    // === 建筑详情面板覆盖层(P33: 优先于兵种详情面板渲染,但两者不会同时打开) ===
    // P35：羁绊详情面板（点击羁绊卡弹出）
    if (gameState.synergyDetailId && gameState.synergyDetailData) {
      this._drawSynergyDetailPanel(gameState);
    } else if (gameState.buildingDetailType && gameState.buildingDetailData) {
      this._drawBuildingDetailPanel(gameState);
    } else if (gameState.unitDetailId && gameState.unitDetailData) {
      this._drawUnitDetailPanel(gameState);
    }

  }

  /**
   * 绘制招募面板
   */
  _drawRecruitPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const profile = gameState.profile;
    const recruitable = gameState.recruitableUnits || [];

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    // 面板
    const panelW = Math.min(w - 20, 340);
    const panelH = Math.min(h - 80, 460);
    const panelX = (w - panelW) / 2;
    const panelY = 50;

    // 夜色面板 + 紫色强调条（招募题材色，几何不变）
    this._cardBg({ x: panelX, y: panelY, w: panelW, h: panelH }, {
      r: 18, tintGradient: ['rgba(20,38,68,0.98)', 'rgba(10,20,42,0.99)'],
      tint: 'rgba(10,20,42,0.99)', border: NIGHT.border,
      edge: '#A855F7', edgeSide: 'left',
    });

    // 标题（浅色文字 + 正式图标）
    this._artIcon(ART_PREFIXES.nav, 'gacha', panelX + 36, panelY + 20, 18, 0.95);
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('招募兵种', panelX + panelW / 2, panelY + 20);

    // 货币显示：正式资源图标 + 数值（与顶部资源栏同源）
    this._drawCurrencyRun([['gold', profile?.gold || 0], ['stardust', profile?.stardust || 0]],
      panelX + 14, panelY + 38, { plus: false, iconSize: 11, fontSize: 10, color: NIGHT.body });

    // 关闭按钮：图片优先，几何不变（与 Game 命中同源）
    this._drawCloseButton({ x: panelX + panelW - 35, y: panelY + 5, w: 30, h: 30 },
      { style: 'night', fontSize: 16, glyph: '×' });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 兵种卡片列表
    const cardW = 140, cardH = 85, cardGap = 8;
    const cols = Math.floor((panelW - 20) / (cardW + cardGap));
    const listStartY = panelY + 50;
    const styleNames = { melee: '近战', ranged: '远程', defense: '防御', magic: '法术' };

    if (recruitable.length === 0) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('所有兵种已招募完毕！', panelX + panelW / 2, listStartY + 40);
      return;
    }

    for (let i = 0; i < recruitable.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = panelX + 10 + col * (cardW + cardGap);
      const cy = listStartY + row * (cardH + cardGap);
      const unit = recruitable[i];

      // 卡片背景（夜色卡，可招募=明黄描边，资源不足=弱面，几何不变）
      this._cardBg({ x: cx, y: cy, w: cardW, h: cardH, r: 10 }, {
        r: 10,
        tintGradient: unit.affordable ? NIGHT.card : NIGHT.cardSoft,
        tint: NIGHT.solid,
        border: unit.affordable ? UI_THEME.gold : NIGHT.borderDim,
      });

      // 图标：正式立绘（与图鉴同源），失败回退 emoji
      const _rArt = getUnitArtIndex(unit.id);
      let recruitArtDrawn = false;
      if (_rArt >= 1 && _rArt <= 40) {
        recruitArtDrawn = this._artUnit(_rArt, cx + 5, cy + 3, 40, 48, false, { alpha: 0.98, fit: 'cover' });
      }
      if (!recruitArtDrawn) {
        ctx.fillStyle = unit.affordable ? '#7FC9EC' : NIGHT.hint;
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(unit.icon || '?', cx + 25, cy + 25);
      }

      // 名称
      ctx.fillStyle = unit.affordable ? NIGHT.title : NIGHT.hint;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(unit.name || '?', cx + 48, cy + 18);

      // 战斗风格
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px sans-serif';
      const styles = (unit.combatStyles || []).map(s => styleNames[s] || s).join('/');
      ctx.fillText(styles, cx + 48, cy + 32);

      // 特殊能力
      if (unit.special) {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '8px sans-serif';
        ctx.fillText('特: ' + (unit.special.desc || unit.special.type || '未知'), cx + 48, cy + 45);
      }

      // 费用：正式资源图标 + 数值
      this._drawCurrencyRun([['stardust', unit.cost.starDust], ['gold', unit.cost.gold]],
        cx + 8, cy + 68, { plus: false, iconSize: 10, fontSize: 10, color: NIGHT.body });

      // 招募提示
      ctx.fillStyle = unit.affordable ? ON_DARK.green : '#F87171';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(unit.affordable ? '点击招募' : '资源不足', cx + cardW - 8, cy + 68);
      ctx.textBaseline = 'alphabetic';
    }
  }

  /**
   * 绘制建筑详情/升级面板(P33)
   * 复用 _drawUnitDetailPanel 视觉风格但更紧凑(建筑无技能列表)
   */
  /**
   * 布阵界面羁绊卡几何（渲染与 Game 点击命中同源）
   * 固定 4 类风格，顺序 melee → ranged → defense → magic，正方形卡
   */
  static autoSynergyCardLayout(screenWidth, y = 170) {
    // 2026-11-23 图标放大：羁绊卡 65→80 正方形，正式 synergy 贴图做主视觉，
    // 底部深底信息条放名称+Lv。窄屏收敛到 68 保证 4 张 + 3 间距不溢出。
    const count = 4;
    const gap = 6;
    const size = Math.max(68, Math.min(80, Math.floor((screenWidth - 16 - (count - 1) * gap) / count)));
    const startX = (screenWidth - (count * size + (count - 1) * gap)) / 2;
    return { count, size, gap, y, startX };
  }

  /**
   * 布阵界面完整垂直布局（P36：渲染与 Game 命中框的单一真相源）
   *
   * 背景：此前 RenderSystem 与 Game 各自硬编码 buildY / unitListY 等锚点，
   * 两边必须手工同步（P33 曾因不同步导致命中错位）。这里改为一次性算出全部
   * 区块的 label / 内容 Y 与几何，两侧共用同一份结果。
   *
   * 垂直节奏（自上而下）：标题 → 兵种槽位 → 羁绊 → 建筑强化 → 已拥有兵种列表
   * 区块之间统一留 SECTION_GAP（按屏高分档，矮屏不至于把列表挤没）。
   *
   * @param {number} w 屏宽（inner 坐标）
   * @param {number} h 屏高（inner 坐标）
   */
  static deployLayout(w, h) {
    // 区块间距：屏高越大留得越开（矮屏 14 / 中屏 18 / 高屏 22）
    const SECTION_GAP = h >= 780 ? 24 : (h >= 680 ? 20 : 16);

    const titleY = 25;

    // --- 兵种槽位（顶部区域，须避开统一资源栏 0~50 的覆盖带）---
    const slotLabelY = 62;
    const slotY = 72;
    // 上阵槽（2026-11-23 与图鉴一致化）：立绘放大占主体，去名称，只留品质+Lv 细带。
    // 2026-11-24：高度提为 Layout 共享常量，大厅预览卡同尺寸。
    const slotH = DEPLOY_UNIT_SLOT_H;

    // --- 羁绊（4 类风格卡，正方形）---
    const synLabelY = slotY + slotH + SECTION_GAP;
    const synPanel = RenderSystem.autoSynergyCardLayout(w, synLabelY + 10);

    // --- 建筑强化（3 张卡）---
    const bldLabelY = synPanel.y + synPanel.size + SECTION_GAP;
    const bldY = bldLabelY + 10;
    // 2026-11-23 图标放大：建筑卡 50→78，正式 building_up 贴图做主视觉，底部深底信息条
    const bldH = 78;

    // --- 已拥有兵种（可滚动区，标题固定不随滚动）---
    const unitLabelY = bldY + bldH + SECTION_GAP;
    // 卡片改成云白厚底后投影更明显，标题与首行卡之间留 12px 呼吸位
    const unitListY = unitLabelY + 12;

    return {
      sectionGap: SECTION_GAP,
      titleY,
      slot: {
        y: slotY,
        h: slotH,
        labelY: slotLabelY,
        gap: 5,
        count: 6,
        w: rowItemWidth(6, 5, w, 8, LAYOUT_MIN.unitSlot, LAYOUT_DESIGN_MAX.unitSlot),
      },
      synergy: Object.assign({ labelY: synLabelY }, synPanel),
      building: {
        y: bldY,
        h: bldH,
        labelY: bldLabelY,
        // 3 张建筑卡按屏宽自适应：320 窄屏下固定 105 会溢出右边界
        w: Math.min(105, Math.floor((w - 16 - 2 * 8) / 3)),
        gap: 8,
        count: 3,
      },
      unit: {
        listY: unitListY,
        labelY: unitLabelY,
        // 4列大卡（2026-11-23 图鉴改造）：立绘60px做主视觉，卡高108。
        // 宽度不套 LAYOUT_DESIGN_MAX.unitCard(58) — 那会把卡夹回小卡尺寸；
        // 4列在320窄屏下 ideal≈70，本就高于58，直接用 rowItemWidth 自适应即可。
        w: rowItemWidth(4, 8, w, 8, LAYOUT_MIN.unitCard),
        h: 108,
        gap: 8,
        perRow: 4,
      },
      // 2026-11-23：提示带下移到返回按钮同一行——底边与返回按钮(距底16)齐平。
      // 返回按钮 y=h-51..h-16，提示带高48 → tipBandY=h-64（占 h-64~h-16）。
      // 滚动区 h-72 在提示带顶边上方 8px 收口，既不重叠又比旧值 h-112 多出 40px 可视高度。
      tipBand: { x: 104, y: h - 64, w: w - 104 - 16, h: 48 },
      scrollAreaBottom: h - 72,
      tipY1: h - 48,
      tipY2: h - 32,
    };
  }

  /**
   * 羁绊详情面板（P35：点击羁绊卡弹出，说明激活方式与各级效果）
   */
  _drawSynergyDetailPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const d = gameState.synergyDetailData;
    if (!d) return;

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    const { panelW, panelH, panelX, panelY } = RenderSystem.synergyDetailPanelLayout(w, h);
    const styleColor = { melee: '#ef4444', ranged: '#22c55e', defense: '#3b82f6', magic: '#a855f7' }[d.style] || '#a855f7';

    // 2026-11-23 夜色重设计：深靛蓝渐变 + 风格色整卡边框，与兵种详情同族
    this._cardBg({ x: panelX, y: panelY, w: panelW, h: panelH }, {
      r: 18,
      tintGradient: ['rgba(32,52,84,0.985)', 'rgba(14,26,48,0.99)'],
      tint: 'rgba(14,26,48,0.99)',
      border: styleColor,
      flat: true,
    });

    ctx.textBaseline = 'middle';

    // 关闭按钮：图片优先，几何不变（与 Game._handleSynergyDetailTap 命中同源）
    this._drawCloseButton({ x: panelX + panelW - 36, y: panelY + 10, w: 26, h: 26 },
      { style: 'detail', fontSize: 15 });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 大图标主视觉：风格色径向光晕 + 正式 synergy 贴图（未激活压暗）
    const heroCX = panelX + panelW / 2, heroCY = panelY + 90, heroSpan = 112;
    if (typeof ctx.createRadialGradient === 'function') {
      const halo = ctx.createRadialGradient(heroCX, heroCY, 8, heroCX, heroCY, heroSpan * 0.78);
      halo.addColorStop(0, hexToRgba(styleColor, d.active ? 0.40 : 0.18));
      halo.addColorStop(0.6, hexToRgba(styleColor, d.active ? 0.14 : 0.06));
      halo.addColorStop(1, hexToRgba(styleColor, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(heroCX - heroSpan, heroCY - heroSpan, heroSpan * 2, heroSpan * 2);
    } else {
      ctx.fillStyle = hexToRgba(styleColor, d.active ? 0.12 : 0.06);
      ctx.beginPath();
      ctx.arc(heroCX, heroCY, heroSpan * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    let heroDrawn = this._artIcon(ART_PREFIXES.synergy, d.style, heroCX, heroCY, 80, d.active ? 1 : 0.5);
    if (!heroDrawn) {
      ctx.fillStyle = styleColor;
      ctx.font = 'bold 66px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.icon || '?', heroCX, heroCY);
    }

    // 信息条：不透明深底 + 风格色描边，叠在图标下缘
    const bandY = panelY + 136;
    this._roundRectPath(panelX + 12, bandY, panelW - 24, 44, 10);
    ctx.fillStyle = '#0a1428';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(styleColor, 0.58);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = UI_THEME.cloud;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(d.name || '?', panelX + panelW / 2, bandY + 15);
    ctx.fillStyle = d.active ? UI_THEME.gold : 'rgba(234,248,255,0.60)';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(d.active ? `Lv.${d.level}/${d.maxLevel} · ${d.count} 个上阵` : '未激活 · 上阵对应风格兵种',
      panelX + panelW / 2, bandY + 32);

    // 内容区：浅色文字 + 风格色标题
    let y = panelY + 198;
    const leftX = panelX + 18;
    ctx.textAlign = 'left';
    ctx.fillStyle = styleColor;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('如何激活', leftX, y);
    y += 18;
    ctx.fillStyle = 'rgba(234,248,255,0.86)';
    ctx.font = '11px sans-serif';
    ctx.fillText(d.activateDesc, leftX + 6, y);
    y += 16;
    ctx.fillStyle = d.active ? '#6ee7a8' : 'rgba(234,248,255,0.60)';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(d.currentDesc, leftX + 6, y);
    y += 16;
    if (d.sourceUnits && d.sourceUnits.length > 0) {
      ctx.fillStyle = 'rgba(234,248,255,0.60)';
      ctx.font = '10px sans-serif';
      const line = '贡献兵种: ' + d.sourceUnits.map((u) => `${u.icon}${u.name}`).join(' ');
      ctx.fillText(line.length > 30 ? line.slice(0, 29) + '…' : line, leftX + 6, y);
      y += 16;
    }

    y += 6;
    ctx.fillStyle = styleColor;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('等级效果', leftX, y);
    y += 18;
    for (const lv of d.levels || []) {
      if (y > panelY + panelH - 30) break;
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = lv.isCurrent ? UI_THEME.gold : (lv.active ? '#6ee7a8' : 'rgba(234,248,255,0.46)');
      ctx.textAlign = 'left';
      ctx.fillText(`Lv.${lv.level}`, leftX + 6, y);
      ctx.font = '10px sans-serif';
      ctx.fillStyle = lv.isCurrent ? UI_THEME.gold : (lv.active ? 'rgba(234,248,255,0.86)' : 'rgba(234,248,255,0.46)');
      ctx.fillText((lv.effects || []).join('  '), leftX + 50, y);
      y += 15;
    }

    // 底部提示
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(234,248,255,0.50)';
    ctx.font = '9px sans-serif';
    ctx.fillText(d.tip || '', panelX + panelW / 2, panelY + panelH - 14);
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 建筑效果文案（当前等级）
   */
  static buildingEffectLines(buildingType, stats) {
    if (!stats) return ['—'];
    // 2026-12-04：原兵营强化卡改为主城（兵营属性由兵种决定）
    if (buildingType === 'headquarters') {
      return [
        `生命 ${stats.hp || 0}    产金 ${stats.goldRate || 0}/秒`,
        `防御 ${stats.defense || 0}    攻击 ${stats.attackDamage || 0}`,
      ];
    }
    if (buildingType === 'barracks') {
      return [
        `生命 ${stats.hp || 0}    出兵速率 ${stats.warriorRate || 0}`,
        `防御 ${stats.defense || 0}    建造 ${stats.cost || 0}`,
      ];
    }
    if (buildingType === 'arrow_tower') {
      return [
        `生命 ${stats.hp || 0}    攻击 ${stats.attackDamage || 0}`,
        `射程 ${stats.range || 0}    攻速 ${stats.attackCooldown || 0}s    防御 ${stats.defense || 0}`,
      ];
    }
    if (buildingType === 'gold_mine') {
      return [
        `生命 ${stats.hp || 0}    产金 ${stats.goldRate || 0}/秒`,
        `建造 ${stats.cost || 0}`,
      ];
    }
    return ['—'];
  }

  /**
   * 建筑升级前后对比文案（当前等级 → 下一级）
   */
  static buildingDiffLines(buildingType, cur, next) {
    if (!cur || !next) return [];
    if (buildingType === 'headquarters') {
      return [
        `生命 ${cur.hp || 0} → ${next.hp || 0}    产金 ${cur.goldRate || 0} → ${next.goldRate || 0}/秒`,
        `防御 ${cur.defense || 0} → ${next.defense || 0}    攻击 ${cur.attackDamage || 0} → ${next.attackDamage || 0}`,
      ];
    }
    if (buildingType === 'barracks') {
      return [
        `生命 ${cur.hp || 0} → ${next.hp || 0}    出兵速率 ${cur.warriorRate || 0} → ${next.warriorRate || 0}`,
        `防御 ${cur.defense || 0} → ${next.defense || 0}    建造 ${cur.cost || 0} → ${next.cost || 0}`,
      ];
    }
    if (buildingType === 'arrow_tower') {
      return [
        `生命 ${cur.hp || 0} → ${next.hp || 0}    攻击 ${cur.attackDamage || 0} → ${next.attackDamage || 0}`,
        `射程 ${cur.range || 0} → ${next.range || 0}    攻速 ${cur.attackCooldown || 0} → ${next.attackCooldown || 0}s`,
      ];
    }
    if (buildingType === 'gold_mine') {
      return [
        `生命 ${cur.hp || 0} → ${next.hp || 0}    产金 ${cur.goldRate || 0} → ${next.goldRate || 0}/秒`,
        `建造 ${cur.cost || 0} → ${next.cost || 0}`,
      ];
    }
    return [];
  }

  _drawBuildingDetailPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const bld = gameState.buildingDetailData;
    if (!bld) return;

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    // 布局（与 Game._handleBuildingDetailTap 共享，含升级按钮命中区）
    const L = RenderSystem.buildingDetailPanelLayout(w, h);

    // 2026-11-23 夜色重设计：深紫靛渐变 + 橙色整卡边框，与建筑卡同族
    this._cardBg({ x: L.panelX, y: L.panelY, w: L.panelW, h: L.panelH }, {
      r: 18,
      tintGradient: ['rgba(58,50,86,0.985)', 'rgba(22,20,44,0.99)'],
      tint: 'rgba(22,20,44,0.99)',
      border: 'rgba(249,138,66,0.92)',
      flat: true,
    });
    // 主城复用 barracks 城堡图标（暂无专用 building_up 贴图）
    const _buKey = ({ headquarters: 'barracks', barracks: 'barracks', arrow_tower: 'tower', gold_mine: 'mine' })[bld.type];

    ctx.textBaseline = 'middle';

    // 关闭按钮：图片优先，几何不变（与 Game 命中同源）
    this._drawCloseButton({ x: L.panelX + L.panelW - 36, y: L.panelY + 10, w: 26, h: 26 },
      { style: 'detail', fontSize: 15 });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 大图标主视觉：橙色径向光晕 + 正式 building_up 贴图
    const heroCX = L.panelX + L.panelW / 2, heroCY = L.panelY + 84, heroSpan = 106;
    if (typeof ctx.createRadialGradient === 'function') {
      const halo = ctx.createRadialGradient(heroCX, heroCY, 8, heroCX, heroCY, heroSpan * 0.78);
      halo.addColorStop(0, hexToRgba(UI_THEME.gold, 0.38));
      halo.addColorStop(0.6, hexToRgba(UI_THEME.gold, 0.13));
      halo.addColorStop(1, hexToRgba(UI_THEME.gold, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(heroCX - heroSpan, heroCY - heroSpan, heroSpan * 2, heroSpan * 2);
    } else {
      ctx.fillStyle = hexToRgba(UI_THEME.gold, 0.12);
      ctx.beginPath();
      ctx.arc(heroCX, heroCY, heroSpan * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    let heroDrawn = this._artIcon(ART_PREFIXES.buildingUp, _buKey, heroCX, heroCY, 76, 1);
    if (!heroDrawn) {
      ctx.fillStyle = UI_THEME.gold;
      ctx.font = 'bold 62px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(bld.icon || '▣', heroCX, heroCY);
    }

    // 信息条：不透明深底 + 橙色描边
    const bandY = L.panelY + 130;
    this._roundRectPath(L.panelX + 12, bandY, L.panelW - 24, 44, 10);
    ctx.fillStyle = '#0a1428';
    ctx.fill();
    ctx.strokeStyle = 'rgba(249,138,66,0.58)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const maxLv = bld.maxLevel || (bld.upgradeCost && bld.upgradeCost.maxLevel) || bld.level || 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = UI_THEME.cloud;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(bld.name || bld.type, L.panelX + L.panelW / 2, bandY + 15);
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`Lv.${bld.level}/${maxLv}`, L.panelX + L.panelW / 2, bandY + 32);

    const leftX = L.panelX + 18;
    let y = L.panelY + 190;

    // ---- 当前效果 ----
    ctx.textAlign = 'left';
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`当前效果 (Lv.${bld.level})`, leftX, y);
    y += 17;
    ctx.fillStyle = 'rgba(234,248,255,0.86)';
    ctx.font = '11px sans-serif';
    for (const line of RenderSystem.buildingEffectLines(bld.type, bld.stats)) {
      ctx.fillText(line, leftX + 8, y);
      y += 15;
    }

    // ---- 下一级 / 满级 ----
    const cost = bld.upgradeCost;
    const maxed = !cost || cost.maxed || !bld.nextStats;
    y += 6;
    if (maxed) {
      ctx.fillStyle = '#6ee7a8';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('已满级，无法继续强化', leftX, y);
    } else {
      ctx.fillStyle = UI_THEME.gold;
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(`升级至 Lv.${bld.level + 1}`, leftX, y);
      y += 17;
      ctx.fillStyle = 'rgba(234,248,255,0.86)';
      ctx.font = '11px sans-serif';
      for (const line of RenderSystem.buildingDiffLines(bld.type, bld.stats, bld.nextStats)) {
        ctx.fillText(line, leftX + 8, y);
        y += 15;
      }
      // 升级花费（与 DeploymentSystem.upgradeBuilding 同源）
      const cur = bld.currency || { stardust: 0, gold: 0 };
      const okStar = cur.stardust >= cost.starDust;
      const okGold = cur.gold >= cost.gold;
      y += 5;
      // 2026-12-04：建筑升级花费同样接入正式资源图标，缺图时回退原符号文案。
      const drawCostLine = (name, sym, label, need, have, ok) => {
        const iconSize = 11;
        const text = `${label} ${need}（拥有 ${have}）${ok ? '✓' : '✕'}`;
        if (this._artIcon(ART_PREFIXES.currency, name, leftX + 8 + iconSize / 2, y, iconSize, 0.95)) {
          ctx.fillText(text, leftX + 8 + iconSize + 3, y);
        } else {
          ctx.fillText(`${sym} ${text}`, leftX + 8, y);
        }
      };
      ctx.fillStyle = okStar ? '#6ee7a8' : '#f87171';
      drawCostLine('stardust', '✦', '星尘', cost.starDust, cur.stardust, okStar);
      y += 15;
      ctx.fillStyle = okGold ? '#6ee7a8' : '#f87171';
      drawCostLine('gold', '◆', '金币', cost.gold, cur.gold, okGold);
    }

    // ---- 升级按钮（命中区由 buildingDetailPanelLayout 统一给出，几何不变）----
    const canUpgrade = !maxed && !!bld.canAfford;
    if (canUpgrade) {
      this._primaryButton({ x: L.btnX, y: L.btnY, w: L.btnW, h: L.btnH, r: 10 }, maxed ? '已满级' : '升 级');
    } else {
      this._cardBg({ x: L.btnX, y: L.btnY, w: L.btnW, h: L.btnH, r: 10 }, {
        r: 10, tint: 'rgba(8,18,38,0.92)', border: 'rgba(234,248,255,0.30)', flat: true,
      });
      ctx.fillStyle = 'rgba(234,248,255,0.72)';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(maxed ? '已满级' : '资源不足', L.btnX + L.btnW / 2, L.btnY + L.btnH / 2);
      ctx.textBaseline = 'alphabetic';
    }
  }

  /**
   * 绘制兵种详情/升级面板
   */
  _drawUnitDetailPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const unit = gameState.unitDetailData;
    const profile = gameState.profile;
    const isOwned = unit.owned !== false;

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    // 面板（加高适配 6 行技能列表；布局与 Game._handleUnitDetailTap 共享 unitDetailPanelLayout）
    const { panelW, panelH, panelX, panelY } = RenderSystem.unitDetailPanelLayout(w, h);

    const qColors = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
    // 品质用名称描述（与抽卡界面一致），颜色仅用于视觉强调不再作为文字描述
    const qNames = ['普通', '精良', '稀有', '史诗', '传说', '神话'];
    const qColor = qColors[(unit.quality || 1) - 1] || '#9ca3af';
    const qName = qNames[(unit.quality || 1) - 1] || '?';

    // 2026-11-23 大立绘布局：面板改深靛蓝夜色渐变 + 品质色整卡边框，与布阵界面同族
    this._cardBg({ x: panelX, y: panelY, w: panelW, h: panelH }, {
      r: 18,
      tintGradient: ['rgba(32,52,84,0.985)', 'rgba(14,26,48,0.99)'],
      tint: 'rgba(16,30,54,0.99)',
      border: qColor,
      flat: true,
    });

    // 2026-11-23：去掉「兵种详情」标题栏，顶部空间全部让给半身像主视觉

    // 关闭按钮：图片优先（原夜色软底仅作图片加载失败兜底），几何不变
    this._drawCloseButton({ x: panelX + panelW - 35, y: panelY + 4, w: 28, h: 28 },
      { style: 'card', fontSize: 17, glyph: '×' });

    // === 半身像主视觉区（2026-11-23 放大版）===
    // 去掉标题后整块顶部让给立绘：用源矩形裁剪只取原图上方 65%（头+胸+腰），
    // 放大到接近卡片满宽的展示区，人物成为唯一第一焦点。
    const artCX = panelX + panelW / 2;
    const artTop = panelY + 12;
    const artH = 230;
    const artX = panelX + 10;
    const artW = panelW - 20;
    const artCY = artTop + artH / 2;

    // 品质色径向光晕（老基础库 createRadialGradient 可能缺失）
    if (typeof ctx.createRadialGradient === 'function') {
      const halo = ctx.createRadialGradient(artCX, artCY, 12, artCX, artCY, artH * 0.82);
      halo.addColorStop(0, hexToRgba(qColor, 0.38));
      halo.addColorStop(0.6, hexToRgba(qColor, 0.14));
      halo.addColorStop(1, hexToRgba(qColor, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(artX, artTop, artW, artH + 10);
    } else {
      ctx.fillStyle = hexToRgba(qColor, 0.1);
      ctx.beginPath();
      ctx.arc(artCX, artCY, artH * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    // 半身立绘本体：crop.bottom=0.35 → 只画源图上方 65%，contain 保证头部不被裁掉
    let detailArtDrawn = false;
    if (unit.artIndex >= 1 && unit.artIndex <= 40) {
      detailArtDrawn = this._artUnit(unit.artIndex, artX, artTop, artW, artH, false,
        { alpha: isOwned ? 1 : 0.72, fit: 'contain', crop: { bottom: 0.35 } });
    }
    if (!detailArtDrawn) {
      ctx.font = 'bold 76px sans-serif';
      ctx.fillStyle = qColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unit.icon || '?', artCX, artCY);
    }

    // 未拥有：状态胶囊移到左上角（右上角让给关闭按钮）
    if (!isOwned) {
      const tagW = 56, tagH = 18;
      const tagX = artX + 6, tagY = artTop + 8;
      ctx.save();
      this._roundRectPath(tagX, tagY, tagW, tagH, tagH / 2);
      ctx.fillStyle = 'rgba(6,14,28,0.82)';
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(234,248,255,0.92)';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('未拥有', tagX + tagW / 2, tagY + tagH / 2 + 0.5);
    }

    // 名称信息条：叠在半身像下缘的深色圆角带
    const nameY = artTop + artH - 30;
    this._roundRectPath(panelX + 12, nameY, panelW - 24, 42, 10);
    // 不透明底：半透明会让立绘下半身从信息条透出，破坏「只显示半身像」的观感
    ctx.fillStyle = '#0a1428';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(qColor, 0.65);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = UI_THEME.cloud;
    ctx.font = 'bold 17px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(unit.name || '?', artCX, nameY + 14);

    // 第二行：品质胶囊 + 等级 + 战斗风格
    const styleNames = { melee: '近战', ranged: '远程', defense: '防御', magic: '法术' };
    const styles = (unit.combatStyles || []).map(s => styleNames[s] || s).join('/');
    const lvText = isOwned ? `Lv.${unit.level}` : 'Lv.1 预览';
    ctx.font = 'bold 10px sans-serif';
    const meta = `[${qName}]  ${lvText}${styles ? '  ·  ' + styles : ''}`;
    ctx.fillStyle = qColor;
    ctx.fillText(meta, artCX, nameY + 31);
    ctx.textBaseline = 'alphabetic';

    // === 属性区（夜色卡 + 浅色文字，下移让位半身像）===
    const statsY = panelY + 266;
    this._cardBg({ x: panelX + 10, y: statsY, w: panelW - 20, h: 66, r: 10 }, {
      r: 10, tint: 'rgba(8,20,42,0.56)', border: 'rgba(234,248,255,0.16)', flat: true,
    });

    ctx.textAlign = 'left';
    ctx.font = '11px sans-serif';
    const colX1 = panelX + 22;
    const colX2 = panelX + panelW / 2 + 8;
    const rowH = 17;

    ctx.fillStyle = 'rgba(234,248,255,0.58)';
    ctx.fillText('攻击', colX1, statsY + 15);
    ctx.fillText('生命', colX2, statsY + 15);
    ctx.fillText('速度', colX1, statsY + 15 + rowH);
    ctx.fillText('射程', colX2, statsY + 15 + rowH);
    ctx.fillText('生产', colX1, statsY + 15 + rowH * 2);
    // 2026-12-04：建筑生命（兵营耐久）随兵种等级成长，与实战兵营同源
    ctx.fillText('建筑生命', colX2, statsY + 15 + rowH * 2);

    ctx.fillStyle = UI_THEME.cloud;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(unit.attackCoeff.toFixed(2), colX1 + 62, statsY + 15);
    ctx.fillText(unit.hpCoeff.toFixed(2), colX2 + 62, statsY + 15);
    ctx.fillText(unit.speedCoeff.toFixed(2), colX1 + 62, statsY + 15 + rowH);
    ctx.fillText(`${unit.attackRange}格`, colX2 + 62, statsY + 15 + rowH);
    ctx.fillText(`${Number(unit.productionTime || 3).toFixed(1)}s`, colX1 + 62, statsY + 15 + rowH * 2);
    ctx.fillText(`${Math.round(unit.barracksDurability || 20)}`, colX2 + 62, statsY + 15 + rowH * 2);

    // === 特殊技能 ===
    let nextY = statsY + 80;
    if (unit.special && unit.special.desc) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(234,248,255,0.58)';
      ctx.font = '10px sans-serif';
      ctx.fillText('特殊:', panelX + 15, nextY);
      ctx.fillStyle = UI_THEME.skyLight;
      ctx.fillText(unit.special.desc, panelX + 50, nextY);
      nextY += 20;
    }

    // === 技能列表（3蓝默认 + 2紫Lv.6/12 + 1橙Lv.18；兵种品质≥5默认解锁橙色主动） ===
    const skills = unit.skills || [];
    if (skills.length > 0) {
      // 解锁判定（与 SkillSystem.getUnitSkillList 规则一致）
      const isSkillUnlocked = (sk) =>
        (sk.unlockLevel || 1) <= 1
        || (sk.kind === 'active' && (unit.quality || 1) >= 5)
        || (unit.level || 1) >= (sk.unlockLevel || 1);
      const unlockedCount = skills.filter(isSkillUnlocked).length;

      // 区块标题行
      ctx.textAlign = 'left';
      ctx.fillStyle = UI_THEME.skyLight;
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(`技能 (${unlockedCount}/${skills.length})`, panelX + 15, nextY);
      ctx.textAlign = 'right';
      ctx.font = '9px sans-serif';
      ctx.fillStyle = 'rgba(234,248,255,0.5)';
      ctx.fillText('紫6/12级 · 橙18级解锁', panelX + panelW - 15, nextY);
      nextY += 5;

      // 技能类型 → 短标签
      const pct = (v) => '+' + Math.round(v * 100) + '%';
      const skLabel = (sk) => {
        switch (sk.type) {
          case 'attack_bonus': return '攻击' + pct(sk.value);
          case 'damage_bonus': return '伤害' + pct(sk.value);
          case 'crit_bonus': return '暴击' + pct(sk.value);
          case 'crit_damage': return '暴伤' + pct(sk.value);
          case 'damage_reduction': return '减伤' + pct(sk.value);
          case 'damage_reflect': return '反伤' + pct(sk.value);
          case 'armor_pierce': return '穿甲' + pct(sk.value);
          case 'spell_damage': return '法伤' + pct(sk.value);
          case 'execute_bonus': return '残血攻' + pct(sk.value);
          case 'kill_bonus': return '击杀攻' + pct(sk.value);
          case 'post_battle_heal': return '回血' + pct(sk.value);
          case 'splash': return '溅射' + pct(sk.value);
          case 'speed_bonus': return '速度' + pct(sk.value);
          case 'first_strike': return '先手攻击';
          case 'revive': return pct(sk.value) + '复活' + (sk.count || 1) + '人';
          case 'single': return `单体爆发·${sk.cooldown}s`;
          case 'aoe': return `范围杀伤·${sk.cooldown}s`;
          case 'pierce': return `直线穿透·${sk.cooldown}s`;
          case 'ray': return `毁灭射线·${sk.cooldown}s`;
          case 'taunt': return `嘲讽控场·${sk.cooldown}s`;
          case 'dash': return `极速冲刺·${sk.cooldown}s`;
          case 'summon': return `召唤援军·${sk.cooldown}s`;
          default: return '';
        }
      };
      // 技能品质色（蓝/紫/橙）
      const skQColors = { 3: '#3b82f6', 4: '#a855f7', 5: '#f97316' };

      for (const sk of skills) {
        nextY += 14;
        const unlocked = isSkillUnlocked(sk);

        // 品质色点（功能色保留）
        ctx.beginPath();
        ctx.arc(panelX + 19, nextY - 3, 3, 0, Math.PI * 2);
        ctx.fillStyle = unlocked ? (skQColors[sk.quality] || 'rgba(234,248,255,0.5)') : 'rgba(234,248,255,0.2)';
        ctx.fill();

        // 技能名（锁定置灰）
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = unlocked ? UI_THEME.cloud : 'rgba(234,248,255,0.42)';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(sk.name, panelX + 27, nextY - 3);

        // 被动/主动 + 数值标签
        ctx.fillStyle = unlocked ? 'rgba(234,248,255,0.62)' : 'rgba(234,248,255,0.28)';
        ctx.font = '9px sans-serif';
        ctx.fillText(`${sk.kind === 'active' ? '主动' : '被动'}·${skLabel(sk)}`, panelX + 92, nextY - 3);

        // 右侧解锁状态
        ctx.textAlign = 'right';
        if (!unlocked) {
          ctx.fillStyle = '#F87171';
          ctx.font = '9px sans-serif';
          ctx.fillText('锁 Lv.' + sk.unlockLevel, panelX + panelW - 15, nextY - 3);
        } else if (sk.kind === 'active') {
          ctx.fillStyle = UI_THEME.orange;
          ctx.font = 'bold 9px sans-serif';
          ctx.fillText('主动', panelX + panelW - 15, nextY - 3);
        } else {
          ctx.fillStyle = '#4ADE80';
          ctx.font = '9px sans-serif';
          ctx.fillText('✓', panelX + panelW - 15, nextY - 3);
        }
      }
      nextY += 14;
    }

    // === 招募进度（未拥有改为解锁费用预览）===
    nextY += 8; // 2026-11-23：技能列表与招募/解锁区之间留呼吸位，避免文字黏连
    const recruitNeeded = (unit.recruitRequired || 0) * unit.level;
    const recruitCurrent = unit.recruitCount || 0;
    const recruitReady = recruitNeeded > 0 && recruitCurrent >= recruitNeeded;
    const isMaxLevel = unit.level >= MAX_UNIT_LEVEL;
    let canUpgrade = false; // 未拥有分支不计算，保持 false（该分支提前 return）

    if (!isOwned) {
      const uc = unit.unlockCost || {};
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(234,248,255,0.58)';
      ctx.font = '10px sans-serif';
      ctx.fillText('解锁消耗:', panelX + 15, nextY);
      ctx.textAlign = 'right';
      this._drawCurrencyRun(
        [['stardust', uc.stardust || 0], ['gold', uc.gold || 0]].filter(e => e[1] > 0),
        panelX + panelW - 15, nextY,
        { align: 'right', iconSize: 11, fontSize: 10, tokenGap: 8, iconGap: 2,
          alpha: unit.affordable ? 0.95 : 0.6, plus: false }
      );
      ctx.textAlign = 'left';
      ctx.fillStyle = unit.affordable ? '#4ADE80' : '#F87171';
      ctx.font = '9px sans-serif';
      ctx.fillText(unit.affordable ? '资源充足，去招募吧' : '资源不足，可先攒材料', panelX + 15, nextY + 16);
      nextY += 32;
      // 未拥有不展示升级消耗，直接把 nextY 推到按钮区之前
    } else {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(234,248,255,0.58)';
    ctx.font = '10px sans-serif';
    ctx.fillText('招募进度:', panelX + 15, nextY);

    ctx.fillStyle = isMaxLevel ? UI_THEME.orange : (recruitReady ? '#4ADE80' : 'rgba(234,248,255,0.7)');
    ctx.textAlign = 'right';
    ctx.font = 'bold 10px sans-serif';
    if (isMaxLevel) {
      ctx.fillText('已满级', panelX + panelW - 15, nextY);
    } else {
      ctx.fillText(`${recruitCurrent}/${recruitNeeded}`, panelX + panelW - 15, nextY);
    }
    nextY += 8;

    // 进度条（云白槽底 + 明黄/功能色填充，几何不变）
    if (!isMaxLevel && recruitNeeded > 0) {
      const barX = panelX + 15;
      const barW = panelW - 30;
      const barH = 6;
      this._progressBar({ x: barX, y: nextY, w: barW, h: barH },
        Math.min(1, recruitCurrent / recruitNeeded),
        { color: recruitReady ? UI_THEME.green : UI_THEME.skyDeep });
    }
    nextY += 20;

    // === 升级消耗 ===
    if (!isMaxLevel) {
      const cost = unit.upgradeCost || { starDust: 0, gold: 0 };
      const scaledStarDust = Math.floor((cost.starDust || 0) * Math.pow(UPGRADE_COST_GROWTH, unit.level - 1));
      const scaledGold = Math.floor((cost.gold || 0) * Math.pow(UPGRADE_COST_GROWTH, unit.level - 1));
      const hasStarDust = (profile?.stardust || 0) >= scaledStarDust;
      const hasGold = (profile?.gold || 0) >= scaledGold;
      canUpgrade = recruitReady && hasStarDust && hasGold;

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(234,248,255,0.58)';
      ctx.font = '10px sans-serif';
      ctx.fillText('升级消耗:', panelX + 15, nextY);

      // 2026-12-04：升级消耗接入正式资源图标（与解锁消耗同源），不再用 ✦/◆ 文本符号。
      // 仍按原锚点右对齐，图片未就绪时 _drawCurrencyRun 自动回退符号，几何与命中不变。
      ctx.textAlign = 'right';
      this._drawCurrencyRun([['stardust', scaledStarDust]], panelX + panelW / 2, nextY, {
        align: 'right', iconSize: 10, fontSize: 10, tokenGap: 8, iconGap: 2,
        color: hasStarDust ? '#4ADE80' : '#F87171', plus: false, alpha: 0.95,
      });
      this._drawCurrencyRun([['gold', scaledGold]], panelX + panelW - 15, nextY, {
        align: 'right', iconSize: 10, fontSize: 10, tokenGap: 8, iconGap: 2,
        color: hasGold ? '#4ADE80' : '#F87171', plus: false, alpha: 0.95,
      });
      nextY += 15;
    }
    } // end isOwned 招募进度/升级消耗

    // === 底部按钮区（几何来自 unitDetailActionLayout，与 Game 命中同源）===
    const acts = RenderSystem.unitDetailActionLayout(w, h);
    const btnCenterY = () => acts.btnY + acts.btnH / 2;
    const deployedUnits = profile?.deployment?.units || [];
    const isDeployed = deployedUnits.includes(unit.id);

    if (!isOwned) {
      // 未拥有：整行主 CTA「前往获取」，点击跳招募页
      this._primaryButton(acts.goto, '前往获取');
      ctx.textBaseline = 'alphabetic';
      return;
    }

    // 上阵按钮（几何不变：已上阵=深绿夜面，可上阵=明黄主 CTA，槽满=夜色弱面）
    const slotsFull = !isDeployed && deployedUnits.filter(Boolean).length >= 6;
    const canDeploy = !isDeployed && !slotsFull;
    const deployRect = acts.deploy;
    if (canDeploy) {
      this._primaryButton(deployRect, '上 阵');
    } else {
      this._cardBg(deployRect, {
        r: 10,
        tintGradient: isDeployed ? ['rgba(22,78,58,0.92)', 'rgba(12,44,38,0.95)'] : NIGHT.cardSoft,
        tint: isDeployed ? 'rgba(12,44,38,0.95)' : NIGHT.solid,
        border: isDeployed ? 'rgba(74,222,128,0.55)' : NIGHT.borderDim,
        flat: true,
      });
      ctx.fillStyle = isDeployed ? '#6EE7B7' : NIGHT.hint;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isDeployed ? '✓ 已上阵' : '槽位已满', deployRect.x + deployRect.w / 2, btnCenterY(acts));
    }

    // 升级按钮 / 已满级（几何不变）
    const upgradeRect = acts.upgrade;
    if (!isMaxLevel) {
      if (canUpgrade) {
        this._primaryButton(upgradeRect, '升 级');
      } else {
        this._cardBg(upgradeRect, { r: 10, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.borderDim, flat: true });
        ctx.fillStyle = NIGHT.hint;
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('条件不足', upgradeRect.x + upgradeRect.w / 2, btnCenterY(acts));
      }
    } else {
      this._cardBg(upgradeRect, { r: 10, tintGradient: ['rgba(92,64,24,0.95)', 'rgba(48,32,16,0.96)'], tint: 'rgba(48,32,16,0.96)', border: 'rgba(251,191,36,0.6)', flat: true });
      ctx.fillStyle = '#FCD34D';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★ 已满级 ★', upgradeRect.x + upgradeRect.w / 2, btnCenterY(acts));
    }
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 战斗结算界面按钮几何（P36：渲染与 Game.handlePlayingClick 命中共用的单一真相源）
   *
   * 2026-11 交互改造：结算界面不再支持「点击屏幕空白关闭」，改为必须通过
   * 「返回大厅」按钮关闭；胜利时另有「炫耀战绩」分享按钮置于主按钮上方。
   * 胜负两态共用同一份 back 几何：玩家肌肉记忆位置稳定，命中判定也无需区分胜负。
   *
   * 坐标系为 inner（renderScreen 的 ctx.translate/scale 包裹内），输入侧 Game 已按
   * (screenY - safeAreaTop) / safeAreaScaleY 反推到同一坐标系，两边天然对齐。
   *
   * @param {number} w inner 屏宽
   * @param {number} h inner 屏高
   */
  static gameOverLayout(w, h) {
    const cx = w / 2;
    const cy = h / 2;
    const backW = 200, backH = 48, backY = cy + 104;
    const shareW = 150, shareH = 34, shareY = cy + 60;
    return {
      back: { x: cx - backW / 2, y: backY, w: backW, h: backH },
      share: { x: cx - shareW / 2, y: shareY, w: shareW, h: shareH },
    };
  }

  /**
   * 绘制游戏结束画面
   */
  drawGameOver(gameState) {
    const { ctx } = this;
    const isWin = gameState.gameStatus === 'won';
    const cx = this.screenWidth / 2;
    const cy = this.screenHeight / 2;

    // 不透明底：结算态已跳过 HUD，但棋盘 / 战斗粒子仍在底层渲染。
    // 半透明遮罩会让残留特效以暗斑形式透出（实拍中卡片上方有红色雾斑），
    // 先铺满不透明夜色底，再叠 alpha 0.7 的结算背景，保证干净的舞台底。
    this._modalDimActive = true;
    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, this.screenWidth, this.screenHeight);
    this._art(RESULT_BG[isWin ? 'won' : 'lost'], 0, 0, this.screenWidth, this.screenHeight, { fit: 'cover', alpha: 0.7 });
    // 结算装饰层与对应资源已于 2026-11-30 清理：result_star/promote/summary 是奶黄九宫格，
    // 以 0.12~0.14 alpha 压在夜色结算页上会变成悬浮灰框；rank_shine/defeat_* 同理只是脏斑。
    // 结果卡本身由下方 _cardBg 完整表达，奖牌保留。artResultDecor 键保留兼容但不再控制装饰。
    if (isWin) {
      this._artFx('medalGold', cx - 22, cy - 148, 44, 44, 0.65); // 奖牌为本轮正式图，保留
    }

    // ===== 夜色结果卡：散落文字收进卡片，浅色三级文字（夜景舞台底 + 夜色卡语言） =====
    const L = RenderSystem.gameOverLayout(this.screenWidth, this.screenHeight);
    const cardW = Math.min(this.screenWidth - 40, 360);
    const cardX = cx - cardW / 2;
    const cardTop = cy - 100;
    this._cardBg({ x: cardX, y: cardTop, w: cardW, h: 152, r: 16 }, {
      tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border,
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 标题：胜负语义色用亮色版本（压在夜色卡上）
    ctx.fillStyle = isWin ? ON_DARK.green : '#F87171';
    ctx.font = FontSystem.font(34, 'bold', 'title');
    ctx.fillText(isWin ? '胜 利!' : '失 败', cx, cy - 76);

    // 对手信息
    ctx.fillStyle = NIGHT.body;
    ctx.font = '12px sans-serif';
    ctx.fillText('对手: ' + (gameState.enemyName || 'AI'), cx, cy - 48);

    // 奖励信息（贴图 + 数字）
    const rewards = gameState.lastRewards || {};
    const rewardEntries = [];
    if (rewards.gold) rewardEntries.push(['gold', rewards.gold]);
    if (rewards.stardust) rewardEntries.push(['stardust', rewards.stardust]);
    if (rewardEntries.length) {
      this._drawCurrencyRun(rewardEntries, cx, cy - 26, {
        align: 'center', fontSize: 15, iconSize: 15, plus: false,
        color: UI_THEME.gold, prefix: '奖励: ',
      });
    }

    // 天梯奖杯变化（胜利 ▲ 绿 / 失败 ▼ 红，附当前段位）
    if (rewards.trophyDelta !== undefined && rewards.tier) {
      const up = rewards.trophyDelta >= 0;
      ctx.fillStyle = up ? ON_DARK.green : '#F87171';
      ctx.font = 'bold 14px sans-serif';
      // 箭头已含方向，数值取绝对值，避免出现「▼-22」双负号
      const arrow = up ? '▲+' : '▼';
      ctx.fillText(`奖杯 ${arrow}${Math.abs(rewards.trophyDelta)}  →  ${rewards.trophies}杯`, cx, cy - 10);
      // 段位变动标记
      if (rewards.tierUp) {
        ctx.fillStyle = UI_THEME.gold;
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`⬆ 晋升【${rewards.tier.icon}${rewards.tier.label}】！`, cx, cy + 8);
      } else {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '11px sans-serif';
        ctx.fillText(`${rewards.tier.icon}${rewards.tier.label}段位`, cx, cy + 8);
      }
    }

    // 招募进度
    const recruitSummary = gameState.recruitSummary || [];
    if (recruitSummary.length > 0) {
      const recruitText = recruitSummary.slice(0, 4).map(r => `${r.icon}×${r.count}`).join('  ');
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      ctx.fillText('本局招募: ' + recruitText + (recruitSummary.length > 4 ? ' ...' : ''), cx, cy + 24);

      // 胜利时显示招募进度减半提示
      if (isWin) {
        ctx.fillStyle = '#C4B5FD';
        ctx.font = '10px sans-serif';
        ctx.fillText('（胜利招募进度×0.5，通过抽卡获取更多兵种）', cx, cy + 40);
      }
    }

    if (!isWin) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('你的大本营被摧毁了', cx, cy + 24);
    }

    // 战绩分享按钮（Phase 5，仅胜利时显示；置于主按钮上方）
    if (isWin) {
      const s = L.share;
      this._drawPressed(s, gameState.press, () => {
        this._cardBg({ x: s.x, y: s.y, w: s.w, h: s.h, r: 12 }, {
          tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
          border: 'rgba(34,211,238,0.62)', flat: true,
        });
        ctx.fillStyle = '#67E8F9';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const shareCx = s.x + s.w / 2;
        if (!this._artIcon(ART_PREFIXES.lobby, 'share', shareCx - 48, s.y + s.h / 2, 14, 1)) {
          ctx.fillText('↗', shareCx - 48, s.y + s.h / 2 + 1);
        }
        ctx.fillText('炫耀战绩', shareCx + 8, s.y + s.h / 2);
      });
    }

    // 「返回大厅」主按钮（胜负共用，几何由 gameOverLayout 统一给出）
    // 2026-11 交互改造：结算界面只能通过此按钮关闭，点击空白不再退出。
    {
      const b = L.back;
      this._drawPressed(b, gameState.press, () => {
        this._cardBg({ x: b.x, y: b.y, w: b.w, h: b.h, r: 14 }, {
          tint: UI_THEME.gold, border: UI_THEME.goldDeep, edge: UI_THEME.orangeDeep, flat: true,
        });
        ctx.fillStyle = UI_THEME.ink;
        ctx.font = 'bold 17px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('返回大厅', b.x + b.w / 2, b.y + b.h / 2);
      });
    }
  }

  /**
   * 绘制主城大厅
   */
  /**
   * 新手引导分步教学叠加层（P38 重做：遮罩挖洞 + 贴合高亮 + 文案卡避让）
   * tutorial = { step, text, target } | null
   *  - target 为屏幕矩形 {x,y,w,h}（大厅按钮/返回按钮）或 hex {q,r}（战斗格子）
   * 几何统一由 RenderSystem.tutorialLayout() 计算：渲染与点击命中共用同一份（P36 铁律）
   */
  _drawTutorialOverlay(gameState, inputSystem) {
    const tut = gameState.tutorial;
    if (!tut) return;
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const L = RenderSystem.tutorialLayout(tut, inputSystem, w, h);
    if (!L) return;

    // 新手引导：高亮光环 hook + 步骤点 / 箭头 / 手势图标（文案卡资源已删除，界面直接绘制）
    const _haloR = L.circleR || L.ringR || 40;
    const _hcx = Number.isFinite(L.cx) ? L.cx : (Number.isFinite(L.holeX) ? L.holeX + L.holeW / 2 : w / 2);
    const _hcy = Number.isFinite(L.cy) ? L.cy : (Number.isFinite(L.holeY) ? L.holeY + L.holeH / 2 : h / 2);
    this._artFx('tutorialHalo', _hcx - _haloR - 12, _hcy - _haloR - 12,
      _haloR * 2 + 24, _haloR * 2 + 24, 0.22);
    this._art(pick_tutorialDots(), w / 2 - 45, h - 78, 90, 18, { alpha: 0.20 });
    const _ta = iconKey('tutorial', 'arrow');
    const _th = iconKey('tutorial', 'hand');
    if (_ta) this._art(_ta, _hcx - 14, _hcy - 60, 28, 28, { alpha: 0.30 });
    if (_th) this._art(_th, _hcx + 18, _hcy + 26, 28, 28, { alpha: 0.30 });

    // 1. 半透明遮罩（挖洞）：外框顺时针 + 高亮区逆时针 → nonzero 规则下高亮区不填充，
    //    即圆圈内部完全透明，玩家能看到底下的真实按钮。
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    if (L.kind === 'circle') {
      ctx.arc(L.cx, L.cy, L.circleR, 0, Math.PI * 2, true);
    } else {
      this._roundRectPathCCW(L.holeX, L.holeY, L.holeW, L.holeH, L.holeR);
    }
    ctx.fillStyle = 'rgba(2,6,23,0.72)';
    ctx.fill();
    ctx.restore();

    // 2. 高亮圈（呼吸金色描边，紧贴高亮区外沿，不再是一个脱离目标的大圆）
    const pulse = Math.sin(Date.now() / 260) * 0.5 + 0.5;
    ctx.save();
    ctx.strokeStyle = `rgba(251,191,36,${0.72 + pulse * 0.28})`;
    ctx.lineWidth = 2 + pulse * 1.2;
    ctx.shadowColor = 'rgba(251,191,36,0.8)';
    ctx.shadowBlur = 8 + pulse * 6;
    if (L.kind === 'circle') {
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, L.ringR, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      this._roundRectPath(L.ringX, L.ringY, L.ringW, L.ringH, L.ringR);
      ctx.stroke();
    }
    ctx.restore();

    // 3. 指示箭头（固定落在「高亮区 ↔ 文案卡」之间，朝高亮区指）
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.arrowChar, L.arrowX, L.arrowY);

    // 4. 文案卡：接入布阵夜色内容卡语言（2026-11-24 全局统一）
    //    几何仍取自 tutorialLayout（与点击命中同源），这里只换容器与文字色阶。
    const cardX = L.cardX;
    const cardY = L.cardY;
    const cardW = L.cardW;
    const cardH = L.cardH;
    this._cardBg({ x: cardX, y: cardY, w: cardW, h: cardH, r: 12 }, {
      tintGradient: NIGHT.card, tint: NIGHT.solid,
      border: 'rgba(255,210,63,0.72)',
      edge: UI_THEME.gold,
      edgeSide: 'top',
      flat: true,
    });

    // 步骤标题
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`\u65b0\u624b\u5f15\u5bfc ${tut.step + 1}/4`, w / 2, cardY + 20);

    // 正文（按字符宽度自动换行，最多3行）
    ctx.fillStyle = NIGHT.body;
    ctx.font = '12px sans-serif';
    const maxW = cardW - 32;
    const lines = [];
    let line = '';
    for (const ch of (tut.text || '')) {
      const t = line + ch;
      if (ctx.measureText(t).width > maxW && line) {
        lines.push(line);
        line = ch;
      } else {
        line = t;
      }
    }
    if (line) lines.push(line);
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      ctx.fillText(lines[i], w / 2, cardY + 42 + i * 16);
    }

    // 底部提示
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '10px sans-serif';
    ctx.fillText('\u70b9\u51fb\u9ad8\u4eae\u7684\u533a\u57df\u7ee7\u7eed\u5f15\u5bfc', w / 2, cardY + cardH - 12);
  }

  /**
   * 新手引导几何布局（P38：渲染 /drawTutorialOverlay 与 点击命中 /Game._interceptTutorialClick 共用）
   * @param {{step:number,text:string,target:object}} tut
   * @param {object} inputSystem 战斗中取 scale/camera 用（inner 坐标系）
   * @returns {object|null} 布局对象（null = 无可高亮目标）
   *
   * 关键约定：
   *  - holeX/Y/W/H：高亮（挖洞）矩形；kind='circle' 时改看 cx/cy/circleR
   *  - cardX/Y/W/H：文案卡，自适应放在高亮区下方或上方，**保证与高亮区不相交**
   *  - arrowX/Y/Char：箭头固定落在高亮区与文案卡之间
   *  - 一切坐标均为 inner 坐标系（safeArea 变换之内），与 Game 点击反推后的 y 同坐标系
   */
  static tutorialLayout(tut, inputSystem, screenW, screenH) {
    if (!tut || !tut.target) return null;
    const w = screenW;
    const h = screenH;
    const target = tut.target;

    const PAD = 8;          // 高亮区相对目标矩形外扩
    const RING = 5;         // 光环相对高亮区外扩
    const CARD_H = 88;      // 文案卡高度
    const ARROW_GAP = 34;   // 高亮区与文案卡之间留给箭头的间距
    const TOP_LIMIT = 58;   // 统一资源栏覆盖 y 0~50，卡片不得上去
    const BOTTOM_MARGIN = 18;

    let kind, cx, cy, circleR = 0, holeX, holeY, holeW, holeH, holeR;

    if (target.q !== undefined && target.q !== null) {
      // 战斗中：hex 坐标 → 世界像素 → 屏幕（inner）坐标
      kind = 'circle';
      const sc = (inputSystem && inputSystem.scale) || 1;
      const camX = (inputSystem && inputSystem.cameraX) || 0;
      const camY = (inputSystem && inputSystem.cameraY) || 0;
      const px = hexToPixel(target.q, target.r, HEX_SIZE);
      cx = px.x * sc + camX;
      cy = px.y * sc + camY;
      circleR = HEX_SIZE * sc + 4;
      holeX = cx - circleR;
      holeY = cy - circleR;
      holeW = holeH = circleR * 2;
      holeR = circleR;
    } else {
      kind = 'rect';
      holeW = Math.max(24, Math.min(target.w + PAD * 2, w));
      holeH = Math.max(24, Math.min(target.h + PAD * 2, h));
      holeX = Math.max(0, Math.min(target.x - PAD, w - holeW));
      holeY = Math.max(0, Math.min(target.y - PAD, h - holeH));
      holeR = Math.min(holeH / 2, 14);
      cx = holeX + holeW / 2;
      cy = holeY + holeH / 2;
    }

    // 高亮圈（外扩一圈，用于描边）
    const ringX = holeX - RING;
    const ringY = holeY - RING;
    const ringW = holeW + RING * 2;
    const ringH = holeH + RING * 2;
    const ringR = holeR + RING;

    // 文案卡：优先放高亮区下方，放不下则翻到上方；两侧都放不下时选空间大的一侧并贴边
    const cardW = Math.min(w - 40, 360);
    const cardX = (w - cardW) / 2;
    const spaceBelow = h - BOTTOM_MARGIN - (holeY + holeH);
    const spaceAbove = holeY - TOP_LIMIT;
    let placeBelow;
    if (spaceBelow >= CARD_H + ARROW_GAP) placeBelow = true;
    else if (spaceAbove >= CARD_H + ARROW_GAP) placeBelow = false;
    else placeBelow = spaceBelow >= spaceAbove;

    let cardY = placeBelow
      ? (holeY + holeH + ARROW_GAP)
      : (holeY - ARROW_GAP - CARD_H);
    cardY = Math.max(TOP_LIMIT, Math.min(cardY, h - BOTTOM_MARGIN - CARD_H));

    // 箭头：卡片在下 → 箭头在高亮区下方指上；卡片在上 → 箭头在高亮区上方指下
    const arrowX = Math.max(cardX + 18, Math.min(cx, cardX + cardW - 18));
    const arrowY = placeBelow ? (holeY + holeH + 16) : (holeY - 14);
    const arrowChar = placeBelow ? '\u2B06' : '\u2B07';

    return {
      kind, cx, cy, circleR,
      holeX, holeY, holeW, holeH, holeR,
      ringX, ringY, ringW, ringH, ringR,
      cardX, cardY, cardW, cardH: CARD_H,
      placeBelow,
      arrowX, arrowY, arrowChar,
    };
  }

  /**
   * 圆角矩形路径（ctx 无原生 roundRect 时兜底）
   */
  /**
   * 逆时针圆角矩形路径（P38：用于引导遮罩挖洞）
   * 与 _roundRectPath 同形但绕行方向相反，配合外框顺时针矩形 + nonzero 填充规则即可挖洞，
   * 无需依赖 fill('evenodd') 参数（小游戏 Canvas2D 兼容性更稳）。
   */
  _roundRectPathCCW(x, y, w, h, r) {
    const { ctx } = this;
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x, y, x, y + rr, rr);
    ctx.lineTo(x, y + h - rr);
    ctx.arcTo(x, y + h, x + rr, y + h, rr);
    ctx.lineTo(x + w - rr, y + h);
    ctx.arcTo(x + w, y + h, x + w, y + h - rr, rr);
    ctx.lineTo(x + w, y + rr);
    ctx.arcTo(x + w, y, x + w - rr, y, rr);
    ctx.closePath();
  }

  _roundRectPath(x, y, w, h, r) {
    const { ctx } = this;
    // 2026-11-23：半径统一在这里收敛，避免调用方漏 clamp 时 arcTo 画出反向弧
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  /**
   * 段位城堡接地阴影：土台正下方的椭圆软投影，在城堡之前绘制。
   * 用 translate + scale + arc 画椭圆径向渐变（不依赖 ctx.ellipse，跨基础库安全）。
   * 只画在土台下方，不会在贴图矩形边缘留下硬边。
   */
  _drawRankCastleShadow(cx, cy, r) {
    const { ctx } = this;
    if (typeof ctx.createRadialGradient !== 'function' || typeof ctx.arc !== 'function') return;
    ctx.save();
    ctx.translate(cx, cy + r * 0.72);
    ctx.scale(1, 0.30);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.98);
    g.addColorStop(0, 'rgba(7, 10, 22, 0.66)');
    g.addColorStop(0.46, 'rgba(7, 10, 22, 0.32)');
    g.addColorStop(1, 'rgba(7, 10, 22, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 段位城堡环境整合：在城堡之后绘制三层，全部用渐变叠加。
   * ① 冷调渗透 —— 极淡夜空蓝拉近色温，几乎不改明度
   * ② 土台压暗 —— 只作用于圆盘侧壁（cy+0.34r 以下），塔身明度完全不受影响
   * ③ 边缘雾吞没 —— 以土台底部为中心的环形雾，把锐利贴图边缘融进背景空气
   */
  _drawRankCastleFusion(cx, cy, r) {
    const { ctx } = this;
    if (typeof ctx.createLinearGradient !== 'function' || typeof ctx.createRadialGradient !== 'function') return;

    if (typeof ctx.arc === 'function' && typeof ctx.clip === 'function') {
      // ① 冷调渗透
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.99, 0, Math.PI * 2);
      ctx.clip();
      const gc = ctx.createLinearGradient(0, cy - r, 0, cy + r);
      gc.addColorStop(0, 'rgba(54, 68, 122, 0.03)');
      gc.addColorStop(0.6, 'rgba(46, 58, 108, 0.05)');
      gc.addColorStop(1, 'rgba(28, 34, 66, 0.09)');
      ctx.fillStyle = gc;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.restore();

      // ② 土台压暗（椭圆裁剪，只覆盖圆盘侧壁）
      ctx.save();
      ctx.translate(cx, cy + r * 0.12);
      ctx.scale(1, 0.946);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.93, 0, Math.PI * 2);
      ctx.clip();
      const gd = ctx.createLinearGradient(0, r * 0.38, 0, r * 0.98);
      gd.addColorStop(0, 'rgba(24, 28, 46, 0)');
      gd.addColorStop(0.55, 'rgba(24, 28, 46, 0.13)');
      gd.addColorStop(1, 'rgba(22, 26, 44, 0.28)');
      ctx.fillStyle = gd;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }

    // ③ 边缘雾吞没
    const gb = ctx.createRadialGradient(cx, cy + r * 0.62, r * 0.26, cx, cy + r * 0.62, r * 0.95);
    gb.addColorStop(0, 'rgba(31, 37, 60, 0)');
    gb.addColorStop(0.52, 'rgba(31, 37, 60, 0.08)');
    gb.addColorStop(0.80, 'rgba(31, 37, 60, 0.24)');
    gb.addColorStop(1, 'rgba(33, 39, 64, 0.38)');
    ctx.fillStyle = gb;
    ctx.fillRect(cx - r, cy, r * 2, r);
  }

  drawLobby(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const profile = gameState.profile;

    // 渐变背景（直接绘制，避免离屏缓存 canvas 在界面切换时被浏览器回收导致残留）
    // 晴空乐园：底色也从旧暗色系改为天蓝→云白，配合 artAlpha 贴图不会透出暗底
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, UI_THEME.sky);
    grad.addColorStop(0.55, UI_THEME.skyLight);
    grad.addColorStop(1, UI_THEME.cloud);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // 晴空乐园：大厅背景已是正式素材，以不透明绘制，避免 artAlpha=0.5 让城堡发白；
    // 全局 artAlpha 保持 0.5，只影响其他界面仍未替换的占位图水印。
    this._drawBackdrop(w, h, 1);
    // 背景按「大厅可见窗口」重排为层叠景深：夜空 0-20% → 远山 24-52% → 雾面平台 52-62%
    // → 云海+暖光 62-75% → 暗底 75-100%。其中 75% 以下全部被上阵卡/开战按钮/导航遮挡，
    // 故暗角只需收在两端：顶部压资源栏、底部压导航，58%-78% 的云海与暖光必须完全通透。
    const vignette = ctx.createLinearGradient(0, 0, 0, h);
    vignette.addColorStop(0, 'rgba(8, 12, 24, 0.34)');
    vignette.addColorStop(0.14, 'rgba(8, 12, 24, 0.15)');
    vignette.addColorStop(0.45, 'rgba(8, 12, 24, 0)');
    vignette.addColorStop(0.8, 'rgba(8, 12, 24, 0)');
    vignette.addColorStop(0.9, 'rgba(8, 12, 24, 0.16)');
    vignette.addColorStop(1, 'rgba(8, 12, 24, 0.34)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    // 顶部资源栏（金币/钻石/星尘）：P16 统一改由 _drawResourceBar 在左上角绘制，
    // 大厅不再居中式横排。ladderTier 仍在此读取，供下方徽章/进度条使用。
    const ladderTier = gameState.ladderTier;

    // 设置按钮（右上角小图标，打开设置窗口）——与模态后重绘共用同一绘制方法
    this._drawLobbySettingButton();

    // v2 布局：已移除「占地之王」大标题与副标题，页面重心交给玩家卡 / 赛季区 / 上阵区。

    // === 左上角玩家信息卡（账号 + 战力合并，点击打开账号面板）===
    // 宽度 = 屏宽 1/3，内容紧凑分四行：昵称 / 尾号 / 战力 / 参考战力
    const card = lobbyPlayerCardRect(w);
    this._cardBg(card, {
      tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border, flat: true,
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const cardPadX = 7;
    const cardInnerW = card.w - cardPadX * 2;
    // 窄卡文本截断：真实浏览器按 measureText 实际宽度裁；测试 stub 返回固定宽度则原样保留
    const fitCardText = (text, maxW) => {
      if (typeof ctx.measureText !== 'function' || ctx.measureText(text).width <= maxW) return text;
      let out = text;
      while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
      return out + '…';
    };
    // 行1：昵称（截断）+ ▾
    if (gameState.accountInfo) {
      const ai = gameState.accountInfo;
      ctx.font = 'bold 11px sans-serif';
      ctx.fillStyle = NIGHT.title;
      ctx.fillText(fitCardText(ai.nickname + ' ▾', cardInnerW), card.x + cardPadX, card.y + 14);
      // 行2：账号尾号（uid 后 6 位）
      if (ai.uid) {
        ctx.font = '9px sans-serif';
        ctx.fillStyle = NIGHT.hint;
        ctx.fillText(fitCardText('账号尾号 ' + ai.uid.slice(-6), cardInnerW), card.x + cardPadX, card.y + 33);
      }
    }
    // 行3：战力（醒目大字）+ 行4：参考战力状态（颜色随达成状态）
    if (gameState.powerInfo) {
      const pi = gameState.powerInfo;
      const powerTone = pi.ratio >= 1 ? ON_DARK.green : UI_THEME.orange;
      ctx.font = 'bold 15px sans-serif';
      ctx.fillStyle = powerTone;
      ctx.fillText(fitCardText(`⚔ 战力 ${pi.total}`, cardInnerW), card.x + cardPadX, card.y + 54);
      ctx.font = '8px sans-serif';
      ctx.fillStyle = pi.ratio >= 1 ? ON_DARK.green : NIGHT.hint;
      const status = pi.ratio >= 1
        ? `已达本段位参考战力 ${pi.reference}`
        : `本段位参考战力 ${pi.reference}（差 ${Math.max(0, Math.round(pi.reference - pi.total))}）`;
      ctx.fillText(fitCardText(status, cardInnerW), card.x + cardPadX, card.y + 72);
    }

    // === 上阵兵种预览：与布阵上阵槽同款夜色卡（深靛蓝渐变 + 品质色整卡边框 + 立绘铺满 + 深底信息条）===
    const deployY = lobbyDeployLabelY(h);
    const deployCardY = lobbyDeployCardY(h);
    const deployCardH = lobbyDeployCardH(h);
    const deployBox = { x: 8, y: deployY - 15, w: w - 16, h: deployCardY + deployCardH + 6 - (deployY - 15), r: 12 };
    this._cardBg(deployBox, {
      tintGradient: ['rgba(46,72,112,0.90)', 'rgba(16,30,54,0.94)'],
      tint: 'rgba(20,36,62,0.94)', border: 'rgba(126,170,220,0.42)', flat: true,
    });
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = '#EAF8FF';
    ctx.textAlign = 'center';
    ctx.fillText('上阵兵种', w / 2, deployY);

    if (profile && profile.deployment) {
      const deployables = ConfigLoader.getSafe('deployables');
      const units = profile.deployment.units || [];
      const slotGap = 5;
      // 2026-11-24：大厅上阵卡尺寸改为与布阵上阵槽完全一致（宽 42~52、高 100），
      // 走同一套 unitSlot 约束；deployCardY 由 Layout.DEPLOY_CARD_H 同步上移，命中/渲染同源。
      const slotW = rowItemWidth(units.length, slotGap, w, 8, LAYOUT_MIN.unitSlot, LAYOUT_DESIGN_MAX.unitSlot);
      const slotStartX = rowStartX(units.length, slotW, slotGap, w);
      const y = deployCardY;
      const slotH = deployCardH;
      const qNames = ['普通', '精良', '稀有', '史诗', '传说', '神话'];

      for (let i = 0; i < units.length; i++) {
        const actualX = slotStartX + i * (slotW + slotGap);
        const unitId = units[i];
        const u = (unitId && deployables?.units?.[unitId]) ? deployables.units[unitId] : null;
        const q = u?.quality || 1;
        const qColor = QUALITY_COLORS[q - 1] || '#9ca3af';

        // 与布阵上阵槽同款：深靛蓝渐变底 + 品质色整卡边框（加粗内缩）
        this._cardBg({ x: actualX, y, w: slotW, h: slotH, r: 9 }, {
          tintGradient: u ? ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)'] : null,
          tint: u ? 'rgba(20,36,62,0.97)' : 'rgba(255,255,255,0.10)',
          border: u ? qColor : 'rgba(150,180,215,0.40)', flat: true,
        });

        if (u) {
          const collected = profile.collectedUnits[unitId];
          // 立绘裁剪铺满卡面上部（固定 174:216 取景，跨屏一致），深底信息条覆盖下缘
          const _artIdx = getUnitArtIndex(unitId);
          const bandH = 17;
          let lobbyArtDrawn = false;
          if (_artIdx >= 1 && _artIdx <= 40) {
            ctx.save();
            this._roundRectPath(actualX, y, slotW, slotH, 9);
            ctx.clip();
            // 与布阵上阵槽同口径：78 高取景框（slotH-22）、固定 174:216，横向溢出圆角裁剪。
            const artH = slotH - 22, artW = artH * 174 / 216;
            lobbyArtDrawn = this._artUnit(_artIdx, actualX + slotW / 2 - artW / 2, y + 1,
              artW, artH, false, { alpha: 0.98, fit: 'cover' });
            ctx.restore();
          }
          if (!lobbyArtDrawn) {
            ctx.fillStyle = qColor;
            ctx.font = 'bold 24px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(u.icon || '?', actualX + slotW / 2, y + slotH * 0.46);
          }
          // 深底信息条：与布阵同款位置（底边上移 20px）；窄卡只放居中 Lv，宽卡左品质名 + 右 Lv
          const bandY = y + slotH - 20;
          this._roundRectPath(actualX + 2, bandY, slotW - 4, bandH, 5);
          ctx.fillStyle = 'rgba(6,14,30,0.88)';
          ctx.fill();
          ctx.textBaseline = 'middle';
          if (slotW < 50) {
            ctx.fillStyle = UI_THEME.gold;
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Lv.' + (collected?.level || 1), actualX + slotW / 2, bandY + bandH / 2);
          } else {
            ctx.fillStyle = qColor;
            ctx.font = 'bold 8px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(qNames[q - 1] || '普通', actualX + 5, bandY + bandH / 2);
            ctx.fillStyle = UI_THEME.gold;
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('Lv.' + (collected?.level || 1), actualX + slotW - 5, bandY + bandH / 2);
          }
          ctx.textBaseline = 'alphabetic';
        } else {
          ctx.fillStyle = 'rgba(234,248,255,0.55)';
          ctx.font = '9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('空槽', actualX + slotW / 2, y + slotH / 2 + 3);
        }
      }
    }

    // 战力信息已合并进左上角玩家信息卡（见上方），此处不再单独绘制。

    // === 功能按钮纵列（右上角，与 Game.handleLobbyClick 命中框同源）：分享 / 任务 / 成就 [+通行证] ===
    // v2：横向功能行改为右上角纵向排列，坐标由 Layout.lobbyFuncBtnRect 统一计算。
    // P25 features 开关：battlePass=false 时完全折叠通行证按钮（count 4→3，不留空位）
    const _features2 = ConfigLoader.getSafe('game')?.features || {};
    const _battlePassEnabled = _features2.battlePass !== false;
    const _rowCount = _battlePassEnabled ? 4 : 3;
    const rowDefs = [
      { border: UI_THEME.skyDeep },     // 分享（天蓝）
      { border: UI_THEME.orangeDeep },  // 任务（活力橙）
      { border: UI_THEME.goldDeep },    // 成就（明黄）
      { border: UI_THEME.navy },        // 通行证（海军蓝）
    ];
    const shareClaimed = gameState.shareRewardClaimed;
    for (let i = 0; i < _rowCount; i++) {
      const rect = lobbyFuncBtnRect(i, w, _rowCount);
      const { x, y, w: bw, h: bh } = rect;
      this._drawPressed(rect, gameState.press, () => {
        // 无底框：正方形按钮里图标居中偏上 + 下方一行入口文字。
        // 图标加功能色发光描边：在冷色夜空背景上让入口跳出来，不改几何与命中。
        const iconCx = x + bw / 2;
        const iconCy = y + bh * 0.42;
        const iconSize = Math.round(bh * 0.62);
        const glowColor = rowDefs[i].border;
        const glowR = iconSize * 0.62;
        if (typeof ctx.createRadialGradient === 'function' && typeof ctx.arc === 'function') {
          ctx.save();
          // 外发光：功能色径向渐变，中心亮、边缘透明，垫在图标下方
          const grad = ctx.createRadialGradient(iconCx, iconCy, iconSize * 0.28, iconCx, iconCy, glowR * 1.5);
          grad.addColorStop(0, hexToRgba(glowColor, 0.55));
          grad.addColorStop(0.55, hexToRgba(glowColor, 0.22));
          grad.addColorStop(1, hexToRgba(glowColor, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(iconCx, iconCy, glowR * 1.5, 0, Math.PI * 2);
          ctx.fill();
          // 功能色描边环：紧贴图标外沿的实心细环，强化轮廓
          ctx.beginPath();
          ctx.arc(iconCx, iconCy, glowR, 0, Math.PI * 2);
          ctx.strokeStyle = hexToRgba(glowColor, 0.9);
          ctx.lineWidth = 2;
          ctx.stroke();
          // 白色内描边：再套一圈细白线，让图标主体与功能色环分离、层次更清晰
          ctx.beginPath();
          ctx.arc(iconCx, iconCy, glowR - 2, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
        // 图标族：share/quest/achieve 走 lobby_；通行证走 medal_
        if (i === 3) {
          this._artIcon(ART_PREFIXES.medal, 'gold', iconCx, iconCy, iconSize, 1);
        } else {
          this._artIcon(ART_PREFIXES.lobby, FUNC_ART_KEYS[i], iconCx, iconCy, iconSize, 1);
        }
        // 图标下文字：无任何底框/胶囊，靠白色描边保证在天空背景上清晰可读
        const label = FUNC_LABELS[i];
        const labelY = y + bh - 8;
        ctx.font = `bold ${adaptiveFontSize(10, w)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (typeof ctx.strokeText === 'function') {
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';
          ctx.strokeText(label, iconCx, labelY);
        }
        ctx.fillStyle = rowDefs[i].border;
        ctx.fillText(label, iconCx, labelY);
        // 分享未领取：右上角红点提示
        if (i === 0 && !shareClaimed) {
          const bx = x + bw - 7, by = y + 5;
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(bx, by, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      });
    }

    // === 大段位徽章 + 段位进度条（v2：赛季区移到屏幕中偏上） ===
    // 组合单元整体在 [顶部玩家卡/功能按钮底, 上阵区上方] 内，坐标由 Layout.lobbySeasonCombo 统一计算
    const ladderProgress = gameState.ladderProgress;
    const ladderComboLayout = (ladderTier || ladderProgress)
      ? lobbySeasonCombo(w, h, _rowCount)
      : null;
    // rank_01~08 素材 key：大城堡单独使用；进度条左侧改用从城堡正面裁出的 rank_badge_01~08
    const rankKey = ladderTier
      ? String((ladderTier.index || 0) + 1).padStart(2, '0')
      : '01';
    if (ladderTier) {
      const { badgeR, badgeY } = ladderComboLayout;
      const cx = w / 2;
      // 3D 城堡图标：边长≈屏宽一半（badgeR 目标=screenW/4，矮屏按高度自适应缩小）
      // index 0-7 对应 rank_01(青铜)~rank_08(王者)
      const badgeImgSize = Math.round(badgeR * 2);
      // 段位城堡与夜景背景的物理整合：接地阴影在城堡之前，环境色/土台压暗/边缘雾在城堡之后。
      // 目的不是「压暗城堡」，而是补上它进入大气环境后必须有的三样关系：
      // ① 落地（土台下方有投影，不再是悬空圆盘）② 空气（边缘被雾吞没，不是锐利抠图边）
      // ③ 环境色（暗部染上天光冷色，与背景同处一个光照系统）。城堡主体明度刻意保持不变。
      this._drawRankCastleShadow(cx, badgeY, badgeR);
      this._artIcon(ART_PREFIXES.rank, rankKey, cx, badgeY, badgeImgSize, 1);
      this._drawRankCastleFusion(cx, badgeY, badgeR);
      // 段位名胶囊已移除：段位由进度条左侧的段位徽章 + 进度条颜色表达
    }

    // === 段位进度条（徽章下方，居中，长度自适应，P20） ===
    if (ladderTier && ladderProgress) {
      const barW = ladderBarWidth(w);
      const barX = (w - barW) / 2;
      const barY = ladderComboLayout.barY;
      const barH = ladderComboLayout.barH;
      // 当前段位徽章（城堡正面徽章裁切）：紧贴进度条左侧，与进度条同色语义表达当前段位
      const miniSize = Math.round(barH * 1.7);
      const miniCy = barY + barH / 2;
      const miniCx = barX - miniSize / 2 - 5;
      if (typeof ctx.arc === 'function') {
        // 淡色圆盘垫底，让小图标从背景中跳出来
        ctx.save();
        ctx.fillStyle = tintOf(ladderTier.color, 0.22);
        ctx.beginPath();
        ctx.arc(miniCx, miniCy, miniSize * 0.62, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      this._artIcon(ART_PREFIXES.rankBadge, rankKey, miniCx, miniCy, miniSize, 1);
      // === 圆角几何（2026-11-25 终版）：内部所有层复用最外层轮廓的 clip ===
      // 用户要求「根据最外层轮廓的圆角表现做内面背景和橙色进度」。
      // 做法：先画外框圆角路径并 ctx.clip()，槽底与橙进度都填满该路径、再按进度裁宽。
      // 圆角形状由外框唯一决定，内层不再各自算半径——橙进度左端弧线就是外框左端弧线本身，
      // 三层无论圆角大小还是弧线位置都完全重合，不存在「外框圆、里面方」的观感差。
      const barR = 8;
      ctx.save();
      this._roundRectPath(barX, barY, barW, barH, barR);
      if (NIGHT.cardSoft && NIGHT.cardSoft.length >= 2 && typeof ctx.createLinearGradient === 'function') {
        const frameGrad = ctx.createLinearGradient(0, barY, 0, barY + barH);
        frameGrad.addColorStop(0, NIGHT.cardSoft[0]);
        frameGrad.addColorStop(1, NIGHT.cardSoft[1]);
        ctx.fillStyle = frameGrad;
      } else {
        ctx.fillStyle = NIGHT.solid;
      }
      ctx.fill();
      ctx.clip();
      // 轨道底图（程序化，零图片资源）：深靛槽底 + 10 格刻度 + 顶高光 + 底内阴影。
      // 填满整个外框区域，圆角完全继承外框 clip。
      ctx.fillStyle = 'rgba(6,14,30,0.86)';
      ctx.fillRect(barX, barY, barW, barH);
      const tickW = barW / 10;
      for (let i = 1; i < 10; i++) {
        ctx.fillStyle = i % 5 === 0 ? 'rgba(126,170,220,0.30)' : 'rgba(126,170,220,0.16)';
        ctx.fillRect(barX + Math.round(tickW * i), barY + 1, 1, barH - 2);
      }
      ctx.fillStyle = 'rgba(234,248,255,0.10)';
      ctx.fillRect(barX + 1, barY + 1, barW - 2, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.fillRect(barX + 1, barY + barH - 2, barW - 2, 1);
      // 橙进度：从左端 fillRect 到进度宽度，左端被外框圆角裁切，弧线与轮廓是同一条。
      const fillW = Math.max(barH, barW * (ladderProgress.next ? ladderProgress.ratio : 1));
      ctx.fillStyle = ladderTier.color;
      if (typeof ctx.createLinearGradient === 'function') {
        const fillGrad = ctx.createLinearGradient(0, barY, 0, barY + barH);
        fillGrad.addColorStop(0, tintOf(ladderTier.color, 0.55));
        fillGrad.addColorStop(0.42, ladderTier.color);
        fillGrad.addColorStop(1, ladderTier.color);
        ctx.fillStyle = fillGrad;
      }
      ctx.fillRect(barX, barY, fillW, barH);
      // 填充内部顶部高光 + 右端亮封边，强化「已走完的部分」体积感
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(barX + 2, barY + 2, Math.max(0, fillW - 4), 2);
      ctx.fillStyle = tintOf(ladderTier.color, 0.66);
      ctx.fillRect(barX + fillW - 3, barY + 2, 2, barH - 4);
      ctx.restore();
      // 外框描边最后画：路径内缩 1.5px + 2.5px 线宽，圆心仍在 (barX+barR, barY+barR)，
      // 与内部槽底/橙进度弧线严格同心；提亮冷蓝让轮廓弧度在深底上可读。
      ctx.save();
      this._roundRectPath(barX + 1.5, barY + 1.5, barW - 3, barH - 3, barR - 1.5);
      ctx.strokeStyle = 'rgba(168,208,242,0.72)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
      // 进度条内文字（居中）：当前杯 / 升级需要杯数（升级需求直接表达在进度条上，不再写下一级段位名）
      ctx.save();
      ctx.font = 'bold 11px sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillStyle = NIGHT.title;
      // 深色描边式阴影：填充变成不透明段位色后，云白字在黄金/铂金等亮色段位上仍需拉开对比
      ctx.shadowColor = 'rgba(6,14,30,0.95)';
      ctx.shadowBlur = 3;
      if (ladderProgress.next) {
        ctx.fillText(`${ladderProgress.cur} / ${ladderProgress.need} 杯`, w / 2, barY + barH / 2);
      } else {
        ctx.fillText('巅峰王者 · 已满级', w / 2, barY + barH / 2);
      }
      ctx.restore();
      // 进度条下文字：统一用段位色表达「赛季剩余时间」（与进度条同一色彩语义）
      // 与进度条的间距由 Layout.LADDER_SEASON_TEXT_OFFSET 统一控制（已拉开，不再贴条）
      ctx.font = '10px sans-serif';
      const seasonText = `赛季剩 ${gameState.seasonDaysLeft || 7} 天`;
      this._drawTextPillBg(w / 2, ladderComboLayout.seasonY, seasonText, '10px sans-serif',
        { padX: 10, padY: 3, tint: ladderTier.color, border: ladderTier.color });
      ctx.fillStyle = ladderTier.color;
      ctx.fillText(seasonText, w / 2, ladderComboLayout.seasonY);
    }

    // === 联网入口已合并到「开战」按钮（异步 PvP 匹配 + 10s 降级 AI），不再单独渲染联机/加入按钮 ===

    // === 开战按钮（导航栏上方，点击即进入异步 PvP 匹配 / 超时降级 AI） ===
    // P11：宽度按屏宽自适应。iPhone 5 (320) 钳到 240（设计稿上限），iPhone 6 (375)+ 同 240。
    const BL = {
      w: rowItemWidth(1, 0, w, 8, LAYOUT_MIN.battle, LAYOUT_DESIGN_MAX.battle),
      h: 58,
    };
    const blY = h - 150;          // = Game.lobbyBattleY(h)
    const battleRect = { x: (w - BL.w) / 2, y: blY, w: BL.w, h: BL.h };
    this._drawPressed(battleRect, gameState.press, () => {
      const bx = (w - BL.w) / 2;
      const blPulse = Math.sin(Date.now() / 300) * 0.1 + 0.9;
      // 外发光：活力橙呼吸光晕。四角必须跟随主体圆角——旧直角 fillRect 每边外扩 3px，
      // 四个方角光晕露在圆角主体外（真机截图可见直角底图），改圆角路径 + 半径同步 +3（12→15）
      // 保持同心同曲率；老基础库无 arcTo 时退回直角（几何不变，仅视觉降级）。
      ctx.fillStyle = `rgba(255, 140, 66, ${blPulse * 0.35})`;
      if (typeof ctx.arcTo === 'function' && typeof ctx.fill === 'function') {
        this._roundRectPath(bx - 3, blY - 3, BL.w + 6, BL.h + 6, 15);
        ctx.fill();
      } else {
        ctx.fillRect(bx - 3, blY - 3, BL.w + 6, BL.h + 6);
      }
      // CTA 悬浮投影：海军蓝厚底 + 柔和阴影，让开战按钮从背景中跳出
      if (typeof ctx.arcTo === 'function' && typeof ctx.fill === 'function') {
        ctx.save();
        ctx.fillStyle = 'rgba(22, 48, 79, 0.28)';
        this._roundRectPath(bx, blY + 5, BL.w, BL.h, 12);
        ctx.fill();
        ctx.shadowColor = 'rgba(20, 48, 84, 0.3)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = UI_THEME.orange;
        this._roundRectPath(bx, blY, BL.w, BL.h, 12);
        ctx.fill();
        ctx.restore();
      }
      // 主体：明黄→活力橙暖色 CTA（晴空乐园强调色），圆角
      const bGrad = ctx.createLinearGradient(0, blY, 0, blY + BL.h);
      bGrad.addColorStop(0, UI_THEME.gold);
      bGrad.addColorStop(1, UI_THEME.orange);
      this._drawCard({ x: bx, y: blY, w: BL.w, h: BL.h, r: 12 }, () => {
        ctx.fillStyle = bGrad;
        ctx.fillRect(bx, blY, BL.w, BL.h);
        ctx.strokeStyle = UI_THEME.white;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, blY, BL.w, BL.h);
      });
      ctx.fillStyle = UI_THEME.navy;
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('⚔ 开 战', w / 2, blY + BL.h / 2);
    });

    // 新手引导遮罩（Phase 6 重做：分步教学叠加层，由 renderScreen 统一调用 _drawTutorialOverlay）
    // 旧版 TUTORIAL_TEXTS 纯文本遮罩已移除，改为高亮+箭头+文案的分步教学

    // 底部导航栏：商店 / 招募 / 布阵 / 科技 / 排行榜（与 Game.LOBBY_LAYOUT.nav 同源）
    // P9：宽度按屏宽自适应（5×68+4×6=364 在 339 屏/iPhone 5 严重溢出）
    // P25 features 开关：shop=false 时整行 5→4 隐藏商店入口（默认 true=显示）
    const _features = ConfigLoader.getSafe('game')?.features || {};
    const _shopEnabled = _features.shop !== false;
    const navGap = 6;
    const navCount = _shopEnabled ? 5 : 4;
    const btnW = rowItemWidth(navCount, navGap, w, 8, LAYOUT_MIN.lobbyNav, LAYOUT_DESIGN_MAX.lobbyNav);
    const btnH = 56;
    const totalW = navCount * btnW + (navCount - 1) * navGap;
    const navY = h - 72;
    const navStartX = (w - totalW) / 2;

    const navLabels = ['商店', '招募', '布阵', '科技', '排行榜'];
    // 晴空乐园统一卡片式 Tab：云白底 + 主题色描边 + 深色字，5 个视觉一致不再花杂。
    // 不再叠加 btn_normal 明黄贴图底框——它与程序化底色叠色导致浑浊方块观感。
    const navDefs = [
      { border: UI_THEME.goldDeep },    // 商店（明黄）
      { border: UI_THEME.skyDeep },     // 招募（天蓝）
      { border: UI_THEME.orangeDeep },  // 布阵（活力橙）
      { border: UI_THEME.navy },        // 科技（海军蓝）
      { border: UI_THEME.sky },         // 排行榜（亮天蓝）
    ];

    for (let i = 0; i < navCount; i++) {
      const x = navStartX + i * (btnW + navGap);
      const rect = { x, y: navY, w: btnW, h: btnH };
      this._drawPressed(rect, gameState.press, () => {
        this._cardBg(rect, {
          tintGradient: NIGHT.card, tint: NIGHT.solid, border: navDefs[i].border, flat: true,
        });
        // 图标加大：正式导航图标 34px（原 28px），上移到 navY+20，文字仍在底部
        this._artIcon(ART_PREFIXES.nav, NAV_ART_KEYS[i], x + btnW / 2, navY + 20, 34, 1);

        ctx.fillStyle = NIGHT.title;
        // P10 字号按屏宽自适应：iPhone 5 (320) 10→8；iPhone 6 (375) 维持 10
        ctx.font = `bold ${adaptiveFontSize(10, w)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(navLabels[i], x + btnW / 2, navY + btnH - 11);

        // 可升级角标（右上角红点 + 数量）：布阵=可升级兵种数 / 科技=可升级节点数
        // 来源 Game 注入的 lobbyBadges（仅大厅态有值），口径与实际升级校验一致
        const badgeCount = i === 2 ? (gameState.lobbyBadges?.deploy || 0)
          : i === 3 ? (gameState.lobbyBadges?.tech || 0) : 0;
        if (badgeCount > 0) {
          const bx = x + btnW - 5, by = navY + 5, br = badgeCount >= 10 ? 9 : 7;
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 8px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeCount >= 100 ? '99+' : String(badgeCount), bx, by + 0.5);
        }
      });
    }
  }


  /**
   * 绘制科技树面板
   */
  drawTechPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const profile = gameState.profile;

    // 背景：接入统一夜景舞台底（P5，与大厅/商店同一套语言，去占位水印）
    this._screenBg();
    const tp = profile || {};
    const techLeftLimit = RenderSystem.headerLeftLimit(
      [tp.gold, tp.diamond, tp.stardust], w);
    this._screenHeader('科技树', { cy: 25, accent: UI_THEME.gold, leftLimit: techLeftLimit });

    // 星尘等资源已由统一顶部资源栏显示（renderScreen 尾部叠加）

    // 分支标签
    let techConfig = null;
    try { techConfig = ConfigLoader.getSafe('techTree'); } catch(e) {}

    if (!techConfig) {
      ctx.fillStyle = ON_DARK.hint;
      ctx.textAlign = 'center';
      ctx.fillText('配置加载中...', w / 2, h / 2);
      return;
    }

    const branchKeys = Object.keys(techConfig.branches);
    const tabW = techTabWidth(w), tabH = SUBPAGE_TAB_H, tabGap = 4;
    const tabStartX = rowStartX(branchKeys.length, tabW, tabGap, w);
    // 2026-11-25：分支页签与商店/排行榜统一放底部（返回按钮上方一条带）
    const tabY = subpageTabY(h);
    const selectedBranch = gameState.selectedTechBranch || 'military';

    for (let i = 0; i < branchKeys.length; i++) {
      const key = branchKeys[i];
      const branch = techConfig.branches[key];
      const x = tabStartX + i * (tabW + tabGap);
      const isSelected = key === selectedBranch;

      // 分支页签：夜色卡 + 分支色强调；x/tabW/tabY/tabH 与 Game 命中共用同一口径
      this._cardBg({ x, y: tabY, w: tabW, h: tabH, r: 9 }, {
        tintGradient: isSelected ? NIGHT.card : NIGHT.cardSoft,
        tint: NIGHT.solid,
        border: isSelected ? branch.color : NIGHT.borderDim,
        edge: isSelected ? branch.color : null,
        edgeSide: 'top',
      });

      ctx.fillStyle = isSelected ? NIGHT.title : NIGHT.hint;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(branch.icon + ' ' + branch.name, x + tabW / 2, tabY + tabH / 2);
    }

    // 节点网格
    const branch = techConfig.branches[selectedBranch];
    if (!branch) return;

    const nodeW = techNodeWidth(w), nodeH = TECH_NODE_H, nodeGap = 10;
    const pad = TECH_NODE_PAD;
    const nodeStartX = rowStartX(2, nodeW, nodeGap, w);
    // 2026-11-25：页签已下移到底部，节点网格从内容顶 88 起
    const nodesStartY = TECH_NODES_Y - (gameState.metaScrollY || 0);

    // 裁剪：节点从内容顶 88 开始，底部停在底部分页按钮之上
    this._beginScrollClip(ctx, w, h, SUBPAGE_CONTENT_TOP, subpageClipBottom(h));

    // 节点连线（A 类 P2-2）：前置节点 → 当前节点的 2px 折线，画在节点下层。
    // 纯视觉、不参与命中；解锁态用分支色，未解锁用弱灰蓝，均为半透明避免盖过云白卡。
    ctx.save();
    ctx.lineWidth = 2;
    for (const node of branch.nodes) {
      if (!node.prerequisite) continue;
      const pre = branch.nodes.find(n => n.id === node.prerequisite.node);
      if (!pre) continue;
      const x1 = nodeStartX + Math.min(pre.position.col, 1) * (nodeW + nodeGap) + nodeW / 2;
      const y1 = nodesStartY + pre.position.row * (nodeH + nodeGap) + nodeH / 2;
      const x2 = nodeStartX + Math.min(node.position.col, 1) * (nodeW + nodeGap) + nodeW / 2;
      const y2 = nodesStartY + node.position.row * (nodeH + nodeGap) + nodeH / 2;
      if (Math.max(y1, y2) < SUBPAGE_CONTENT_TOP || Math.min(y1, y2) > h) continue;
      const unlocked = (profile?.getTechNodeLevel(pre.id) || 0) >= node.prerequisite.level;
      ctx.strokeStyle = unlocked ? hexToRgba(branch.color, 0.65) : 'rgba(126,170,220,0.28)';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      const midY = (y1 + y2) / 2;
      ctx.lineTo(x1, midY);
      ctx.lineTo(x2, midY);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    for (const node of branch.nodes) {
      const col = Math.min(node.position.col, 1); // 防御：最多两列
      const x = nodeStartX + col * (nodeW + nodeGap);
      const y = nodesStartY + node.position.row * (nodeH + nodeGap);

      // 视口裁剪
      if (y > h || y + nodeH < SUBPAGE_CONTENT_TOP) continue;

      const level = profile?.getTechNodeLevel(node.id) || 0;
      const isMax = level >= node.maxLevel;
      const hasPrereq = !node.prerequisite ||
        (profile?.getTechNodeLevel(node.prerequisite.node) || 0) >= node.prerequisite.level;
      const nextCost = level < node.maxLevel ? node.costPerLevel[level] : 0;
      const canAfford = profile && profile.stardust >= nextCost;

      // 节点背景：云白卡语言；未解锁用更淡的弱面（对比度修复，深底浅字在白卡不可读）。
      // 分支色作为边框/等级条强调保留，几何（x/y/nodeW/nodeH）与命中同源不变。
      this._cardBg({ x, y, w: nodeW, h: nodeH, r: 10 }, {
        tintGradient: !hasPrereq ? NIGHT.cardSoft : NIGHT.card,
        tint: NIGHT.solid,
        border: !hasPrereq ? NIGHT.borderDim : (level > 0 || isMax ? branch.color : NIGHT.border),
        edge: isMax ? ON_DARK.green : (level > 0 ? branch.color : null),
        edgeSide: 'left',
      });

      // 节点名
      ctx.fillStyle = !hasPrereq ? NIGHT.hint : (isMax ? ON_DARK.green : NIGHT.title);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(node.name, x + pad, y + pad);

      // 描述
      ctx.fillStyle = !hasPrereq ? NIGHT.hint : NIGHT.body;
      ctx.font = '9px sans-serif';
      ctx.fillText(node.description, x + pad, y + pad + 17);

      // 等级条
      const barY = y + pad + 33;
      const barW = nodeW - pad * 2;
      const barH2 = 6;
      ctx.fillStyle = 'rgba(90,130,175,0.30)';
      ctx.fillRect(x + pad, barY, barW, barH2);
      ctx.fillStyle = isMax ? ON_DARK.green : branch.color;
      ctx.fillRect(x + pad, barY, barW * (level / node.maxLevel), barH2);

      // 等级文字
      ctx.fillStyle = isMax ? ON_DARK.green : (level > 0 ? NIGHT.body : NIGHT.hint);
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Lv.' + level + '/' + node.maxLevel, x + pad, y + pad + 46);

      // 消耗：星尘前缀改用正式资源图标（与顶部资源栏同源），图片未就绪时回退 ✦ 文本
      if (!isMax && hasPrereq) {
        const costStr = String(nextCost);
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'right';
        const numRight = x + nodeW - pad;
        const numW = ctx.measureText(costStr).width;
        const iconSize = 10;
        const iconX = numRight - numW - 2 - iconSize;
        if (!this._art(ART_PREFIXES.currency + 'stardust', iconX, y + pad + 45, iconSize, iconSize, { alpha: 0.95 })) {
          ctx.fillStyle = canAfford ? UI_THEME.gold : '#F87171';
          ctx.fillText('✦', iconX + iconSize, y + pad + 46);
        }
        ctx.fillStyle = canAfford ? UI_THEME.gold : '#F87171';
        ctx.fillText(costStr, numRight, y + pad + 46);
      } else if (!hasPrereq) {
        const prereqNode = branch.nodes.find(n => n.id === node.prerequisite.node);
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '8px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('需' + (prereqNode?.name || '?') + node.prerequisite.level + '级', x + nodeW - pad, y + pad + 46);
      } else {
        ctx.fillStyle = ON_DARK.green;
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('MAX', x + nodeW - pad, y + pad + 46);
      }

      // 可升级标记
      if (hasPrereq && !isMax && canAfford) {
        ctx.fillStyle = ON_DARK.green;
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('↑', x + nodeW - pad, y + pad);
      }
    }

    this._endScrollClip(ctx);
  }

  /**
   * 添加战斗特效
   */
  addEffect(effect) {
    this.effects.push(effect);
  }

  /**
   * 绘制并更新特效
   */
  drawEffects(dt) {
    const { ctx } = this;

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.timer += dt;
      const progress = e.timer / e.duration;

      if (progress >= 1) {
        this.effects.splice(i, 1);
        continue;
      }

      const color = e.color || '#ff6b6b';

      // 战斗特效贴图：按 damage / explosion / arrow 与暴击标记选 combat 光效
      // arrow 特效只有 fromX/fromY，没有 x/y → 统一兜底，避免 NaN 坐标
      const _fx = Number.isFinite(e.x) ? e.x : (Number.isFinite(e.fromX) ? e.fromX : 0);
      const _fy = Number.isFinite(e.y) ? e.y : (Number.isFinite(e.fromY) ? e.fromY : 0);
      const _fxType = e.type === 'explosion' ? 'flash'
        : e.type === 'arrow' ? 'knockback' : 'hit';
      this._art(pick_combatFx(_fxType, !!e.crit), _fx - 24, _fy - 24, 48, 48, { alpha: 0.28 });
      if (e.type === 'build') this._art(pick_buildBeam(), _fx - 12, _fy - 48, 24, 48, { alpha: 0.22 });
      if (e.type === 'territory') this._art(pick_territoryWave(), _fx - 32, _fy - 32, 64, 64, { alpha: 0.22 });
      this._art(pick_ambient(), _fx - 16, _fy - 16, 32, 32, { alpha: 0.08 });

      if (e.type === 'damage') {
        const alpha = 1 - progress;
        const yOffset = -25 * progress;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('-' + e.value, e.x, e.y + yOffset);
        ctx.globalAlpha = 1;
      } else if (e.type === 'explosion') {
        const radius = 8 + 25 * progress;
        const alpha = 1 - progress;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        // 内圈
        ctx.globalAlpha = alpha * 0.4;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (e.type === 'arrow') {
        // 箭矢从fromX,fromY飞向toX,toY
        const curX = e.fromX + (e.toX - e.fromX) * progress;
        const curY = e.fromY + (e.toY - e.fromY) * progress;
        const alpha = 1 - progress * 0.5;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        // 箭矢尾迹(从起点到当前位置的渐变线)
        ctx.beginPath();
        ctx.moveTo(e.fromX, e.fromY);
        ctx.lineTo(curX, curY);
        ctx.stroke();
        // 箭头
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(curX, curY, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  // ============ 工具方法 ============

  drawHexShape(cx, cy, size) {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 3 * i + Math.PI / 6;
      const x = cx + size * Math.cos(angle);
      // 2.5D 微俯视：与 HexMath.hexToPixel 共用 HEX_FLATTEN 压缩 Y，轮廓与命中网格严格一致。
      const y = cy + size * HEX_FLATTEN * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  /**
   * 统一风格的建筑剪影（未翻格的"预告"图标）。
   * 极简纯色单轮廓：只表达"翻开会出什么类型"，不带门/窗/旗等内部细节，
   * 远小于翻开后的精细大图。随机结果由调用方传 '?'，绝不提前泄露。
   * @param {string} type 建筑类型 barracks/arrow_tower/gold_mine/headquarters/empty/?
   * @param {number} x 中心 x
   * @param {number} y 中心 y
   * @param {number} s 外框尺寸（正方形边长）
   * @param {string} color 类型色（剪影唯一填充色）
   */
  _drawBuildingSilhouette(type, x, y, s, color) {
    const { ctx } = this;
    const c = color || '#cbd5e1';
    const k = s / 40; // 设计基准 40×40
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);

    // 极淡落地影：不增加细节，只让剪影不飘
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 11, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 纯色单轮廓剪影
    ctx.fillStyle = c;
    ctx.beginPath();
    if (type === 'barracks') {
      // 兵营：斜顶小屋
      ctx.moveTo(-12, -1); ctx.lineTo(0, -12); ctx.lineTo(12, -1);
      ctx.lineTo(12, 13); ctx.lineTo(-12, 13);
    } else if (type === 'arrow_tower') {
      // 箭塔：尖顶收分塔
      ctx.moveTo(-8, 13); ctx.lineTo(-6, -3); ctx.lineTo(0, -12);
      ctx.lineTo(6, -3); ctx.lineTo(8, 13);
    } else if (type === 'gold_mine') {
      // 金矿：拱形矿洞
      ctx.moveTo(-12, 13); ctx.lineTo(-12, 2);
      ctx.arc(0, 2, 12, Math.PI, 0);
      ctx.lineTo(12, 13);
    } else if (type === 'headquarters') {
      // 主城：三峰城堡轮廓
      ctx.moveTo(-13, 13); ctx.lineTo(-13, -1); ctx.lineTo(-7, -1);
      ctx.lineTo(-7, -7); ctx.lineTo(0, -13); ctx.lineTo(7, -7);
      ctx.lineTo(7, -1); ctx.lineTo(13, -1); ctx.lineTo(13, 13);
    } else {
      ctx.restore();
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, k);
      ctx.fillStyle = c;
      ctx.font = 'bold 27px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(type === 'empty' ? '·' : '?', 0, 0);
      ctx.restore();
      return;
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  getBuildingIcon(type, level) {
    switch (type) {
      case 'barracks':
        return '兵';
      case 'arrow_tower': return '塔';
      case 'gold_mine': return '金';
      case 'headquarters': return '王';
      case 'empty': return '·';
      default: return '?';
    }
  }

  lightenColor(hex, amount) {
    // 简化版颜色变亮
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const nr = Math.min(255, Math.floor(r + (255 - r) * amount));
    const ng = Math.min(255, Math.floor(g + (255 - g) * amount));
    const nb = Math.min(255, Math.floor(b + (255 - b) * amount));
    return `rgb(${nr},${ng},${nb})`;
  }

  isVisible(x, y) {
    // 视口裁剪：仅绘制相机可视范围内的格子/单位（世界坐标判定）
    const b = this._viewBounds;
    if (!b) return true;
    return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
  }

  // ==================== 商店面板 ====================
  /**
   * 商店布局（与 Game.handleShopClick 共享 —— P34 铁律：渲染与命中必须同一份）
   *
   * P37：新增「免费」分页后最多 5 个分页，窄屏（320px）必须自适应等分，否则溢出屏幕。
   *
   * @param {number} screenWidth
   * @param {number} tabCount 分页数量（钻石充值分页被 features.shopDiamondTab 隐藏时会变）
   */
  static shopLayout(screenWidth, tabCount = 4, screenHeight = 734) {
    const n = Math.max(1, tabCount || 1);
    const tabGap = 4;
    const tabH = SUBPAGE_TAB_H;
    // 边界缝隙收口：统一走 L_SCALE 的 SIDE=16 内容区，页签/卡片左右对称铺满。
    const SIDE = 16;
    const tabStartX = SIDE;
    // 2026-11-25：页签统一移到底部（返回按钮上方一条带），列表顶回到资源栏下方 88。
    const tabY = subpageTabY(screenHeight);
    const avail = screenWidth - SIDE * 2;
    const tabW = Math.max(38, Math.floor((avail - (n - 1) * tabGap) / n));

    const cardX = SIDE;
    const itemW = avail;
    const itemH = 70;
    const gap = 8;
    const listStartY = SUBPAGE_CONTENT_TOP; // 88，顶部页签已下移

    const btnW = 60;
    const btnH = 30;
    return {
      tabW, tabH, tabGap, tabStartX, tabY,
      cardX, itemW, itemH, gap, listStartY,
      btnW, btnH,
    };
  }

  /**
   * 商店第 index 个商品卡片的顶边 y（渲染与点击命中共用）
   */
  static shopItemTop(index, scrollY = 0, layout = null) {
    const L = layout || RenderSystem.shopLayout(375, 4);
    return L.listStartY - (scrollY || 0) + index * (L.itemH + L.gap);
  }

  /**
   * 商店列表滚动上界：最后一张卡片底边贴到可视区底就停，避免列表被一路推走只剩背景。
   * 口径与 questMaxScroll / achievementMaxScroll 一致（Game.onMenuScroll 与 gameState 双处收敛）。
   * 短列表（≤3 件）下方会补「每日福利日历」说明卡，它也是可见内容，需纳入上界。
   */
  static shopMaxScroll(shopItems, tabIndex, screenWidth, screenHeight) {
    const cats = shopItems || [];
    const cat = cats[tabIndex || 0];
    if (!cat || !cat.items || !cat.items.length) return 0;
    const L = RenderSystem.shopLayout(screenWidth, cats.length, screenHeight);
    let contentBottom = L.listStartY + (cat.items.length - 1) * (L.itemH + L.gap) + L.itemH;
    // 与 drawShop 的填充卡条件逐字对应：≤3 件且卡片完整落在可视区内才绘制
    if (cat.items.length <= 3) {
      const emptyY = contentBottom + L.gap + 8;
      const emptyH = 200;
      if (emptyY + emptyH < screenHeight - 60) {
        contentBottom = Math.max(contentBottom, emptyY + emptyH);
      }
    }
    return Math.max(0, contentBottom - subpageClipBottom(screenHeight));
  }

  drawShop(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 背景：接入统一夜景舞台底（P3 去占位水印，与大厅/布阵/招募同一套语言）
    this._screenBg();
    const gp = gameState.profile || {};
    const shopLeftLimit = RenderSystem.headerLeftLimit(
      [gp.gold, gp.diamond, gp.stardust], w);
    this._screenHeader('商店', { cy: 25, accent: UI_THEME.gold, leftLimit: shopLeftLimit });

    // 货币已由统一顶部资源栏显示（renderScreen 尾部叠加）

    // 分类标签（含「免费」分页，宽度自适应）+ 2026-11-25 与科技树/排行榜同款夜色卡页签：
    // 选中态明黄边框 + 顶部强调条，未选为夜色软底。几何仍与 Game 命中共用 shopLayout。
    const items = gameState.shopItems || [];
    const L = RenderSystem.shopLayout(w, items.length, h);
    for (let i = 0; i < items.length; i++) {
      const x = L.tabStartX + i * (L.tabW + L.tabGap);
      const active = (gameState.shopTab || 0) === i;
      this._cardBg({ x, y: L.tabY, w: L.tabW, h: L.tabH, r: 9 }, {
        tintGradient: active ? NIGHT.card : NIGHT.cardSoft,
        tint: NIGHT.solid,
        border: active ? UI_THEME.gold : NIGHT.borderDim,
        edge: active ? UI_THEME.gold : null,
        edgeSide: 'top',
        flat: true,
      });
      ctx.fillStyle = active ? UI_THEME.gold : NIGHT.hint;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(items[i].categoryName, x + L.tabW / 2, L.tabY + L.tabH / 2);
    }

    // 商品列表
    const cat = items[gameState.shopTab];
    if (!cat) return;
    const { cardX, itemW, itemH, gap, btnW, btnH } = L;
    const startY = RenderSystem.shopItemTop(0, gameState.metaScrollY || 0, L);

    // 裁剪：商品列表在资源栏下方开始、底部停在上移后的分页按钮之上
    this._beginScrollClip(ctx, w, h, SUBPAGE_CONTENT_TOP, subpageClipBottom(h));

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let i = 0; i < cat.items.length; i++) {
      const item = cat.items[i];
      const iy = startY + i * (itemH + gap);
      if (iy + itemH < SUBPAGE_CONTENT_TOP || iy > h) continue;

      // 卡片背景：2026-11-24 夜色统一，与布阵卡同族；免费栏顶部加明黄亮条区分。
      // 几何/文案/命中不变，只换容器底色、边框与文字色阶。
      const active = item.canAfford && item.remaining !== 0;
      this._cardBg({ x: cardX, y: iy, w: itemW, h: itemH, r: 10 }, {
        tintGradient: NIGHT.card, tint: NIGHT.solid,
        border: active ? 'rgba(255,210,63,0.55)' : NIGHT.borderDim,
        edge: item.isFree && active ? UI_THEME.gold : null,
        edgeSide: 'top',
        flat: true,
      });

      // ============ P37 免费栏位 ============
      // 夜色卡上文字统一浅色三级；按钮沿用夜色次级体系。
      if (item.isFree) {
        ctx.fillStyle = item.exhausted ? NIGHT.hint : NIGHT.title;
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(item.name, cardX + 8, iy + 8);

        // 单次奖励（贴图 + 数字；贴图未就绪时回落 ◆✧✦券）
        this._drawCurrencyRun(Object.entries(item.reward || {}), cardX + 8, iy + 28, {
          fontSize: 12, color: item.exhausted ? NIGHT.hint : UI_THEME.gold,
          prefix: '每次 ',
        });

        // 可领次数 + 领取规则
        ctx.fillStyle = item.exhausted ? NIGHT.hint : NIGHT.body;
        ctx.font = '10px sans-serif';
        const ruleText = item.exhausted
          ? '今日已领完，明日再来'
          : (item.needAd ? '观看广告后领取' : '首次直接领取，无需广告');
        ctx.fillText(`还可领 ${item.dailyRemaining} 次 · ${ruleText}`, cardX + 8, iy + 48);

        // 右上：已领 / 上限
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'right';
        // 计数挪到按钮左缘外侧：原右对齐到卡片右缘会压在领取按钮上（夜色卡下同样暴露）
        ctx.fillText(`已领 ${item.dailyClaimed}/${item.dailyLimit}`, cardX + itemW - btnW - 20, iy + 8);
        ctx.textAlign = 'left';

        // 免费按钮：并入夜色次级按钮体系；非首次用正式广告图标提示需看广告
        if (!item.exhausted) {
          const bx = cardX + itemW - btnW - 10;
          const by = iy + 10;
          this._cardBg({ x: bx, y: by, w: btnW, h: btnH, r: 8 }, {
            tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
            border: 'rgba(125,211,252,0.55)', flat: true,
          });
          ctx.fillStyle = '#7DD3FC';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (item.needAd && !this._artIcon(ART_PREFIXES.state, 'ad', bx + 13, by + btnH / 2, 13, 1)) {
            ctx.fillText('▶', bx + 13, by + btnH / 2 + 1);
          }
          ctx.fillText('免费', bx + btnW / 2 + (item.needAd ? 7 : 0), by + btnH / 2 + 1);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
        }
        continue;
      }

      // ============ 普通商品 ============
      // 名称
      ctx.fillStyle = item.canAfford ? NIGHT.title : NIGHT.hint;
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(item.name, cardX + 8, iy + 8);

      // 描述
      if (item.desc) {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '10px sans-serif';
        ctx.fillText(item.desc, cardX + 8, iy + 28);
      }

      // 价格（贴图 + 数字；realMoney 无贴图走 ¥ 文本）
      this._drawCurrencyRun(Object.entries(item.cost), cardX + 8, iy + 48, {
        fontSize: 12, plus: false,
        color: item.canAfford ? UI_THEME.gold : NIGHT.hint,
      });

      // 限购
      if (item.limit > 0) {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`${item.remaining >= 0 ? item.remaining : '∞'}/${item.limit}`, cardX + itemW - btnW - 20, iy + 8);
        ctx.textAlign = 'left';
      }

      // 购买按钮
      if (item.canAfford && item.remaining !== 0) {
        const bx = cardX + itemW - btnW - 10;
        const by = iy + 10;
        ctx.fillStyle = 'rgba(16,185,129,0.18)';
        ctx.fillRect(bx, by, btnW, btnH);
        ctx.strokeStyle = '#4ADE80';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, by, btnW, btnH);
        ctx.fillStyle = '#6EE7B7';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('购买', bx + btnW / 2, by + btnH / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
      }
    }

    // 商品较少时（如免费页仅 2 件），下方补非交互说明卡填充空区，避免下半屏纯空夜景。
    // 2026-11-21 A 类 P1：单卡 96px → 福利日历 200px，内容区利用率明显提升。
    // 只画提示不影响任何命中（不占商品索引、不响应点击、不虚构商品）。
    if (cat.items.length > 0 && cat.items.length <= 3) {
      const emptyY = startY + cat.items.length * (itemH + gap) + 8;
      const eh = 200;
      if (emptyY + eh < h - 60) {
        this._cardBg({ x: cardX, y: emptyY, w: itemW, h: eh, r: 12 }, {
          tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border, flat: true,
        });
        // 标题带
        ctx.fillStyle = NIGHT.title;
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('每日福利日历', cardX + 14, emptyY + 12);
        this._artIcon(ART_PREFIXES.shopCat, 'item', cardX + itemW - 30, emptyY + 12, 18, 0.9);

        // 三段式说明行（纯静态信息，不虚构商品/数值承诺）
        const rows = [
          { dot: UI_THEME.gold, t: '免费福利', d: '每日 0 点重置，记得上线领取' },
          { dot: UI_THEME.sky, t: '星尘兑换', d: '积累星尘可兑换稀有养成物资' },
          { dot: UI_THEME.orange, t: '限时特惠', d: '不定期开放，以实际商品为准' },
        ];
        rows.forEach((row, i) => {
          const ry = emptyY + 44 + i * 48;
          // 色点
          ctx.beginPath();
          ctx.arc(cardX + 22, ry + 8, 5, 0, Math.PI * 2);
          ctx.fillStyle = row.dot;
          ctx.fill();
          // 标题 + 说明
          ctx.textAlign = 'left';
          ctx.fillStyle = NIGHT.body;
          ctx.font = 'bold 12px sans-serif';
          ctx.fillText(row.t, cardX + 36, ry);
          ctx.fillStyle = NIGHT.hint;
          ctx.font = '10px sans-serif';
          ctx.fillText(row.d, cardX + 36, ry + 18);
        });
        ctx.textBaseline = 'alphabetic';
      }
    }

    this._endScrollClip(ctx);
  }

  // ==================== 详情面板共享布局 ====================
  /**
   * 建筑详情/升级面板布局（与 _drawBuildingDetailPanel + Game._handleBuildingDetailTap 三方共享）
   * 比兵种面板矮（建筑无技能列表）
   */
  static buildingDetailPanelLayout(screenWidth, screenHeight) {
    const panelW = Math.min(screenWidth - 40, 340);
    // 2026-11-23 大图标重设计：面板 330→430，上部让出 176px 给图标主视觉+信息条
    const panelH = Math.min(screenHeight - 40, Math.min(Math.max(screenHeight * 0.46, 430), 470));
    const panelX = (screenWidth - panelW) / 2;
    const panelY = (screenHeight - panelH) / 2 - 16;
    const btnW = Math.min(180, panelW - 40);
    const btnH = 36;
    const btnX = panelX + (panelW - btnW) / 2;
    const btnY = panelY + panelH - btnH - 12;
    return { panelW, panelH, panelX, panelY, btnW, btnH, btnX, btnY };
  }

  /**
   * 招募（抽卡）主界面垂直布局（与 Game.handleGachaClick 共享）
   *
   * P34：各栏之间统一留 gap；概率一览整块居中；底部说明移到抽卡按钮上方
   */
  static gachaLayout(screenWidth, screenHeight) {
    const w = screenWidth;
    const h = screenHeight;

    // ---- 底部区域自下而上锚定，保证间隙固定、永不重叠 ----
    // P35：广告按钮必须让开左下角返回按钮（BACK_BTN 顶边 = h-51），
    // 否则全宽按钮会压在返回按钮上造成误触
    const backTop = h - BACK_BTN.bottom - BACK_BTN.h;
    const adBtnH = 38;
    const adBtnW = Math.min(280, w - 60);
    const adBtnX = (w - adBtnW) / 2;
    const adBtnY = backTop - 8 - adBtnH;     // 底边与返回按钮顶边留 8
    const discountY = adBtnY - 12;           // 十连优惠提示（按钮下方，与广告按钮间隔 12）
    const btnW = 130, btnH = 50;
    const btnY = discountY - 14 - btnH;      // 抽卡按钮底 与 优惠提示 间隔 14
    const singleX = w / 2 - btnW - 10;
    const multiX = w / 2 + 10;
    const noteY2 = btnY - 18;                // 底部说明第 2 行（按钮上方）
    const noteY1 = noteY2 - 16;              // 底部说明第 1 行

    // ---- 顶部区域自上而下排布 ----
    const titleY = 26;
    // 2026-11-21 栅格收口：收集卡顶 48→66，卡内字段同步下移保持相对关系。
    // 矮屏（h<680）空间紧张，下移量收窄到 6px 保证概率末行不压底部说明。
    const topShift = h >= 680 ? 18 : 6;
    const cardTopY = 48 + topShift;
    const ownedY = 64 + topShift;
    const progressW = Math.min(280, w - 60);
    const progressX = (w - progressW) / 2;
    const progressY = 76 + topShift;
    const pityTextY = 100 + topShift;
    const pityBarY = 110 + topShift;
    const rateTitleY = 144 + topShift;
    const rateStartY = 166 + topShift;

    // 概率行步长：按可用高度自适应，下限 16 保证不重叠
    const avail = (noteY1 - 16) - rateStartY;
    const rateStep = Math.max(16, Math.min(20, Math.floor(avail / 6)));

    // ---- 概率一览：整块（名称 | 进度条 | 百分比）居中 ----
    const labelW = 36, gapLB = 8, gapBP = 6, pctW = 32;
    const barW = Math.max(56, Math.min(96, w - 32 - labelW - gapLB - gapBP - pctW));
    const blockW = labelW + gapLB + barW + gapBP + pctW;
    const blockX = (w - blockW) / 2;
    const rateLabelRightX = blockX + labelW;
    const rateBarX = blockX + labelW + gapLB;
    const ratePctX = rateBarX + barW + gapBP;

    return {
      titleY, cardTopY, ownedY, progressX, progressY, progressW,
      pityTextY, pityBarY, rateTitleY, rateStartY, rateStep,
      rateBlockX: blockX, rateBlockW: blockW,
      rateLabelRightX, rateBarX, rateBarW: barW, ratePctX,
      noteY1, noteY2,
      btnW, btnH, btnY, singleX, multiX, discountY,
      adBtnX, adBtnY, adBtnW, adBtnH,
    };
  }

  /**
   * 兵种详情/升级面板布局（渲染与点击统一使用，防止命中区与绘制偏移）
   */
  static unitDetailPanelLayout(screenWidth, screenHeight) {
    // 2026-11-23 半身像放大版：去标题栏，面板 312×520 → 340×600，主视觉占更大面积
    const panelW = Math.min(screenWidth - 20, 340);
    const panelH = Math.min(screenHeight - 24, 600);
    return { panelW, panelH, panelX: (screenWidth - panelW) / 2, panelY: (screenHeight - panelH) / 2 };
  }

  /**
   * 兵种详情底部按钮几何（渲染与 Game._handleUnitDetailTap 共用单一真相源）
   * 已拥有：上阵(左) + 升级(右)；未拥有：整行「前往获取」。
   */
  static unitDetailActionLayout(screenWidth, screenHeight) {
    const { panelW, panelX, panelY, panelH } = RenderSystem.unitDetailPanelLayout(screenWidth, screenHeight);
    const btnH = 38;
    const btnY = panelY + panelH - 50;
    const btnGap = 10;
    const btnW = (panelW - 40 - btnGap) / 2;
    const deployBtnX = panelX + 20;
    return {
      btnH: btnH, btnY: btnY,
      deploy: { x: deployBtnX, y: btnY, w: btnW, h: btnH, r: 10 },
      upgrade: { x: deployBtnX + btnW + btnGap, y: btnY, w: btnW, h: btnH, r: 10 },
      goto: { x: deployBtnX, y: btnY, w: panelW - 40, h: btnH, r: 10 },
    };
  }

  /**
   * 羁绊详情面板布局（渲染与点击统一使用，防止命中区与绘制偏移）
   */
  static synergyDetailPanelLayout(screenWidth, screenHeight) {
    const panelW = Math.min(screenWidth - 20, 330);
    // 2026-11-23 大图标重设计：面板 400→480，上部让出 180px 给图标主视觉+信息条
    const panelH = Math.min(screenHeight - 40, Math.min(Math.max(screenHeight * 0.50, 480), 520));
    return { panelW, panelH, panelX: (screenWidth - panelW) / 2, panelY: (screenHeight - panelH) / 2 };
  }

  // ==================== 任务面板 ====================
  /**
   * 是否存在可领取的任务/成就项（complete && !claimed）。
   * 绘制与点击命中共用此判定：无可领取项时一键领取按钮隐藏，也不响应点击。
   */
  static hasClaimable(items) {
    return (items || []).some((it) => !!(it && it.complete && !it.claimed));
  }

  /**
   * 任务面板共享布局（渲染与点击统一使用，防止命中区与绘制偏移）
   * 返回: { itemW, itemH, dailyHeaderY, dailyRects[], weeklyHeaderY, weeklyRects[], seasonHeaderY, seasonRects[], claimAllRect }
   * 每个 rect: { id, x, y, w, h }；领取按钮区域 = { x+w-70, y+10, 60, 30 }
   */
  static questLayout(dailyQuests, weeklyQuests, seasonQuests, scrollY, screenWidth, screenHeight) {
    // 2026-11-21 边界缝隙收口：统一 SIDE=16 内容区，左右对称（旧值 x=20 + itemW≤340 右侧空 70px）
    const SIDE = 16;
    const itemW = screenWidth - SIDE * 2, itemH = QUEST_ITEM_H, gap = 6;
    // 起点 90：每日分类标题（y=90..104，图标 y=99..115）完整落在裁剪 topY=88 之后；
    // 旧值 68 会让标题被裁掉，只留下首行卡片。首行卡片随之 y=112，绘制/命中共用本布局。
    const dailyHeaderY = 90 - scrollY;
    let y = dailyHeaderY + 22; // "📋 每日任务" 标题占位
    const dailyRects = dailyQuests.map((q) => {
      const r = { id: q.id, x: SIDE, y, w: itemW, h: itemH };
      y += itemH + gap;
      return r;
    });
    y += 16; // 区块间隔
    const weeklyHeaderY = y;
    y += 22; // "📅 每周任务" 标题占位
    const weeklyRects = weeklyQuests.map((q) => {
      const r = { id: q.id, x: SIDE, y, w: itemW, h: itemH };
      y += itemH + gap;
      return r;
    });
    y += 16; // 区块间隔
    const seasonHeaderY = y;
    y += 22; // "🌟 赛季任务" 标题占位
    const seasonRects = seasonQuests.map((q) => {
      const r = { id: q.id, x: SIDE, y, w: itemW, h: itemH };
      y += itemH + gap;
      return r;
    });
    return {
      itemW, itemH,
      dailyHeaderY, dailyRects,
      weeklyHeaderY, weeklyRects,
      seasonHeaderY, seasonRects,
      claimAllRect: RenderSystem.claimAllButtonLayout(screenWidth, screenHeight),
    };
  }

  /** 滚动列表可见区底边：与 _beginScrollClip 同源（返回按钮顶部再留 8px） */
  static scrollClipBottom(screenHeight) {
    return screenHeight - BACK_BTN.bottom - BACK_BTN.h - SCROLL_BOTTOM_GAP;
  }

  /** 任务列表滚动上界：最后一张卡片底边刚好贴到可视区底，再滚只会露空白 */
  static questMaxScroll(dailyQuests, weeklyQuests, seasonQuests, screenWidth, screenHeight) {
    const L = RenderSystem.questLayout(dailyQuests || [], weeklyQuests || [], seasonQuests || [], 0, screenWidth, screenHeight);
    const rects = [...L.dailyRects, ...L.weeklyRects, ...L.seasonRects];
    if (!rects.length) return 0;
    const contentBottom = Math.max(...rects.map((r) => r.y + r.h));
    return Math.max(0, contentBottom - RenderSystem.scrollClipBottom(screenHeight));
  }

  /**
   * 成就面板共享布局（渲染与点击统一使用）
   * 返回: { itemW, itemH, headerY, rects[], claimAllRect }
   */
  static achievementLayout(achievements, scrollY, screenWidth, screenHeight) {
    // 与任务屏同口径：SIDE=16 内容区左右对称（旧值 x=20 + itemW≤340 右侧空 70px）
    const SIDE = 16;
    const itemW = screenWidth - SIDE * 2, itemH = QUEST_ITEM_H, gap = 6;
    // 起点 68：与任务屏一致，首行 y=90 ≥ 裁剪 topY=88（P7 修复）
    const headerY = 68 - scrollY;
    let y = headerY + 22; // "🏆 成就" 标题占位
    const rects = achievements.map((a) => {
      const r = { id: a.id, x: SIDE, y, w: itemW, h: itemH };
      y += itemH + gap;
      return r;
    });
    return {
      itemW, itemH, headerY, rects,
      claimAllRect: RenderSystem.claimAllButtonLayout(screenWidth, screenHeight),
    };
  }

  /** 成就列表滚动上界：口径与任务列表一致（最后一张卡片贴可视区底） */
  static achievementMaxScroll(achievements, screenWidth, screenHeight) {
    const L = RenderSystem.achievementLayout(achievements || [], 0, screenWidth, screenHeight);
    if (!L.rects.length) return 0;
    const contentBottom = Math.max(...L.rects.map((r) => r.y + r.h));
    return Math.max(0, contentBottom - RenderSystem.scrollClipBottom(screenHeight));
  }

  /**
   * 绘制一键领取按钮（任务/成就界面共用）
   */
  _drawClaimAllButton(ctx, rect) {
    // 一键领取：明黄主按钮（几何 rect 由 layout 给出，与 Game 命中同源，不动）
    this._cardBg({ x: rect.x, y: rect.y, w: rect.w, h: rect.h, r: 10 }, {
      tint: UI_THEME.gold, border: UI_THEME.goldDeep, flat: true,
    });
    ctx.fillStyle = UI_THEME.ink;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('一键领取', rect.x + rect.w / 2, rect.y + rect.h / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  /**
   * 绘制单个任务/成就条目（每日/每周/赛季/成就共用）
   * @param {number} x 卡片左边缘，来自共享 layout rect，与 Game 命中同源
   * @param {string} accent 主题色（边框/领取按钮）
   */
  _drawQuestItem(ctx, item, x, y, itemW, itemH, accent) {
    // 任务/成就条目：夜色卡 + 浅色三级文字；可领取态左侧亮条。
    // 行几何（x/y/itemW/itemH）与领取按钮（右下 60×30）均与 Game 命中同源，绝不改动。
    const canClaim = item.complete && !item.claimed;
    this._cardBg({ x, y, w: itemW, h: itemH, r: 10 }, {
      tintGradient: item.claimed ? NIGHT.cardSoft : NIGHT.card,
      tint: NIGHT.solid,
      border: canClaim ? accent : NIGHT.borderDim,
      edge: canClaim ? accent : null,
      edgeSide: 'left',
    });

    ctx.fillStyle = item.claimed ? NIGHT.hint : NIGHT.title;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    // 用 top 基线让 12px 描述从卡片上沿 +9 开始（原 +6 太贴边），均匀留白约 9px
    this._fitText(String(item.desc || ''), x + 8, y + 9, itemW - 84, 12, 'left', 'top');

    // 进度：与描述底（约 y+21）间隔约 9px
    ctx.fillStyle = NIGHT.body;
    ctx.font = '10px sans-serif';
    ctx.fillText(`进度: ${Math.min(item.progress, item.target)}/${item.target}`, x + 8, y + 30);

    // 奖励（贴图 + 数字）：中心 +55，图标上沿约 y+49.5，与进度底约 y+40 间隔约 9px
    this._drawCurrencyRun(Object.entries(item.reward || {}), x + 8, y + 55, {
      fontSize: 10, iconSize: 11, color: UI_THEME.gold,
    });

    // 领取按钮 / 已领（几何不变，领取 CTA 与布阵主按钮同为明黄底 + 深棕字）
    if (canClaim) {
      this._cardBg({ x: x + itemW - 70, y: y + 10, w: 60, h: 30, r: 8 }, {
        tint: UI_THEME.gold, border: accent, flat: true,
      });
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('领取', x + itemW - 40, y + 25);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    } else if (item.claimed) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓ 已领', x + itemW - 40, y + 25);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }
  }

  drawQuest(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 背景：接入统一夜景舞台底（P7，去占位水印）
    this._screenBg();
    const qp = gameState.profile || {};
    const qLeftLimit = RenderSystem.headerLeftLimit(
      [qp.gold, qp.diamond, qp.stardust], w);
    this._screenHeader('任务', { cy: 25, accent: '#06B6D4', leftLimit: qLeftLimit });

    const layout = RenderSystem.questLayout(
      gameState.dailyQuests || [], gameState.weeklyQuests || [], gameState.seasonQuests || [],
      gameState.metaScrollY || 0, w, h
    );
    const { itemW, itemH } = layout;

    // 裁剪：任务列表只在返回按钮以上区域显示
    this._beginScrollClip(ctx, w, h, 88);

    // 每日任务（分类标题在夜景底上：正式图标 + ON_DARK 浅色文字，几何不变）
    const drawCatTitle = (iconName, label, y, color) => {
      this._artIcon(ART_PREFIXES.quest, iconName, 27, y + 9, 16, 0.95);
      ctx.fillStyle = color;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(label, 40, y);
    };
    drawCatTitle('daily', '每日任务', layout.dailyHeaderY, '#67E8F9');

    (gameState.dailyQuests || []).forEach((q, i) => {
      const { x, y } = layout.dailyRects[i];
      if (y + itemH < 0 || y > h) return;
      this._drawQuestItem(ctx, q, x, y, itemW, itemH, '#06b6d4');
    });

    // 每周任务
    drawCatTitle('weekly', '每周任务', layout.weeklyHeaderY, ON_DARK.green);

    (gameState.weeklyQuests || []).forEach((q, i) => {
      const { x, y } = layout.weeklyRects[i];
      if (y + itemH < 0 || y > h) return;
      this._drawQuestItem(ctx, q, x, y, itemW, itemH, '#10b981');
    });

    // 赛季任务
    drawCatTitle('season', '赛季任务', layout.seasonHeaderY, '#DDD6FE');

    (gameState.seasonQuests || []).forEach((q, i) => {
      const { x, y } = layout.seasonRects[i];
      if (y + itemH < 0 || y > h) return;
      this._drawQuestItem(ctx, q, x, y, itemW, itemH, '#a78bfa');
    });

    this._endScrollClip(ctx);

    // 一键领取悬浮在右下角：绘制必须晚于滚动裁剪，否则会被 bottom clip 切掉。
    // 无可领取项时整体隐藏；几何与 Game.handleQuestClick 命中共用同一 layout.claimAllRect。
    const hasClaimable = RenderSystem.hasClaimable(gameState.dailyQuests) ||
      RenderSystem.hasClaimable(gameState.weeklyQuests) ||
      RenderSystem.hasClaimable(gameState.seasonQuests);
    if (hasClaimable) this._drawClaimAllButton(ctx, layout.claimAllRect);
  }

  // ==================== 成就面板 ====================
  drawAchievement(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 背景：接入统一夜景舞台底（P7，去占位水印）
    this._screenBg();
    const ap = gameState.profile || {};
    const aLeftLimit = RenderSystem.headerLeftLimit(
      [ap.gold, ap.diamond, ap.stardust], w);
    this._screenHeader('成就', { cy: 25, accent: UI_THEME.gold, leftLimit: aLeftLimit });

    const layout = RenderSystem.achievementLayout(
      gameState.achievements || [], gameState.metaScrollY || 0, w, h
    );
    const { itemW, itemH } = layout;

    // 一键领取改到右下角悬浮，绘制在列表之后（见本方法末尾）

    // 裁剪：成就列表只在返回按钮以上区域显示
    this._beginScrollClip(ctx, w, h, 88);

    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('成就', 20, layout.headerY);

    (gameState.achievements || []).forEach((a, i) => {
      const { x, y } = layout.rects[i];
      if (y + itemH < 0 || y > h) return;
      this._drawQuestItem(ctx, a, x, y, itemW, itemH, '#f59e0b');
    });

    this._endScrollClip(ctx);

    // 一键领取悬浮在右下角：绘制必须晚于滚动裁剪，命中与 Game 共用同一 rect。
    // 无可领取成就时整体隐藏。
    if (RenderSystem.hasClaimable(gameState.achievements)) {
      this._drawClaimAllButton(ctx, layout.claimAllRect);
    }
  }

  // ==================== 通行证面板 ====================
  drawBattlePass(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const status = gameState.battlePassStatus || {};
    const rewards = gameState.battlePassRewards || [];

    // 背景：接入统一夜景舞台底（P6，去占位水印）
    this._screenBg();
    const bp = gameState.profile || {};
    const bpLeftLimit = RenderSystem.headerLeftLimit(
      [bp.gold, bp.diamond, bp.stardust], w);
    this._screenHeader('通行证', { cy: 25, accent: '#EC4899', leftLimit: bpLeftLimit });

    // 赛季卡：标题 + Lv 胶囊 + EXP 进度条
    this._statStrip({ x: 16, y: 52, w: w - 32 - 8, h: 48 }, {
      title: status.seasonName || '赛季',
      level: `Lv${status.level || 0}/${status.maxLevel || 50}`,
      ratio: (status.exp || 0) / (status.expPerLevel || 100),
      ratioText: `EXP ${status.exp || 0}/${status.expPerLevel || 100}${status.premium ? ' · 高级' : ''}`,
      color: '#EC4899',
    });

    // 奖励列表
    const rowH = 50, rowGap = 4;
    const startY = 115 - (gameState.metaScrollY || 0);
    const colFreeX = 40, colPremX = 180;
    const cellW = 120;

    // 裁剪：奖励列表只在状态/进度条以下区域显示
    this._beginScrollClip(ctx, w, h, 100);

    ctx.textAlign = 'center';
    // 列头在夜景底上（不在云白格内），用 ON_DARK 浅色保证对比
    ctx.textBaseline = 'top';
    ctx.font = 'bold 10px sans-serif';
    // 列头下移到赛季卡（底 100）下方，避免浅色字压在白卡下沿发虚
    ctx.fillStyle = '#22D3EE';
    ctx.fillText('免费轨道', colFreeX + cellW / 2, startY - 10);
    ctx.fillStyle = UI_THEME.gold;
    ctx.fillText('高级轨道', colPremX + cellW / 2, startY - 10);

    for (let i = 0; i < rewards.length; i++) {
      const r = rewards[i];
      const ry = startY + i * (rowH + rowGap);
      if (ry + rowH < 100 || ry > h) continue;

      // 等级标签：右对齐避免被左缘裁切；夜景底上用 ON_DARK 浅色
      ctx.fillStyle = r.unlocked ? '#F472B6' : ON_DARK.hint;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`Lv${r.level}`, 35, ry + 18);

      // 免费轨道
      if (r.free) {
        this._drawRewardCell(ctx, colFreeX, ry, cellW, rowH, r.free, '#06b6d4');
      }

      // 高级轨道
      if (r.premium) {
        this._drawRewardCell(ctx, colPremX, ry, cellW, rowH, r.premium, '#fbbf24', !status.premium);
      }
    }

    this._endScrollClip(ctx);

    // 一键领取悬浮右下角：与任务/成就共用几何和皮肤，绘制必须晚于滚动裁剪。
    // 保持通行证原有「始终可见」行为；命中与 Game.handleBattlePassClick 共用同一 rect。
    this._drawClaimAllButton(ctx, RenderSystem.claimAllButtonLayout(w, h));
  }

  _drawRewardCell(ctx, x, y, w, h, reward, color, locked) {
    // 奖励格 4 态：云白卡语言 + 深色文字；四态语义靠描边/顶条/弱面区分。
    // 几何（x/y/w/h）与 Game 领取命中同源，绝不改动。
    const claimable = !!reward.claimable;
    this._cardBg({ x, y, w, h, r: 8 }, {
      tintGradient: claimable ? NIGHT.card : NIGHT.cardSoft,
      tint: NIGHT.solid,
      border: claimable ? color : (reward.claimed ? NIGHT.borderDim : NIGHT.border),
      edge: claimable ? color : null,
      edgeSide: 'top',
      flat: true,
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '10px sans-serif';
    if (locked) {
      ctx.fillStyle = NIGHT.hint;
      ctx.fillText('需高级', x + w / 2, y + h / 2);
      return;
    }
    if (reward.claimed) {
      ctx.fillStyle = NIGHT.hint;
      ctx.fillText('✓ 已领取', x + w / 2, y + h / 2);
      return;
    }

    this._drawCurrencyRun(Object.entries(reward.reward || {}), x + w / 2, y + h / 2, {
      align: 'center', fontSize: 10, iconSize: 11,
      bold: !!claimable, color: claimable ? NIGHT.title : NIGHT.body,
    });
  }

  // ==================== 排行榜面板（Phase 5） ====================
  drawLeaderboard(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 背景：接入统一夜景舞台底（P8，去占位水印）
    this._screenBg();
    const lp = gameState.profile || {};
    const lbLeftLimit = RenderSystem.headerLeftLimit(
      [lp.gold, lp.diamond, lp.stardust], w);
    this._screenHeader('排行榜', { cy: 25, accent: UI_THEME.gold, leftLimit: lbLeftLimit });

    // 榜单标签（与 handleLeaderboardClick 命中框一致；tabW/tabH/tabGap/tabY/tabStartX 几何不动）
    const boards = gameState.leaderboardBoards || [];
    const tabCount = Math.min(boards.length, 4);
    const tabW = 80, tabH = SUBPAGE_TAB_H, tabGap = 8;
    const tabStartX = (w - (tabCount * tabW + (tabCount - 1) * tabGap)) / 2;
    // 2026-11-25：榜单页签与商店/科技统一放底部
    const tabY = subpageTabY(h);
    for (let i = 0; i < tabCount; i++) {
      const x = tabStartX + i * (tabW + tabGap);
      const active = gameState.leaderboardTab === i;
      this._cardBg({ x, y: tabY, w: tabW, h: tabH, r: 9 }, {
        tintGradient: active ? ['rgba(78,66,36,0.96)', 'rgba(40,34,20,0.97)'] : NIGHT.cardSoft,
        tint: active ? 'rgba(40,34,20,0.97)' : NIGHT.solid,
        border: active ? UI_THEME.gold : NIGHT.borderDim,
        edge: active ? UI_THEME.gold : null,
        edgeSide: 'top',
        flat: true,
      });
      ctx.fillStyle = active ? UI_THEME.gold : NIGHT.hint;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(boards[i].label, x + tabW / 2, tabY + tabH / 2);
    }

    // 榜单数据
    const data = gameState.leaderboardData;
    if (!data || data.entries.length === 0) {
      ctx.fillStyle = ON_DARK.hint;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('暂无数据', w / 2, h / 2);
      return;
    }

    const metric = data.board.metric;
    const unit = data.board.unit;
    // 2026-11-21：原 100 使首行卡片顶(90)被页签底(102)压住；改为页签底+12 gutter 的行中心
    const listStartY = LEADERBOARD_LIST_Y;
    const rowH = LEADERBOARD_ROW_H;

    ctx.font = '12px sans-serif';
    for (let i = 0; i < data.entries.length; i++) {
      const e = data.entries[i];
      const y = listStartY + i * rowH;
      // 末行卡片底不进入底部分页按钮区域
      if (y + rowH / 2 > subpageClipBottom(h)) break;

      // 榜单行：夜色卡 + 浅色文字；前三名用正式奖牌资源图标，自己行明黄竖条
      const medalKey = i === 0 ? 'gold' : (i === 1 ? 'silver' : (i === 2 ? 'bronze' : null));
      const medalFill = i === 0 ? '#FFD23F' : (i === 1 ? '#C0C8D0' : (i === 2 ? '#D9884A' : null));
      const rankColor = i < 3 ? '#5A3E00' : NIGHT.body;
      this._cardBg({ x: 16, y: y - rowH / 2 + 1, w: w - 32, h: rowH - 2, r: 8 }, {
        tintGradient: e.isPlayer ? ['rgba(78,66,36,0.96)', 'rgba(40,34,20,0.97)'] : NIGHT.cardSoft,
        tint: e.isPlayer ? 'rgba(40,34,20,0.97)' : NIGHT.solid,
        border: e.isPlayer ? UI_THEME.gold : NIGHT.borderDim,
        edge: e.isPlayer ? UI_THEME.gold : null,
        edgeSide: 'left',
        flat: true,
      });
      // 名次：前三名替换为正式 medal_* 资源图标（程序化金银铜圆章仅作未加载兜底）
      let medalArt = false;
      if (medalKey) {
        medalArt = this._artIcon(ART_PREFIXES.medal, medalKey, 33, y, 22, 1);
      }
      if (medalArt) {
        // 图标本身不带数字，右下角补 9px 角标，金银铜底上都能读出名次
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const badgeX = 43, badgeY = y + 7;
        if (typeof ctx.strokeText === 'function') {
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(18,28,46,0.9)';
          ctx.strokeText(String(i + 1), badgeX, badgeY);
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(String(i + 1), badgeX, badgeY);
      } else {
        if (medalFill) {
          const mc = 26, mx = 20, my = y - mc / 2;
          if (typeof ctx.arc === 'function') {
            ctx.save();
            ctx.beginPath();
            ctx.arc(mx + mc / 2, y, mc / 2, 0, Math.PI * 2);
            ctx.fillStyle = medalFill;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.restore();
          } else {
            ctx.fillStyle = medalFill;
            ctx.fillRect(mx, my, mc, mc);
          }
        }
        ctx.fillStyle = rankColor;
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${i + 1}`, 28, y);
      }
      // 名字
      ctx.fillStyle = e.isPlayer ? UI_THEME.gold : NIGHT.title;
      ctx.font = e.isPlayer ? 'bold 12px sans-serif' : '12px sans-serif';
      this._fitText(e.isPlayer ? e.name + '（你）' : e.name, 55, y, w - 55 - 90, 12);
      // 数值
      ctx.fillStyle = e.isPlayer ? UI_THEME.gold : '#7FC9EC';
      ctx.textAlign = 'right';
      ctx.fillText(String(e[metric]) + unit, w - 28, y);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
    }

      // 玩家排名提示：吸底金色夜胶囊
      if (data.playerRank > 0) {
      // 胶囊放到返回按钮右侧，避开左下角返回（16..96）：窄屏下也绝不与返回重叠。
      // 2026-11-25：页签下移到底部后，胶囊改与返回按钮同一行（原 h-66 会压住页签下缘 7px）。
      const backRight = 16 + 80;
      const tipW = Math.min(240, w - backRight - 24);
      const tipX = backRight + 8 + (w - backRight - 8 - tipW) / 2;
      const tipY = h - BACK_BTN.bottom - 34;
      this._cardBg({ x: tipX, y: tipY, w: tipW, h: 34, r: 17 }, {
        tintGradient: ['rgba(78,66,36,0.96)', 'rgba(40,34,20,0.97)'],
        tint: 'rgba(40,34,20,0.97)', border: UI_THEME.gold, flat: true,
      });
      ctx.fillStyle = UI_THEME.gold;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`你的排名: 第${data.playerRank}名`, tipX + tipW / 2, tipY + 17);
      ctx.textBaseline = 'alphabetic';
    }

    // 底部说明：移到分页按钮上方（列表末行与页签之间的空隙），避免与下移后的排名胶囊争用底行
    ctx.fillStyle = ON_DARK.hint;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('微信好友排行榜将在小游戏版接入', w / 2, subpageTabY(h) - 12);
  }

  // ==================== 抽卡面板 ====================
  drawGacha(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const info = gameState.gachaInfo;
    const results = gameState.gachaResults;
    const revealIdx = gameState.gachaRevealIdx || 0;

    // === 如果有抽卡结果，展示结果覆盖层（底图仍走统一骨架，避免暗底闪烁）===
    if (results && results.length > 0) {
      this._screenBg();
      this._drawGachaResult(gameState, results, revealIdx);
      return;
    }

    // === 抽卡主界面 ===
    // P34：统一走 RenderSystem.gachaLayout（与 Game.handleGachaClick 命中框同源）
    const L = RenderSystem.gachaLayout(w, h);

    // 背景 / 标题：晴空乐园统一骨架
    this._screenBg();
    const gProfile = gameState.profile || {};
    const gachaLeftLimit = RenderSystem.headerLeftLimit(
      [gProfile.gold, gProfile.diamond, gProfile.stardust], w);
    this._screenHeader('兵种招募', { cy: L.titleY, accent: '#A855F7', leftLimit: gachaLeftLimit });

    if (!info) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px sans-serif';
      ctx.fillText('加载中...', w / 2, h / 2);
      return;
    }

    // 资源（💰⭐）已由统一顶部资源栏显示（renderScreen 尾部叠加）

    // === 收集 / 保底卡 ===
    const pityProgress = info.pityCount / info.pityThreshold;
    // 2026-11-21 栅格收口：收集卡顶 48→66（内容区顶 72 上方给标题留呼吸位，不再压资源栏带）
    const collectCard = { x: 16, y: L.cardTopY, w: w - 32, h: 70, r: 14 };
    this._cardBg(collectCard, { tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border });

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('图鉴收集', 24, L.ownedY + 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#A855F7';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`${info.ownedUnits}/${info.totalUnits}`, w - 24, L.ownedY + 2);

    // 收集进度条
    ctx.fillStyle = 'rgba(90,130,175,0.30)';
    ctx.fillRect(L.progressX, L.progressY, L.progressW, 6);
    const progress = info.totalUnits > 0 ? info.ownedUnits / info.totalUnits : 0;
    ctx.fillStyle = '#A855F7';
    ctx.fillRect(L.progressX, L.progressY, L.progressW * progress, 6);

    // 保底计数
    ctx.textAlign = 'center';
    ctx.fillStyle = NIGHT.body;
    ctx.font = '10px sans-serif';
    ctx.fillText(`保底进度 ${info.pityCount}/${info.pityThreshold} · 必出史诗+`, w / 2, L.pityTextY + 2);

    // 保底进度条
    ctx.fillStyle = 'rgba(90,130,175,0.30)';
    ctx.fillRect(L.progressX, L.pityBarY, L.progressW, 4);
    ctx.fillStyle = pityProgress >= 0.8 ? UI_THEME.orange : '#A855F7';
    ctx.fillRect(L.progressX, L.pityBarY, L.progressW * Math.min(1, pityProgress), 4);

    // === 概率卡（整块居中：名称 | 概率条 | 百分比）===
    const qualityNames = { 1: '普通', 2: '精良', 3: '稀有', 4: '史诗', 5: '传说', 6: '神话' };
    const qualityColors = { 1: '#9CA3AF', 2: '#22C55E', 3: '#3B82F6', 4: '#A855F7', 5: '#F97316', 6: '#EF4444' };
    const rateCardTop = L.rateTitleY - 14;
    const rateCardBottom = L.rateStartY + (info.rates.length - 1) * L.rateStep + 16;
    // 2026-11-24 轮廓修复：去掉左侧 3px 紫色 edge 竖条——直线条无法贴合 r=14 圆角，
    // 上下两端会露出方角尾巴且与浅蓝弧线错位（实拍放大可见）。与「图鉴收集」卡统一为
    // 纯夜色圆角边框；招募主题紫保留在标题 accent，不丢品牌识别。
    this._cardBg({ x: 12, y: rateCardTop, w: w - 24, h: rateCardBottom - rateCardTop, r: 14 }, {
      tintGradient: NIGHT.card, tint: NIGHT.solid, border: NIGHT.border,
    });
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('概率一览', 24, L.rateTitleY);

    for (let i = 0; i < info.rates.length; i++) {
      const r = info.rates[i];
      const ry = L.rateStartY + i * L.rateStep;
      ctx.fillStyle = qualityColors[r.quality];
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(qualityNames[r.quality], L.rateLabelRightX, ry);
      // 概率条
      ctx.fillStyle = 'rgba(90,130,175,0.30)';
      ctx.fillRect(L.rateBarX, ry - 4, L.rateBarW, 8);
      ctx.fillStyle = qualityColors[r.quality];
      ctx.fillRect(L.rateBarX, ry - 4, L.rateBarW * r.rate, 8);
      ctx.fillStyle = NIGHT.body;
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText((r.rate * 100).toFixed(0) + '%', L.ratePctX, ry);
    }

    // === 召唤法阵：占位期用代码绘制（正式 BG-02 光柱素材到位后可淡出）===
    {
      const circleTop = rateCardBottom + 8;
      const circleBottom = L.noteY1 - 22;
      // 矮屏（320×568）概率卡底到说明文字只有 ~79px：阈值放到 40、半径下限 18，
      // 让矮屏也能落一个小法阵，否则整段中区空成一片纯渐变。半径上限由可用高度决定，
      // 保证圆环不会压到下方说明文字。
      if (circleBottom - circleTop > 40) {
        const cy = (circleTop + circleBottom) / 2;
        const r = Math.max(18, Math.min(132, (circleBottom - circleTop) / 2 - 4, w * 0.34));
        this._drawSummonCircle(w / 2, cy, r);
      }
    }

    // === 底部说明（P34：移到单抽/十连按钮上方居中）===
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ON_DARK.hint;
    ctx.font = '10px sans-serif';
    ctx.fillText('重复兵种将转化为招募进度 + 星尘', w / 2, L.noteY1);
    ctx.fillText('保底：每 10 抽必出史诗品质以上兵种', w / 2, L.noteY2);
    ctx.textBaseline = 'alphabetic';

    // === 抽卡按钮 ===
    // 2026-11-24 夜色统一：单抽为夜色次按钮（天蓝描边），十连仍是明黄→橙主 CTA。
    const canSingle = info.gold >= info.singleCost;
    this._cardBg({ x: L.singleX, y: L.btnY, w: L.btnW, h: L.btnH, r: 13 }, {
      tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
      border: canSingle ? 'rgba(125,211,252,0.62)' : NIGHT.borderDim, flat: true,
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = canSingle ? NIGHT.title : NIGHT.hint;
    ctx.font = 'bold 14px sans-serif';
    // 以旧单抽表现统一两按钮内部锚点：文案 +17、金币 +36（相对按钮顶部）
    ctx.fillText('单抽 ×1', L.singleX + L.btnW / 2, L.btnY + 17);
    // 消耗数量始终显示：金币不足时也要让玩家看到单抽需要多少。
    // 不足态用浅蓝灰提示色（暗底可读），充足态用金色强调可支付。
    this._drawCurrencyRun([['gold', info.singleCost]], L.singleX + L.btnW / 2, L.btnY + 36, {
      align: 'center', plus: false, iconSize: 11, fontSize: 12,
      color: canSingle ? UI_THEME.gold : NIGHT.hint,
    });

    const canMulti = info.gold >= info.multiCost;
    // 十连文案沿用旧单抽锚点 +17 与字号 14px：两按钮文案同线同号，金色主 CTA 只靠底色区分层级
    this._primaryButton(
      { x: L.multiX, y: L.btnY, w: L.btnW, h: L.btnH, r: 13 },
      '十连 ×10',
      { disabled: !canMulti, labelY: 17, labelFontSize: 14 }
    );
    // 消耗数量始终显示（与单抽一致）：禁用态也要告诉玩家「十连需要多少」。
    // 充足态深棕字配明黄底；不足态按钮变暗，改浅蓝灰字保证可读。
    // 金币行 +36 与单抽完全同锚点；14px 文案底约 +24，与 11px 金币图标不重叠
    this._drawCurrencyRun([['gold', info.multiCost]], L.multiX + L.btnW / 2, L.btnY + 36, {
      align: 'center', plus: false, iconSize: 11, fontSize: 12,
      color: canMulti ? '#4A2A00' : NIGHT.hint,
    });

    // 十连优惠提示（按钮下方，与广告按钮保持间隙）
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('9 折优惠 · 保底史诗+', L.multiX + L.btnW / 2, L.discountY);

    // === 激励视频：看广告免费抽 ===
    // 全宽按钮（w-60），仅当 profile.dailyAdWatched 还有配额时启用
    const adCan = info.adsFreeDrawAvailable;
    const adWatched = info.adsFreeDrawWatched || 0;
    const adLimit = info.adsFreeDrawLimit || 1;

    this._cardBg({ x: L.adBtnX, y: L.adBtnY, w: L.adBtnW, h: L.adBtnH, r: 12 }, {
      tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
      border: adCan ? 'rgba(167,139,250,0.62)' : NIGHT.borderDim, flat: true,
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = adCan ? '#C4B5FD' : NIGHT.hint;
    ctx.font = 'bold 13px sans-serif';
    const adLabel = adCan ? '看广告免费抽 ×1' : `今日已用完 (${adWatched}/${adLimit})`;
    const adCy = L.adBtnY + L.adBtnH / 2 - 6;
    if (!this._artIcon(ART_PREFIXES.state, 'ad', L.adBtnX + 30, adCy, 16, adCan ? 1 : 0.5)) {
      ctx.fillText('▶', L.adBtnX + 30, adCy + 1);
    }
    ctx.fillText(adLabel, L.adBtnX + L.adBtnW / 2 + 12, adCy);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '9px sans-serif';
    ctx.fillText(adCan ? '观看完整视频可获得一次免费单抽' : '明天再来', L.adBtnX + L.adBtnW / 2, L.adBtnY + L.adBtnH - 9);
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 召唤法阵：纯代码绘制的占位主视觉（同心阵 + 旋转符文圈 + 呼吸光晕）。
   * 不使用占位图，避免水印；BG-02 光柱素材正式到位后可由画面自然压过。
   * @param {number} cx @param {number} cy @param {number} r
   */
  _drawSummonCircle(cx, cy, r) {
    const { ctx } = this;
    const t = Date.now() / 1000;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);

    // 呼吸光晕
    if (typeof ctx.createRadialGradient === 'function') {
      const glow = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.35);
      glow.addColorStop(0, `rgba(168,85,247,${0.16 + pulse * 0.06})`);
      glow.addColorStop(0.55, 'rgba(124,58,237,0.10)');
      glow.addColorStop(1, 'rgba(124,58,237,0)');
      ctx.fillStyle = glow;
      if (typeof ctx.arc === 'function') {
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(cx - r * 1.35, cy - r * 1.35, r * 2.7, r * 2.7);
      }
    }

    // 外圈：细描边
    ctx.strokeStyle = 'rgba(168,85,247,0.45)';
    ctx.lineWidth = 2;
    if (typeof ctx.arc === 'function') {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 内圈：虚线旋转（用短弧段模拟，兼容无 setLineDash 的基础库）
    const segs = 12;
    const rot = t * 0.35;
    ctx.strokeStyle = 'rgba(124,58,237,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < segs; i++) {
      const a0 = rot + (i * Math.PI * 2) / segs;
      const a1 = a0 + (Math.PI * 2) / segs * 0.55;
      if (typeof ctx.arc !== 'function') break;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.82, a0, a1);
      ctx.stroke();
    }

    // 外环光点：6 个绕行法球（旋转方向与外圈反向，制造层次）
    for (let i = 0; i < 6; i++) {
      const a = -rot * 1.6 + (i * Math.PI * 2) / 6;
      const ox = cx + Math.cos(a) * r * 0.66;
      const oy = cy + Math.sin(a) * r * 0.66;
      if (typeof ctx.arc !== 'function') break;
      ctx.beginPath();
      ctx.arc(ox, oy, 2.6 + pulse * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(196,132,252,${0.55 + pulse * 0.35})`;
      ctx.fill();
    }

    // 中心徽记：六边形（与地块语言一致）+ 中心星芒
    const hr = r * 0.34;
    // 中心水晶：云白实底 + 紫色内外双描边。半透白在蓝底上会混成灰块，看不出是水晶
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.strokeStyle = 'rgba(168,85,247,0.55)';
    ctx.lineWidth = 5;
    if (typeof ctx.beginPath === 'function') {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        const px = cx + Math.cos(a) * hr;
        const py = cy + Math.sin(a) * hr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 内描边：让水晶边缘从柔光里“立”起来
      ctx.strokeStyle = 'rgba(124,58,237,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(124,58,237,${0.75 + pulse * 0.25})`;
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦', cx, cy + 1);
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 绘制抽卡结果展示
   */
  _drawGachaResult(gameState, results, revealIdx) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 全屏遮罩：海军蓝半透明，比纯黑更贴晴空乐园的冷色调
    ctx.fillStyle = 'rgba(6,14,28,0.72)';
    ctx.fillRect(0, 0, w, h);

    const qualityColors = { 1: '#9ca3af', 2: '#22c55e', 3: '#3b82f6', 4: '#a855f7', 5: '#f97316', 6: '#ef4444' };
    const qualityNames = { 1: '普通', 2: '精良', 3: '稀有', 4: '史诗', 5: '传说', 6: '神话' };
    const qualityGlow = { 1: 'rgba(156,163,175,0.3)', 2: 'rgba(34,197,94,0.4)', 3: 'rgba(59,130,246,0.5)', 4: 'rgba(168,85,247,0.6)', 5: 'rgba(249,115,22,0.7)', 6: 'rgba(239,68,68,0.8)' };

    const isLast = revealIdx >= results.length - 1;
    const current = results[revealIdx];
    if (!current) return;

    const cardW = 180, cardH = 240;
    const cardX = (w - cardW) / 2;
    const cardY = (h - cardH) / 2 - 20;
    // 品质光晕/十连指示器/摘要底板：占位素材自带边框与文案，压在结果卡四周会形成脏框，
    // 故抽卡演出统一先走代码绘制（径向光晕 + 圆点指示），BG-02 演出素材到位后再接回来。
    const color = qualityColors[current.quality] || '#9ca3af';
    const glow = qualityGlow[current.quality] || 'rgba(156,163,175,0.3)';

    // 光晕背景
    const glowGrad = ctx.createRadialGradient(w / 2, cardY + cardH / 2, 30, w / 2, cardY + cardH / 2, 200);
    glowGrad.addColorStop(0, glow);
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, w, h);

    // 结果卡：2026-11-24 夜色统一——布阵同款深靛蓝渐变 + 品质色整卡边框
    this._cardBg({ x: cardX, y: cardY, w: cardW, h: cardH, r: 16 }, {
      tintGradient: NIGHT.card, tint: NIGHT.solid,
      border: color,
      edge: color,
      edgeSide: 'top',
      flat: true,
    });

    // 品质光带（顶部）
    const topGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
    topGrad.addColorStop(0, 'transparent');
    topGrad.addColorStop(0.5, color);
    topGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = topGrad;
    ctx.fillRect(cardX, cardY, cardW, 4);

    // 品质标签
    ctx.fillStyle = color;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(qualityNames[current.quality] || '', w / 2, cardY + 18);

    // 兵种主立绘（大）：与布阵/图鉴同源，emoji 仅在贴图缺失时兜底
    const resultArt = getUnitArtIndex(current.unitId);
    let resultArtDrawn = false;
    if (resultArt >= 1 && resultArt <= 40) {
      resultArtDrawn = this._artUnit(resultArt, cardX + 28, cardY + 26, cardW - 56, 118, false, {
        fit: 'contain', alpha: current.isNew ? 1 : 0.68,
      });
    }
    if (!resultArtDrawn) {
      ctx.fillStyle = current.isNew ? color : '#64748b';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(current.icon || '?', w / 2, cardY + 80);
    }

    // 兵种名称
    ctx.fillStyle = current.isNew ? NIGHT.title : NIGHT.hint;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(current.name, w / 2, cardY + 140);

    // 新获得 / 重复（emoji 换正式状态图标，无贴图时退化为纯符号）
    if (current.isNew) {
      const badgeX = w / 2 - 46;
      ctx.fillStyle = ON_DARK.green;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (!this._artIcon(ART_PREFIXES.state, 'skill', badgeX, cardY + 165, 13, 1)) {
        ctx.fillText('✦', badgeX, cardY + 165);
      }
      ctx.fillText('新兵种解锁！', w / 2 + 8, cardY + 165);
    } else {
      // 重复转化奖励
      const dr = current.duplicateReward;
      if (dr) {
        const badgeX = w / 2 - 46;
        ctx.fillStyle = UI_THEME.orange;
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!this._artIcon(ART_PREFIXES.state, 'stardust', badgeX, cardY + 160, 13, 1)) {
          ctx.fillText('↻', badgeX, cardY + 160);
        }
        ctx.fillText('重复转化', w / 2 + 8, cardY + 160);
        ctx.fillStyle = NIGHT.body;
        ctx.font = '11px sans-serif';
        ctx.fillText(`招募进度 +${dr.recruit}`, w / 2 - 32, cardY + 178);
        this._drawCurrencyRun([['stardust', dr.stardust]], w / 2 + 60, cardY + 178, {
          align: 'center', plus: true, iconSize: 11, fontSize: 11, color: UI_THEME.gold,
        });
      }
    }

    // 进度指示器（十连时显示当前位置）
    if (results.length > 1) {
      const dotsY = cardY + cardH + 15;
      const dotSize = 8, dotGap = 6;
      const dotsW = results.length * dotSize + (results.length - 1) * dotGap;
      const dotsX = (w - dotsW) / 2;
      for (let i = 0; i < results.length; i++) {
        const dx = dotsX + i * (dotSize + dotGap);
        ctx.fillStyle = i <= revealIdx ? color : 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(dx + dotSize / 2, dotsY + dotSize / 2, dotSize / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 点击提示
    ctx.fillStyle = 'rgba(255,255,255,0.80)';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isLast) {
      ctx.fillText('▼ 点击关闭 ▼', w / 2, h - 50);
    } else {
      ctx.fillText(`点击继续 (${revealIdx + 1}/${results.length})`, w / 2, h - 50);
    }
  }

  /**
   * 异步对战匹配等待弹窗：接入 ModalShell 云白皮肤，几何由 matchOverlayLayout 单一真相源提供。
   * 只画视觉；取消命中由 Game 端读取同一份 layout，二者永不漂移。
   */
  drawMatchOverlay() {
    const { ctx } = this;
    const { panel, cancelBtn } = RenderSystem.matchOverlayLayout(this.screenWidth, this.screenHeight);

    // 该覆盖层在 Game.render 末段绘制，标记后由 Game 调用 redrawTopChrome 补回顶栏
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(6,14,28,0.62)';
    ctx.fillRect(0, 0, this.screenWidth, this.screenHeight);
    this._modalShell(panel, null, '对战匹配', { showClose: false });

    // 检索动效：明黄旋转环 + 正式战斗图标（无贴图环境退化为 ⚔ 字符）
    const cx = this.screenWidth / 2;
    const cy = panel.y + 82;
    const a0 = (Date.now() / 520) % (Math.PI * 2);
    if (typeof ctx.arc === 'function') {
      ctx.save();
      ctx.strokeStyle = 'rgba(126,170,220,0.24)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = UI_THEME.gold;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, a0, a0 + Math.PI * 0.75);
      ctx.stroke();
      ctx.restore();
    }
    if (!this._artIcon(ART_PREFIXES.hud, 'battle', cx, cy, 26, 1)) {
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚔', cx, cy + 1);
    }

    // 检索状态（不显示倒计时/等待秒数/超时信息；超时降级由 Game._fallbackToAI 自动处理）
    const dots = '.'.repeat(1 + Math.floor((Date.now() / 400) % 3));
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`正在检索实力相近的对手${dots}`, cx, panel.y + 121);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '12px sans-serif';
    ctx.fillText('通常几秒内即可开战', cx, panel.y + 148);
    ctx.textBaseline = 'alphabetic';

    this._secondaryButton(cancelBtn, '取消');
  }

  /**
   * 统一覆盖层皮肤 ModalShell（P9）：云白厚底面板 + 顶部明黄强调条 + 标题 + 圆形关闭钮。
   * 只画「容器 + 标题 + 关闭钮」，行/按钮仍由各覆盖层按原几何自绘；几何一律由调用方
   * 从 Game 的同源 Layout 常量传入，因此点击命中完全不变（改造红线：只换视觉容器）。
   * 在老基础库（无 arcTo）上会退化为直角面板 + 方钮，绝不抛错。
   * @param {{x:number,y:number,w:number,h:number}} panel 面板矩形
   * @param {{x:number,y:number,w:number,h:number}} closeRect 关闭按钮矩形
   * @param {string} title 标题文字
   * @param {{iconPrefix?:string, iconName?:string, accent?:string, showClose?:boolean}} [opts]
   */
  _modalShell(panel, closeRect, title, opts) {
    const { ctx } = this;
    const o = opts || {};
    const accent = o.accent || UI_THEME.gold;

    // 2026-11-24 夜色统一：深靛蓝渐变面板 + 语义色边框（与布阵详情同族）
    this._cardBg(panel, {
      r: 18,
      tintGradient: NIGHT.panel ? ['rgba(20,38,68,0.98)', 'rgba(10,20,42,0.99)'] : null,
      tint: 'rgba(10,20,42,0.99)',
      border: NIGHT.border,
    });

    // 顶部强调条（面板宽度内的圆角明黄短条，居左上）
    if (typeof ctx.arcTo === 'function') {
      ctx.save();
      ctx.fillStyle = accent;
      this._roundRectPath(panel.x + 18, panel.y + 0, Math.min(64, panel.w - 72), 4, 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = accent;
      ctx.fillRect(panel.x + 18, panel.y, Math.min(64, panel.w - 72), 4);
    }

    // 标题：可选正式图标 + 浅色文字（夜色面板）
    const titleY = panel.y + 28;
    if (o.iconPrefix && o.iconName) {
      this._artIcon(o.iconPrefix, o.iconName, panel.x + 32, titleY, 18, 0.95);
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 17px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, panel.x + 46, titleY);
    } else {
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 17px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, panel.x + panel.w / 2, titleY);
    }

    // 关闭按钮：图片优先；无关闭语义的模态（如匹配等待）传 showClose:false 不画假按钮
    if (closeRect && o.showClose !== false) {
      this._drawCloseButton(closeRect, { style: 'round', fontSize: 14, color: NIGHT.title });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
    }
  }

  /**
   * 覆盖层开关行：云白卡底 + 左侧图标/文字 + 右侧胶囊 toggle。几何由调用方传入。
   * @param {{x,y,w,h}} rect 行矩形（Game.settingsRowRect）
   * @param {string} label 标签文字
   * @param {boolean} on 开关状态
   * @param {{iconPrefix?:string,iconName?:string}} [opts]
   */
  _modalToggleRow(rect, label, on, opts) {
    const { ctx } = this;
    const o = opts || {};
    this._cardBg(rect, { r: 12, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });

    const iconSize = 18;
    const textX = rect.x + (o.iconPrefix && o.iconName ? 42 : 16);
    if (o.iconPrefix && o.iconName) {
      this._artIcon(o.iconPrefix, o.iconName, rect.x + 24, rect.y + rect.h / 2, iconSize, 0.95);
    }
    ctx.fillStyle = NIGHT.body;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, textX, rect.y + rect.h / 2);

    // 右侧胶囊 toggle：开=明黄填充+深棕字（CTA 保留亮底），关=深底描边+弱字
    const pillW = 56;
    const pill = { x: rect.x + rect.w - pillW - 14, y: rect.y + (rect.h - 26) / 2, w: pillW, h: 26 };
    if (typeof ctx.arcTo === 'function') {
      ctx.save();
      this._roundRectPath(pill.x, pill.y, pill.w, pill.h, 13);
      ctx.fillStyle = on ? UI_THEME.gold : 'rgba(30,50,82,0.92)';
      ctx.fill();
      ctx.strokeStyle = on ? UI_THEME.orangeDeep : NIGHT.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = on ? UI_THEME.gold : 'rgba(30,50,82,0.92)';
      ctx.fillRect(pill.x, pill.y, pill.w, pill.h);
    }
    ctx.fillStyle = on ? '#4A2A00' : NIGHT.hint;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(on ? '开启' : '关闭', pill.x + pill.w / 2, pill.y + pill.h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  _drawBackButton(ctx) {
    // 返回按钮统一放左下角（距左 16、距底 16），便于单手操作；顶部留给资源栏（左上角）
    const h = this.screenHeight;
    const { x: bx, w: bw, h: bh, bottom } = BACK_BTN;
    const by = h - bottom - bh;
    // 已接入晴空乐园骨架的界面：云白厚底 + 海军蓝文字，与内容卡同一套语言。
    // 占位期的 UI-08 返回按钮是深色水印图，压在浅色界面上会形成脏块，故不走贴图。
    if (SHELL_SCREENS.has(this._curScreen)) {
      const pressed = !!this._backPressed;
      this._cardBg({ x: bx, y: by, w: bw, h: bh, r: 12 }, {
        tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
        border: pressed ? UI_THEME.sky : NIGHT.border,
      });
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('← 返回', bx + bw / 2, by + bh / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      return;
    }
    // 贴图优先：UI-08 返回按钮 240×105 @3x → 逻辑 80×35，与 BACK_BTN 几何完全一致
    if (!this._art(this._backPressed ? ART_HOOKS.backPressed : ART_HOOKS.backButton, bx, by, bw, bh, { alpha: 1 })) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('← 返回', bx + bw / 2, by + bh / 2);
  }

  /**
   * 滚动列表裁剪：把可滚动内容限制在顶部固定区（分类标签/一键领取）以下、左下角返回按钮上方，
   * 防止列表上滚盖住顶部按钮、下滚与返回按钮重叠（P14 顶部 + P21 底部）。与 _endScrollClip 成对使用。
   * @param {number} topY 顶部固定区下边界（滚动内容可见区起点）
   */
  _beginScrollClip(ctx, w, h, topY, bottomOverride) {
    // bottomOverride：底部分页界面（商店/科技）传 subpageClipBottom(h)，让列表停在分页按钮上方；
    // 不传则沿用返回按钮上方的通用底边（任务/成就/通行证不受影响）。
    const bottomY = bottomOverride == null
      ? h - BACK_BTN.bottom - BACK_BTN.h - SCROLL_BOTTOM_GAP
      : bottomOverride;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, topY, w, bottomY - topY);
    ctx.clip();
  }

  _endScrollClip(ctx) {
    ctx.restore();
  }

  /**
   * 标准底部操作带（方案 M1）：左返回 + 右主 CTA，二者几何都来自 L_SCALE。
   * 只画主 CTA 的底板与文案；返回仍由 _drawBackButton 统一绘制（命中在 Game 层，
   * 保持 BACK_BTN 不变），本方法不碰任何命中。无主 CTA 的浏览屏不调用即可。
   * @param {string} label 主 CTA 文案
   * @param {{disabled?:boolean, accent?:string}} [opts]
   * @returns {{x:number,y:number,w:number,h:number}} 主 CTA 几何，供需要命中的屏对齐
   */
  _footerBar(label, opts) {
    const o = opts || {};
    const w = this.screenWidth;
    const h = this.screenHeight;
    const S = RenderSystem.L_SCALE(w, h);
    const r = Object.assign({}, S.ctaRect);
    if (o.accent) {
      // 自定义强调色时用平面卡底，保持与夜景舞台的关系；默认走明黄主 CTA。
      this._cardBg(r, { tint: o.accent, border: 'rgba(234,248,255,0.22)', flat: true });
      const { ctx } = this;
      ctx.fillStyle = ON_DARK.title;
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
      ctx.textBaseline = 'alphabetic';
    } else {
      this._primaryButton(r, label, { disabled: !!o.disabled });
    }
    return r;
  }

  /**
   * 绘制实名认证表单子窗口（点击由 Game._handleRealnameTap 处理）
   * 布局几何来自 Layout.js 的 REALNAME_UI（与 Game 静态函数同源）。
   * 合规：证件号在界面上始终掩码显示；明文只在内存草稿，绝不画到画布。
   */
  _drawRealnameOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const L = REALNAME_UI;
    const p = realnamePanelLayout(w, h);
    const draft = gameState.realnameDraft || {};
    const status = gameState.realnameStatus || {};
    const submitting = !!gameState.realnameSubmitting;

    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillRect(0, 0, w, h);
    const cb = realnameCloseLayout(w, h);
    this._modalShell(p, cb, '实名认证', { iconPrefix: ART_PREFIXES.setting, iconName: 'notify' });

    ctx.textBaseline = 'middle';

    // 已提交：展示状态（不回显明文）
    if (status.submitted) {
      const msg = status.ageGroup === 'minor'
        ? '已完成提交 · 未成年（将按防沉迷规则管控）'
        : (status.ageGroup === 'adult' ? '已完成提交 · 成年' : '已完成提交');
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(msg, w / 2, p.y + 92);
      ctx.fillText('实名信息已加密保存于服务端', w / 2, p.y + 116);
      ctx.fillText('姓名与证件号不在本机留存', w / 2, p.y + 136);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      return;
    }

    // 输入框（姓名明文/证件号掩码）
    const labels = ['真实姓名', '身份证号'];
    for (let i = 0; i < 2; i++) {
      const r = realnameFieldLayout(i, w, h);
      this._cardBg(r, { r: 10, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(labels[i], r.x + 10, r.y + 12);
      const raw = i === 0 ? (draft.realName || '') : (draft.idCard || '');
      const shown = i === 0 ? raw : (raw.length > 8 ? raw.slice(0, 6) + '********' + raw.slice(-4) : raw);
      const placeholder = i === 0 ? '请输入与证件一致的姓名' : '请输入 18 位身份证号';
      ctx.fillStyle = raw ? NIGHT.title : NIGHT.hint;
      ctx.font = '14px sans-serif';
      ctx.fillText(raw ? shown : placeholder, r.x + 10, r.y + r.h - 12);
    }

    // 知情同意说明 + 勾选（说明区与勾选行分离，避免文字重叠）
    const hintR = realnameHintLayout(w, h);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('仅用于实名核验与适龄管理，加密存储、脱敏展示', hintR.x + 2, hintR.y + 8);
    ctx.fillText('姓名与证件号经云函数提交，不在本机存档', hintR.x + 2, hintR.y + 24);
    const cr = realnameConsentLayout(w, h);
    const checked = !!draft.consent;
    const box = { x: cr.x, y: cr.y + cr.h / 2 - 8, w: 16, h: 16 };
    this._cardBg(box, { r: 4, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
    if (checked) {
      ctx.strokeStyle = UI_THEME.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(box.x + 4, box.y + 8);
      ctx.lineTo(box.x + 7, box.y + 11);
      ctx.lineTo(box.x + 12, box.y + 4);
      ctx.stroke();
    }
    ctx.fillStyle = NIGHT.body;
    ctx.font = '11px sans-serif';
    ctx.fillText('我已阅读并同意实名信息收集告知', box.x + 24, box.y + 8);

    // 提交按钮
    const sr = realnameSubmitLayout(w, h);
    this._cardBg(sr, {
      r: 10,
      tintGradient: checked ? ['rgba(255,210,63,0.92)', 'rgba(255,140,66,0.9)'] : NIGHT.cardSoft,
      tint: checked ? '#FFD23F' : NIGHT.solid,
      border: checked ? 'rgba(255,226,140,0.8)' : NIGHT.borderDim,
    });
    ctx.fillStyle = checked ? '#2B4A6F' : NIGHT.hint;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(submitting ? '提交中…' : '提交实名信息', sr.x + sr.w / 2, sr.y + sr.h / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 绘制设置窗口 / 公告子窗口（覆盖层，点击由 Game._handleSettingsTap 处理）
   * 布局常量与 Game.SETTINGS_LAYOUT 同源（RenderSystem 不导入 Game，避免循环依赖）
   */
  _drawSettingsOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    // = Game.SETTINGS_LAYOUT（6 行：音效/音乐/震动/(公告|邮箱并排)/实名认证/青少年模式）
    const L = { panelW: 290, panelH: 432, rowW: 232, rowH: 44, rowGap: 14, rowStartOffset: 64, closeSize: 30, splitGap: 10 };

    // 半透明遮罩（顶栏由 renderScreen 在遮罩后原样重绘，不再画半透明假图标）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // === 公告子窗口（独立绘制；几何来自 Game.ANNOUNCE_LAYOUT） ===
    if (gameState.announceOpen) {
      this._drawAnnounceOverlay(gameState);
      return;
    }

    // === 设置窗口 ===
    const p = { x: (w - L.panelW) / 2, y: (h - L.panelH) / 2, w: L.panelW, h: L.panelH };

    // 面板 + 标题 + 关闭钮：统一 ModalShell 云白皮肤（几何来自 Game.SETTINGS_LAYOUT，不变）
    const cb = { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
    this._modalShell(p, cb, '设置', {
      iconPrefix: ART_PREFIXES.hud, iconName: 'setting',
    });

    // 行按钮：0=音效 1=音乐 2=震动 3=公告|邮箱并排 4=实名认证 5=青少年模式
    const st = gameState.compliance || {};
    const rn = gameState.realnameStatus || {};
    const rows = [
      { label: '音效', on: gameState.audioSfxEnabled !== false, icon: 'music' },
      { label: '背景音乐', on: gameState.audioBgmEnabled !== false, icon: 'notify' },
      { label: '震动', on: gameState.audioHapticEnabled !== false, icon: 'vibrate' },
    ];
    const realnameLabel = rn.submitted
      ? (rn.ageGroup === 'minor' ? '实名认证 · 已提交(未成年)' : (rn.ageGroup === 'adult' ? '实名认证 · 已提交' : '实名认证 · 已提交'))
      : '实名认证';
    const plainRows = {
      4: realnameLabel,
      5: st.minorMode ? '青少年模式 · 已开启' : '青少年模式 · 已关闭',
    };
    for (let i = 0; i < 6; i++) {
      const r = { x: (w - L.rowW) / 2, y: p.y + L.rowStartOffset + i * (L.rowH + L.rowGap), w: L.rowW, h: L.rowH };

      if (i < 3) {
        // 开关行：云白卡 + 明黄/灰蓝胶囊 toggle（几何不变）
        this._modalToggleRow(r, rows[i].label, rows[i].on, {
          iconPrefix: ART_PREFIXES.setting, iconName: rows[i].icon,
        });
      } else if (i === 3) {
        // 第 3 行：公告（左半）与邮箱（右半）并排。几何与命中共用 Layout.settingsSplitRect
        const halves = [
          { r: settingsSplitRect(r, 'left', L.splitGap), label: '公告', iconPrefix: ART_PREFIXES.quest, iconName: 'daily', badge: false },
          { r: settingsSplitRect(r, 'right', L.splitGap), label: '邮箱', iconPrefix: ART_PREFIXES.setting, iconName: 'notify',
            badge: (gameState.mailUnread > 0 || gameState.mailClaimable > 0) },
        ];
        for (const half of halves) {
          const hr = half.r;
          this._cardBg(hr, { r: 12, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
          this._artIcon(half.iconPrefix, half.iconName, hr.x + 18, hr.y + hr.h / 2, 18, 0.95);
          // 邮箱未读 / 可领红点提示（半宽按钮右上角）
          if (half.badge) {
            ctx.beginPath();
            ctx.arc(hr.x + hr.w - 12, hr.y + 10, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#F87171';
            ctx.fill();
          }
          ctx.fillStyle = NIGHT.body;
          ctx.font = 'bold 14px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(half.label, hr.x + hr.w / 2 + 8, hr.y + hr.h / 2);
          ctx.textBaseline = 'alphabetic';
        }
      } else {
        // 次按钮：实名认证 / 青少年模式（夜色卡）
        this._cardBg(r, { r: 12, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
        ctx.fillStyle = NIGHT.body;
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(plainRows[i], r.x + r.w / 2, r.y + r.h / 2);
        ctx.textBaseline = 'alphabetic';
      }
    }

    // 底部版本信息（弱提示色）
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('占地之王 v1.7 · 设置自动保存', w / 2, p.y + p.h - 16);
  }

  /**
   * 绘制公告子窗口（UI/UX 优化版 2026-12-02）
   * 几何来自 Game.ANNOUNCE_LAYOUT（与 Game._handleSettingsTap 同源），
   * 面板高度按正文行数自适应，日期/标题/正文三级字号分层，条目间发丝分隔线。
   */
  _drawAnnounceOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const L = ANNOUNCE_UI;
    const list = Array.isArray(gameState.announcements) ? gameState.announcements : [];
    const panel = announcePanelLayout(list, w, h);
    const cb = announceCloseLayout(list, w, h);

    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = 'middle';

    this._modalShell(panel, cb, '公告', {
      iconPrefix: ART_PREFIXES.quest, iconName: 'daily',
    });

    const contentX = panel.x + L.contentPadX;
    const contentW = panel.contentW;
    const bottomLimit = panel.y + panel.h - 12;
    let iy = panel.y + L.listTop;
    let shown = 0;

    // 用布局层预处理后的折行结果，渲染与命中共源，文字不再画出面板
    const items = panel.items;
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      const titleLines = item._titleLines;
      const bodyLines = item._bodyLines;
      const thisH = item._h;
      if (iy + thisH > bottomLimit) break; // 面板放不下，底部用提示汇总

      // 分隔线：第 2 条起，位于条目上沿 -itemGap/2
      if (k > 0) {
        ctx.strokeStyle = NIGHT.borderDim;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(contentX, iy - L.itemGap / 2);
        ctx.lineTo(contentX + contentW, iy - L.itemGap / 2);
        ctx.stroke();
      }

      // 日期徽标：11px 弱提示色独立行（不再与标题挤在一行）
      ctx.textAlign = 'left';
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      ctx.fillText(this._clipTextByWidth(item.date || '', contentW), contentX, iy + L.dateH / 2);

      // 标题：14px 亮色粗体，与日期形成两级视觉层级；超宽折行而非字符数截断
      ctx.fillStyle = NIGHT.title;
      ctx.font = `bold ${L.titleFontPx}px sans-serif`;
      for (let ti = 0; ti < titleLines.length; ti++) {
        ctx.fillText(this._clipTextByWidth(titleLines[ti], contentW),
          contentX, iy + L.dateH + ti * L.titleH + L.titleH / 2);
      }

      // 正文：12px body 色（对比度 ≥ 4.5:1），行距 18（8px 基线），按宽度折行完整展示
      ctx.fillStyle = NIGHT.body;
      ctx.font = `${L.bodyFontPx}px sans-serif`;
      let ly = iy + L.dateH + titleLines.length * L.titleH + L.bodyGap + L.lineH / 2;
      for (const line of bodyLines) {
        ctx.fillText(this._clipTextByWidth(line, contentW), contentX, ly);
        ly += L.lineH;
      }

      iy += thisH + L.itemGap;
      shown++;
    }

    if (shown < items.length) {
      ctx.textAlign = 'center';
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      const tip = `··· 另有 ${items.length - shown} 条公告，请从设置重新打开`;
      ctx.fillText(this._clipTextByWidth(tip, panel.w - 24), w / 2, panel.y + panel.h - 12);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * 绘制邮箱子窗口（系统邮件列表 + 连续滚动 + 单封/一键领取）
   * 几何全部来自 Layout.js 的 MAIL_UI（与 Game._handleMailTap 同源）
   */
  _drawMailOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const L = MAIL_UI;
    const p = mailPanelLayout(w, h);
    const cb = { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };

    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    this._modalShell(p, cb, '邮箱', { iconPrefix: ART_PREFIXES.setting, iconName: 'notify' });

    const mails = Array.isArray(gameState.mails) ? gameState.mails : [];
    const scrollY = gameState.mailScroll || 0;
    const clip = mailClipLayout(w, h);

    if (mails.length === 0) {
      // 空态：图标 + 主提示 + 副说明（有信息量，避免纯文字悬在空白面板中央）
      this._artIcon(ART_PREFIXES.setting, 'notify', w / 2, p.y + p.h / 2 - 30, 34, 0.5);
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('暂无邮件', w / 2, p.y + p.h / 2 + 12);
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      ctx.fillText('活动奖励与系统通知会送达这里', w / 2, p.y + p.h / 2 + 36);
      return;
    }

    // 列表按可视区裁剪：连续滚动时卡片只在裁剪区内绘制，不越标题带/底栏
    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.w, clip.h);
    ctx.clip();
    for (let i = 0; i < mails.length; i++) {
      const mail = mails[i];
      const r = mailRowLayout(i, scrollY, w, h);
      if (r.y + r.h < clip.y || r.y > clip.y + clip.h) continue;

      // 卡片底：未读用明黄弱边 + 左侧强调条，已读用普通夜色卡（层级区分不靠单一颜色）
      const unread = !mail.read;
      this._cardBg(r, {
        r: 10,
        tintGradient: unread ? ['rgba(78,66,36,0.94)', 'rgba(40,34,20,0.97)'] : NIGHT.cardSoft,
        tint: unread ? 'rgba(40,34,20,0.97)' : NIGHT.solid,
        border: unread ? UI_THEME.gold : NIGHT.borderDim,
        ...(unread ? { edge: UI_THEME.gold } : {}),
      });
      if (unread) {
        // 左侧 4px 强调条：未读状态的第二重视觉线索（不只靠颜色）
        ctx.fillStyle = UI_THEME.gold;
        ctx.fillRect(r.x + 3, r.y + 12, 3, r.h - 24);
      }

      // 附件按钮（先算几何，正文摘要按其左边界避让，消除文字压按钮）
      const rewards = mail.rewards || {};
      const hasReward = Object.keys(rewards).length > 0;
      const btn = mailClaimLayout(i, scrollY, w, h);
      const textRight = hasReward ? btn.x - 8 : r.x + r.w - 10;

      // 标题行：未读圆点 + 标题（左），短日期 MM-DD（右）
      ctx.textAlign = 'left';
      ctx.fillStyle = unread ? UI_THEME.gold : NIGHT.body;
      ctx.font = 'bold 13px sans-serif';
      const titleText = `${unread ? '● ' : ''}${mail.title || '邮件'}`;
      ctx.fillText(this._clipTextByWidth(titleText, textRight - (r.x + 12)), r.x + 12, r.y + 19);
      ctx.textAlign = 'right';
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      // 日期只保留 MM-DD，避免与标题挤压导致末位被裁（原 2026-12-2 截断）
      const rawDate = String(mail.date || '');
      const shortDate = rawDate.length >= 10 ? rawDate.slice(5) : rawDate;
      ctx.fillText(shortDate, r.x + r.w - 10, r.y + 18);

      // 正文首行摘要：12px body 色，右边界避开领取按钮
      ctx.textAlign = 'left';
      ctx.fillStyle = NIGHT.body;
      ctx.font = '12px sans-serif';
      const firstLine = (mail.body && mail.body[0]) || '';
      const maxLineW = textRight - (r.x + 12);
      ctx.fillText(this._clipTextByWidth(firstLine, maxLineW), r.x + 12, r.y + 42);

      // 领取按钮（金色主行动 / 已领取弱化）
      if (hasReward) {
        const claimed = !!mail.claimed;
        this._cardBg(btn, {
          r: 8,
          tint: claimed ? 'rgba(40,64,102,0.5)' : UI_THEME.gold,
          tintGradient: claimed ? null : [UI_THEME.gold, UI_THEME.goldDeep],
          border: claimed ? NIGHT.borderDim : UI_THEME.goldDeep,
          flat: true,
        });
        ctx.fillStyle = claimed ? NIGHT.hint : UI_THEME.ink;
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(claimed ? '已领取' : '领取', btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
      }
      ctx.textAlign = 'center';
    }
    ctx.restore();

    // 右侧滚动条：仅列表超一屏时出现，滑块位置随连续滚动同步
    if (mailMaxScroll(mails.length, w, h) > 0) {
      const sb = mailScrollBarLayout(mails.length, scrollY, w, h);
      ctx.fillStyle = NIGHT.borderDim;
      ctx.fillRect(sb.track.x, sb.track.y, sb.track.w, sb.track.h);
      ctx.fillStyle = UI_THEME.gold;
      ctx.fillRect(sb.thumb.x, sb.thumb.y, sb.thumb.w, sb.thumb.h);
    }

    // 底部双按钮：一键领取（主行动，左半）+ 删除已读（次要行动，右半），等宽并排
    const claimable = mails.filter((m) => m && !m.claimed && m.rewards && Object.keys(m.rewards).length > 0).length;
    const deletable = mails.filter((m) => m && m.read && !(m.rewards
      && Object.entries(m.rewards).some(([, a]) => a > 0) && !m.claimed)).length;
    const allBtn = mailClaimAllLayout(w, h);
    const delBtn = mailDeleteReadLayout(w, h);

    this._cardBg(allBtn, {
      r: 8,
      tint: claimable > 0 ? UI_THEME.gold : 'rgba(40,64,102,0.5)',
      tintGradient: claimable > 0 ? [UI_THEME.gold, UI_THEME.goldDeep] : null,
      border: claimable > 0 ? UI_THEME.goldDeep : NIGHT.borderDim,
      flat: true,
    });
    this._cardBg(delBtn, {
      r: 8,
      tintGradient: NIGHT.cardSoft, tint: NIGHT.solid,
      border: deletable > 0 ? NIGHT.border : NIGHT.borderDim,
      flat: true,
    });
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = claimable > 0 ? UI_THEME.ink : NIGHT.hint;
    ctx.fillText(this._clipTextByWidth(claimable > 0 ? `⚡ 一键领取（${claimable}）` : '✓ 已全部领取', allBtn.w - 12),
      allBtn.x + allBtn.w / 2, allBtn.y + allBtn.h / 2 + 1);
    ctx.fillStyle = deletable > 0 ? NIGHT.title : NIGHT.hint;
    ctx.fillText(this._clipTextByWidth(deletable > 0 ? `✕ 删除已读（${deletable}）` : '✓ 无已读邮件', delBtn.w - 12),
      delBtn.x + delBtn.w / 2, delBtn.y + delBtn.h / 2 + 1);
  }

  /**
   * 绘制微信账号面板（身份来自微信登录；不再提供本地登录/切换/注销）
   */
  _drawAccountOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    // = Game.ACCOUNT_LAYOUT（与 Game.js 同源约定）
    const L = { panelW: 300, panelH: 258, rowH: 70, rowStartOffset: 58, btnH: 46, closeSize: 30 };

    // 半透明遮罩（顶栏由 renderScreen 在遮罩后原样重绘）
    this._modalDimActive = true;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const p = { x: (w - L.panelW) / 2, y: (h - L.panelH) / 2, w: L.panelW, h: L.panelH };
    const cb = { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
    this._modalShell(p, cb, '微信账号', {
      iconPrefix: ART_PREFIXES.account, iconName: 'switch',
    });

    // 唯一账号卡：身份由微信账号决定，不包含任何切换/删除操作
    const info = gameState.accountInfo || {};
    const displayName = info.nickname || '领主';
    const tail = info.uid ? String(info.uid).slice(-6) : '—';
    const r = { x: p.x + 12, y: p.y + L.rowStartOffset, w: p.w - 24, h: L.rowH };
    this._cardBg(r, {
      r: 12,
      tintGradient: ['rgba(78,66,36,0.94)', 'rgba(40,34,20,0.97)'],
      tint: 'rgba(40,34,20,0.97)',
      border: UI_THEME.gold,
      edge: UI_THEME.gold,
      flat: true,
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(displayName, r.x + 16, r.y + 24);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '11px sans-serif';
    ctx.fillText(`微信账号 · ${info.wxAuthorized ? '已授权微信资料' : '未授权微信资料（可正常游玩）'} · ID ${tail}`, r.x + 16, r.y + 48);

    ctx.textAlign = 'center';
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '11px sans-serif';
    ctx.fillText('玩家身份直接绑定微信账号，进度自动云端保存', w / 2, p.y + L.rowStartOffset + L.rowH + 18);
    ctx.fillText('无需也不能在本游戏内注销或切换账号', w / 2, p.y + L.rowStartOffset + L.rowH + 36);

    // 「授权/更新微信资料」按钮：微信真机上会被同几何的原生 UserInfoButton 覆盖
    const profileRect = { x: p.x + 16, y: p.y + L.panelH - L.btnH - 24, w: p.w - 32, h: L.btnH };
    this._cardBg(profileRect, {
      r: 12,
      tintGradient: ['rgba(78,66,36,0.96)', 'rgba(42,36,22,0.98)'],
      tint: 'rgba(42,36,22,0.98)',
      border: UI_THEME.gold,
      flat: true,
    });
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText('授权/更新微信资料', w / 2, profileRect.y + profileRect.h / 2);
  }

  /**
   * 绘制屏幕浮动 Toast 提示（所有屏幕状态通用，最上层）
   */
  /**
   * 合规提示层（最顶层，处于安全区包裹内）：
   *  - needsNotice：首次进入显示适龄提示 8+ 与实名引导
   *  - blocked：未成年人时段/时长拦截
   * 只画提示，不改玩法、不改底层命中；按钮几何由 complianceButtonLayout 提供。
   */
  _drawComplianceOverlay(gameState) {
    const c = gameState && gameState.compliance;
    if (!c || (!c.needsNotice && !c.blocked)) return;

    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const p = complianceCardLayout(w, h);
    const blocked = !!c.blocked;

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.save();
    ctx.fillStyle = 'rgba(8,15,30,0.78)';
    ctx.fillRect(0, 0, w, h);

    this._modalShell(p, null, blocked ? '未成年人保护' : '适龄提示', { showClose: false });

    // 徽章：适龄提示使用项目资产中的 CADPA 官方 8+ 标识；贴图未就绪时回退原橙色圆徽章。
    // 未成年人拦截不是适龄标识，继续用红色感叹号，避免语义混淆。
    const badgeX = w / 2;
    const badgeY = p.y + 74;
    const iconH = 62;
    const iconW = iconH * (864 / 1070);
    const iconDrawn = !blocked && ArtSystem.draw(
      ctx, AGE_RATING_ART_KEY, badgeX - iconW / 2, badgeY - iconH / 2,
      iconW, iconH, { alpha: 1, fit: 'contain' },
    );
    if (!iconDrawn) {
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 25, 0, Math.PI * 2);
      ctx.fillStyle = blocked ? '#ef4444' : '#FF8C42';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(blocked ? '!' : (c.ageRating || '8+'), badgeX, badgeY + 1);
    }

    const lines = blocked
      ? (c.blockReason === 'limit'
          ? ['今日游戏时长已达上限，请明天再来。', '未成年人每日游戏时间不超过 1 小时。']
          : ['当前时段不在未成年人可玩时间内。', '仅周五、周六、周日 20:00–21:00 可游玩。'])
      : ['本游戏适合 8 周岁及以上玩家。', '未实名账号按未成年人规则管理。', '请在监护人陪同下合理安排游戏时间。'];

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '13px sans-serif';
    ctx.fillStyle = NIGHT.body;
    let ty = p.y + 122;
    for (const line of lines) {
      ctx.fillText(line, w / 2, ty);
      ty += 24;
    }

    if (blocked) {
      const remain = Math.max(0, Math.ceil((c.remainingSeconds || 0) / 60));
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px sans-serif';
      ctx.fillText(`今日剩余可玩时长 ${remain} 分钟`, w / 2, ty + 2);
    }

    // 主按钮：已知悉 / 我知道了（明黄 CTA）
    const main = complianceButtonLayout(w, h, 1);
    this._cardBg(main, { r: 12, tint: '#FFD23F', border: 'rgba(43,74,111,0.35)' });
    ctx.fillStyle = '#2B4A6F';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(blocked ? '我知道了' : '已知悉，进入游戏', w / 2, main.y + main.h / 2);

    // 次按钮：实名认证引导（仅适龄提示卡显示；真实核验需服务端，点击给明确提示）
    if (!blocked) {
      const sub = complianceButtonLayout(w, h, 0);
      this._cardBg(sub, { r: 12, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
      ctx.fillStyle = NIGHT.body;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('实名认证引导', w / 2, sub.y + sub.h / 2);
    }

    ctx.restore();
  }

  drawToast(gameState) {
    if (!gameState.toastText || gameState.toastTimer <= 0) return;

    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const text = gameState.toastText;

    // 淡入淡出：最后 0.5 秒透明度递减
    const alpha = gameState.toastTimer < 0.5 ? gameState.toastTimer / 0.5 : 1;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

    // 测量文本宽度
    ctx.font = 'bold 14px sans-serif';
    const metrics = ctx.measureText(text);
    const textW = metrics.width;
    const boxW = textW + 40;
    const boxH = 36;
    const boxX = (w - boxW) / 2;
    const boxY = h * 0.35; // 屏幕上方 35% 处

    // 提示语义：显式 toastType 优先，否则按文案关键词判断
    const _toastKind = gameState.toastType ||
      (/成功|获得|领取|完成|解锁|恭喜/.test(text) ? 'success' :
       /失败|不足|无法|错误|已满|不能/.test(text) ? 'warn' : 'info');
    // 背景 + 语义色边框：正式底图已自带同色描边，这里作为贴图加载失败时的兜底
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = TOAST_BORDER[_toastKind] || TOAST_BORDER.warn;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    // 美术资源层：Toast 3 类正式底图（深底+语义描边，高不透明覆盖；淡入淡出由外层 alpha 相乘继承）
    this._artToast(boxX, boxY, boxW, boxH, _toastKind);

    // 文本
    ctx.fillStyle = '#fef2f2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, boxY + boxH / 2);

    ctx.restore();
  }
}
