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
import { ArtSystem } from './ArtSystem.js';
import { ArdotLayout } from './ArdotLayout.js';
import { ArdotSpecRenderer, UNIT_CARD_ART_SCALE } from './ArdotSpecRenderer.js';
import { FontSystem } from './FontSystem.js';
import { ModalPainter, QUALITY_ART, QUALITY_ACCENT, QUALITY_BG_KEY, QUALITY_CARD_KEY } from './ModalArt.js';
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
import {
  dirOf, unitAnimFrame, tileFlipFrame, tileCaptureFrame, tileIdleFrame,
  buildingCoreFrame, buildingFxFrame,
} from './AnimAtlasSystem.js';
import { rowItemWidth, rowStartX, adaptiveFontSize, techNodeWidth, techTabWidth, TECH_NODE_H, TECH_NODE_PAD, ladderBarWidth, resourceBarLayout, LAYOUT_DESIGN_MAX, LAYOUT_MIN, lobbyDeployCardH, lobbyFuncBtnRect, lobbyPlayerCardRect, lobbySeasonCombo, lobbyDeployCardY, lobbyDeployLabelY, lobbyDeployCardW, lobbyDeploySlotGap, lobbyDeployPanelW, lobbyDeployPanelH, lobbyDeployPanelTop, LOBBY_DEPLOY_CARD_ART,
  lobbyBattleBtnW, lobbyBattleBtnH, lobbyNavBgTop, lobbyFit, lobbyNavMetrics,
  NAV_BADGE_ARDOT_SPEC,
  lobbyBattleY, LOBBY_BATTLE_H, settingsSplitRect, ANNOUNCE_UI, announcePanelLayout, announceCloseLayout, MAIL_UI, mailPanelLayout, mailClipLayout, mailRowLayout, mailClaimLayout, mailClaimAllLayout, mailDeleteReadLayout, mailScrollBarLayout, mailMaxScroll } from './Layout.js';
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
/** 底部分页按钮的列表裁剪底边：分页按钮上方再留 8px，列表不压页签（排行榜保留底部布局） */
function subpageClipBottom(screenH) {
  return subpageTabY(screenH) - 8;
}
// 2026-12-08 底栏常驻改造：商店/科技页签回到内容区底部（常驻底栏上方）。
// 底栏顶 = screenH - NAV_BAR_TOP_OFFSET（与 Game.lobbyNavY / _drawLobbyNav 同源）。
// 页签底边距底栏顶留 SUBPAGE_TAB_BACK_GAP(8)，页签高 SUBPAGE_TAB_H(30)。
const NAV_BAR_TOP_OFFSET = 72;        // 常驻底栏顶 = screenH - 72
/** 常驻底栏界面的底部分页顶边 y（渲染与 Game 命中共用；排行榜仍走 subpageTabY） */
function navTabY(screenH) {
  return screenH - NAV_BAR_TOP_OFFSET - SUBPAGE_TAB_BACK_GAP - SUBPAGE_TAB_H;
}
/** 常驻底栏界面的列表裁剪底边：分页按钮顶边再留 8px，列表不压页签 */
function navTabClipBottom(screenH) {
  return navTabY(screenH) - 8;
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
  TECH_NODES_Y, LEADERBOARD_LIST_Y, LEADERBOARD_ROW_H,
  NAV_BAR_TOP_OFFSET, navTabY, navTabClipBottom, QUEST_ITEM_H };

// === 合规提示层布局（_drawComplianceOverlay 与 Game._handleComplianceTap 共用） ===
// 单一真相源：渲染与命中不能各写一套坐标，否则安全区/不同屏宽下会错位。
export function complianceCardLayout(screenW, screenH) {
  const w = 324;
  const h = 320;
  return { x: (screenW - w) / 2, y: (screenH - h) / 2, w, h };
}
/** 未成年人拦截卡唯一主按钮（我知道了）：居中于卡片底部 */
export function complianceButtonLayout(screenW, screenH) {
  const p = complianceCardLayout(screenW, screenH);
  const bw = 244;
  const bh = 44;
  return { x: (screenW - bw) / 2, y: p.y + p.h - 22 - bh, w: bw, h: bh };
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
  'bg/lobby_fg', 'bg/gacha_circle', 'bg/bp_banner', 'bg/panel_bg',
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
// 立体石砖「底座」轮廓（基准批 v4.4：翻格厚度 = 静止石砖真实轮廓，不再是平移等厚六边形）：
//   hex_bright 312² 贴图顶面中心 (156,107)：底座左右下角在 (35,244)/(277,244) → 下移 137px；
//   底座底尖在 (156,290) → 下移 183px（= 顶面底尖 99 + 侧壁 84）。按 drawH/312 换算到屏幕
//   = 51.9px（两侧）/ 69.3px（中列）。两侧 51.9px 才是静止石砖的观感厚度。
// ⚠ 只存「贴图像素」常量与纯比例；换算到屏幕像素必须在函数内做——HEX_SIZE 是 syncConfigToStatics()
//   运行时才赋值的 export let，模块顶层算出来的会是 undefined → NaN（v4.3 的厚度带因此从未画出）。
const SOLID_BOARD_SIDE_SPRITE_PX = 84;   // 顶面底尖 206 → 砖底 290
const SOLID_BOARD_SPRITE_PX = 312;       // 贴图固有尺寸（hex_bright 312²）
const SOLID_BOARD_BASE_CORNER_PX = 137;  // 中心 → 底座左右下角
const SOLID_BOARD_BASE_TIP_PX = 183;     // 中心 → 底座底尖
/** 立体石砖屏幕尺寸（运行时按当前 HEX_SIZE 计算） */
function solidBoardMetrics() {
  const drawW = (Math.sqrt(3) * HEX_SIZE / SOLID_BOARD_FACE_W_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
  const drawH = (2 * HEX_SIZE * HEX_FLATTEN / SOLID_BOARD_FACE_H_RATIO) * SOLID_BOARD_FACE_OVERSCAN;
  return {
    drawW,
    drawH,
    sideH: drawH * (SOLID_BOARD_SIDE_SPRITE_PX / SOLID_BOARD_SPRITE_PX),
    baseCornerY: drawH * (SOLID_BOARD_BASE_CORNER_PX / SOLID_BOARD_SPRITE_PX),
    baseTipY: drawH * (SOLID_BOARD_BASE_TIP_PX / SOLID_BOARD_SPRITE_PX),
  };
}
/** 立体石砖绘制矩形：顶面精确填满格子，侧面/投影溢出格子下方（文明7式叠压） */
function solidBoardPlacement(x, y) {
  const { drawW, drawH } = solidBoardMetrics();
  return { drawW, drawH, ox: x - drawW / 2, oy: y - drawH * SOLID_BOARD_FACE_CY_RATIO };
}
/**
 * 2D 凸包（Andrew 单调链，剔除共线点）：v4.6 翻格用「顶面 6 点 + 底面 6 点」12 个投影顶点
 * 收出石板外轮廓，避免手写侧壁多边形在透视/侧立时算错哪几条边朝镜头。
 * @param {{x:number,y:number}[]} points
 * @returns {{x:number,y:number}[]}
 */
export function convexHull(points) {
  const pts = points.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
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
// 2026-12-31：兵种可读性修复 —— 46→64（0.51→0.71 格心距；430 屏默认相机 0.884 下 40.7pt→56.6pt）。
// 64 与帧动画图集单帧 64×64 同源（世界坐标 1:1 采样），不再是 <0.5 格高的小点；同排两队中心距 90px，
// 64px 贴图互不穿插（含透明边），仍是能在 7×11 棋盘上分辨兵种与动作的尺寸。
const UNIT_ACTOR_SIZE = 64;       // 世界坐标下的角色贴图边长（≈0.71 格心距，上限不超 0.75 格）
// 脚底落点（相对 MarchGroup.pixelX/Y 的 Y 偏移）：图集帧内脚底基线 groundContactY=60/64，
// 贴图以「脚底」为原点绘制，放大尺寸时脚仍踩在格面/影子上，不会整体下沉或飘起。
const UNIT_FOOT_Y = 14;           // 与落地影中心 y + baseRadius*0.62（≈8~17）对齐
const UNIT_FOOT_ANCHOR = 60 / 64; // 图集帧内脚底基线（与 AnimAtlasSystem groundContactY 同源）
const UNIT_CONTENT_TOP = 2 / 64;  // 帧内顶边透明缓冲（2px/64px），用于血条/光晕定位
const UNIT_SPAWN_MS = 420;        // 出生：缩放弹入 + 淡入 + 阵营色扩散环
const UNIT_ATTACK_MS = 500;       // 攻击：12fps × 6 帧帧动画的一个完整节奏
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

    // 大厅右上角功能图标「正方形边长」线框基准（调试用，默认关闭，正式界面不显示）。
    // 预览控制台开启：window.__game.renderSystem.showFuncIconGuide = true
    // 线框与图标绘制共用 iconS/iconX/iconY，只做视觉基准，不参与命中。
    this.showFuncIconGuide = false;
    // 兼容字段：方案 B 恒为 1，渲染与输入都不再使用它做变换
    this.safeAreaScaleY = 1;

    // 战斗特效列表(旧系统，保留向后兼容)
    this.effects = [];

    // 兵种角色动画状态（渲染层私有，绝不写回 MarchGroup 数据）：
    //   _unitActors: group.id → { bornAt, stateAt, state, shot }；_deathGhosts: 已离场队伍的消散快照
    this._unitActors = new Map();
    this._deathGhosts = [];
    // 建筑受击/摧毁/开火帧动画队列（世界坐标；由 CombatSystem / TowerSystem 触发，
    // 基准批-v4 起每个建筑静态 key 都有 bld_<key>_core_v2 图集）
    this._buildingAnims = [];
    // 建筑揭晓时间（渲染层私有 WeakMap）：翻格后建筑首次出现才播 build 6 帧，开局已有建筑不播
    this._tileRevealAt = new WeakMap();
    // 地块归属变化时间（渲染层私有 WeakMap）：owner 变化时播 capture 4 帧扫光
    this._tileOwnerAnim = new WeakMap();
    // 开局保护帧数：resetUnitActors 后的前 N 帧内首次见到的建筑视为「开局已有」
    this._animWarmup = 30;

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
   * 背景专用「物理全屏」矩形（inner 坐标系）。
   *
   * 方案 B 下布局/命中都活在内容区 [0, screenHeight]，renderScreen 只做
   * ctx.translate(0, safeAreaTop)。因此在 inner 坐标里，物理全屏对应：
   *   y ∈ [-top, screenHeight + bottom]，高度 = top + h + bottom = 物理屏高。
   * 背景（底图 / 兜底色 / 压暗层）统一用这个矩形绘制，就能铺满刘海与 home
   * indicator 区，不随安全区留黑边；UI 元素仍在内容区，命中几何完全不变。
   * 浏览器/无安全区环境 top=bottom=0，退化为 [0, h]，行为与改造前一致。
   */
  _bgFullRect() {
    const top = this.safeAreaTop || 0;
    const bottom = this.safeAreaBottom || 0;
    return { y: -top, h: this.screenHeight + top + bottom };
  }

  /**
   * 模态遮罩铺底：与背景同口径铺满物理全屏（含刘海/home indicator）。
   * 弹窗打开时若只画内容区 [0,h]，translate(0,top) 后刘海区会露出未压暗的背景，
   * 形成一道「顶部安全区空白」。统一用 _bgFullRect 延伸即可消除断层。
   * 只画一个矩形，不碰 save/restore；无安全区环境退化为 [0,h]，行为不变。
   */
  _drawModalScrim(color) {
    const { ctx } = this;
    const full = this._bgFullRect();
    ctx.fillStyle = color;
    ctx.fillRect(0, full.y, this.screenWidth, full.h);
  }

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
    // 背景不受安全区影响：顶/底延伸进刘海与 home indicator 区，铺满物理全屏
    const full = this._bgFullRect();

    // 兜底底色：底图未加载 / 加载失败时不能露出白底
    ctx.fillStyle = SUBPAGE_BG_FALLBACK;
    ctx.fillRect(0, full.y, w, full.h);

    // 路线 A：默认底图来自主界面共享组件 C/Background 的 Ardot spec；
    // 指定 bgKey 或显式 artAlpha 的界面仍走原路径，spec 缺失时同样回退。
    let drawn = false;
    if (!bgKey && artAlpha === undefined && a > 0 && ArdotSpecRenderer.enabled) {
      drawn = ArdotSpecRenderer.renderChrome(this, 'background', null);
    }
    if (!drawn) drawn = a > 0 && this._art(bgKey || this._screenBgKey(), 0, full.y, w, full.h, { fit: 'cover', alpha: a });
    if (!drawn) {
      // 底图缺失时退化为一层夜景渐变，至少保持「深底 + 云白卡」的对比关系
      if (typeof ctx.createLinearGradient === 'function') {
        const fb = ctx.createLinearGradient(0, full.y, 0, full.y + full.h);
        fb.addColorStop(0, '#0B1424');
        fb.addColorStop(0.55, '#16243A');
        fb.addColorStop(1, '#0A1220');
        ctx.fillStyle = fb;
      } else {
        ctx.fillStyle = SUBPAGE_BG_FALLBACK;
      }
      ctx.fillRect(0, full.y, w, full.h);
    }

    // 压暗层：中段留亮（保住远山与雾面层次），两端沉下去托住资源栏与底部按钮
    if (typeof ctx.createLinearGradient === 'function') {
      const veil = ctx.createLinearGradient(0, full.y, 0, full.y + full.h);
      veil.addColorStop(0, 'rgba(6, 14, 28, 0.52)');
      veil.addColorStop(0.42, 'rgba(6, 14, 28, 0.24)');
      veil.addColorStop(0.72, 'rgba(6, 14, 28, 0.34)');
      veil.addColorStop(1, 'rgba(6, 14, 28, 0.58)');
      ctx.fillStyle = veil;
    } else {
      ctx.fillStyle = 'rgba(6, 14, 28, 0.34)';
    }
    ctx.fillRect(0, full.y, w, full.h);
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
    const font = `bold ${fontSize}px "SourceHanSansSC"`;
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
   * 模态遮罩之后重绘顶栏：当前界面右上角标题胶囊。
   * 只重绘本帧已经画过的元素，不改几何、不改命中；每帧统一调用，避免阴影重复叠加。
   * 2026-12-08：大厅设置按钮改为唯一素材版（drawLobby 内 lobby_setting_base + hud_setting），
   * 程序化小按钮已移除，故此处不再重绘设置按钮。
   */
  redrawTopChrome(gameState) {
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
    ctx.fillText(text, x + 8, y);
    if (o.hint) {
      ctx.textAlign = 'right';
      ctx.fillStyle = onLight ? 'rgba(22,48,79,0.45)' : ON_DARK.hint;
      ctx.font = '9px "SourceHanSansSC"';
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
      ctx.font = `bold ${labelFont}px "SourceHanSansSC"`;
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
    ctx.font = `bold ${labelFont}px "SourceHanSansSC"`;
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
    ctx.font = 'bold 15px "SourceHanSansSC"';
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
      ctx.font = isActive ? 'bold 13px "SourceHanSansSC"' : '12px "SourceHanSansSC"';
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
      ctx.font = `${o.compact ? 11 : 13}px "SourceHanSansSC"`;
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
        ctx.font = `${Math.round(iconS * 0.42)}px "SourceHanSansSC"`;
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
    this._fitText(String(d.name || ''), tx, y + 16, tw, 12);
    if (d.desc) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px "SourceHanSansSC"';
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
      ctx.font = 'bold 10px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.button), bx + btnW / 2, by + btnH / 2 + 1);
      ctx.textAlign = 'left';
    } else if (d.price) {
      ctx.fillStyle = UI_THEME.gold;
      ctx.font = 'bold 11px "SourceHanSansSC"';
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
      ctx.font = 'bold 10px "SourceHanSansSC"';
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
        ctx.font = `${Math.round(iconS * 0.42)}px "SourceHanSansSC"`;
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
    ctx.font = 'bold 9px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.fillText(max ? 'MAX' : `Lv${d.level || 1}`, bgx + badgeW / 2, bgy + badgeH / 2 + 1);
    ctx.textAlign = 'left';
    // 底部花费条
    const barW = cw - 24, barH = 22, barX = x + 12, barY = y + ch - barH - 10;
    if (locked) {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: 'rgba(90,130,175,0.22)', flat: true });
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '10px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.fillText('前置未解锁', barX + barW / 2, barY + barH / 2 + 1);
    } else if (max) {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: 'rgba(74,222,128,0.22)', flat: true });
      ctx.fillStyle = '#4ADE80';
      ctx.font = '10px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.fillText('已满级', barX + barW / 2, barY + barH / 2 + 1);
    } else {
      this._cardBg({ x: barX, y: barY, w: barW, h: barH, r: 7 },
        { tint: UI_THEME.gold, flat: true });
      ctx.fillStyle = '#4A2A00';
      ctx.font = 'bold 10px "SourceHanSansSC"';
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
      ctx.font = 'bold 9px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('锁', x + 16, y + ch / 2 + 1);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = premium ? NIGHT.hint : (claimable ? NIGHT.title : NIGHT.body);
    ctx.font = `${claimable ? 'bold ' : ''}10px "SourceHanSansSC"`;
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
    ctx.font = 'bold 13px "SourceHanSansSC"';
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
    this._fitText(self ? '我' : String(d.name || ''), tx, y + ch / 2 - 7, Math.max(20, cw - (tx - x) - 90), 12);
    if (d.sub) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px "SourceHanSansSC"';
      this._fitText(String(d.sub), tx, y + ch / 2 + 9, Math.max(20, cw - (tx - x) - 90), 9);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = self ? UI_THEME.gold : '#7FC9EC';
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.fillText(String(d.level), lx + 30, y + 21);
      ctx.textAlign = 'left';
    }
    this._progressBar({ x: x + 16, y: y + ch - 22, w: cw - 32, h: 10 }, d.ratio || 0,
      { color: d.color || UI_THEME.skyDeep });
    if (d.ratioText) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '9px "SourceHanSansSC"';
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
        ctx.save(); ctx.font = `${fs}px "SourceHanSansSC"`;
        const mw = ctx.measureText(t); ctx.restore();
        return mw && mw.width ? mw.width : String(t).length * fs;
      }
      return String(t).length * fs * 0.9;
    };
    while (fs > 8 && measure(text) > maxW) fs -= 1;
    ctx.save();
    ctx.font = `bold ${fs}px "SourceHanSansSC"`;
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
      ctx.font = 'bold 34px "SourceHanSansSC"';
      ctx.fillText(o.icon || '▤', cx, cy);
    }
    ctx.fillStyle = onLight ? 'rgba(22,48,79,0.58)' : (o.card ? NIGHT.title : ON_DARK.body);
    ctx.font = 'bold 12px "SourceHanSansSC"';
    ctx.fillText(text, cx, cy + 34);
    if (o.hint) {
      ctx.fillStyle = onLight ? 'rgba(22,48,79,0.40)' : (o.card ? NIGHT.hint : ON_DARK.hint);
      ctx.font = '10px "SourceHanSansSC"';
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
    // Ardot 设计稿覆盖：命中时用 Ardot 的矩形替换代码计算矩形（未命中原样透传）。
    // 传入代码绘制矩形用于「同一素材多次绘制」的几何最近邻匹配；
    // 返回的尺寸已按同比放大比例还原成代码尺寸（Ardot 侧用素材原始像素）。
    const o = ArdotLayout.art(key, x, y, w, h);
    if (o) return ArtSystem.draw(this.ctx, key, o.x, o.y, o.w, o.h, opts);
    return ArtSystem.draw(this.ctx, key, x, y, w, h, opts);
  }

  /** 当前界面应使用的背景 key */
  _screenBgKey() {
    return SCREEN_BG[this._curScreen] || SCREEN_BG.playing;
  }

  /** 界面清屏后叠加占位底图（cover 等比裁切，正式素材可设 alpha=1） */
  _drawBackdrop(w, h, alpha) {
    const a = alpha === undefined ? ArtSystem.alpha : alpha;
    // 背景不受安全区影响：顶/底延伸进刘海与 home indicator 区，铺满物理全屏
    const full = this._bgFullRect();
    // 路线 A：大厅满不透明底图来自共享组件 C/Background 的 Ardot spec；
    // 半透明氛围叠层（alpha !== 1）仍走原路径，spec 缺失时同样回退。
    let ok = false;
    if (a === 1 && ArdotSpecRenderer.enabled) {
      ok = ArdotSpecRenderer.renderChrome(this, 'background', null);
    }
    if (!ok) ok = this._art(this._screenBgKey(), 0, full.y, w, full.h, { fit: 'cover', alpha: a });

    // === 氛围叠层：bg/* 与 tiles/* 共 16 张按「界面 + 本局布局」选择 ===
    // 全部为低不透明度叠加，不删改任何既有绘制；未启用 / 图片失败静默跳过。
    if (!this._artEnabled || this._artLayerEnabled === false) return ok;
    const scale = typeof this._artLayerAlpha === 'number' ? this._artLayerAlpha : 1;
    if (scale <= 0) return ok;

    // 1) 界面专属氛围底图（lobby_fg / gacha_circle / bp_banner / panel_bg）
    const sceneBg = BG_BY_SCREEN[this._curScreen];
    if (sceneBg && ART_INDEX[sceneBg]) {
      this._art(sceneBg, 0, full.y, w, full.h, { fit: 'cover', alpha: 0.12 * scale });
    }

    // 2) 战斗态：按本局 layoutId 选 5 套地图色调（bg + tiles 各一张）+ 领土边界纹理
    if (this._curScreen === 'playing') {
      const tone = BATTLE_TONE_BY_LAYOUT[this._layoutId];
      if (tone && tone[0] && ART_INDEX[tone[0]]) {
        // 2026-12-29 清理：tiles/territory_tone_* 与 bg/battle_tone_* 为同图重复副本
        // （且 tiles/ 前缀被水印拦截原本也不绘制），已删除，只保留 bg 版单层叠加。
        this._art(tone[0], 0, full.y, w, full.h, { fit: 'cover', alpha: 0.10 * scale });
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
  /**
   * 建筑静态图 key：按 type/level 精确构造，不做模糊匹配。
   * 兵营若有 unitId（玩家上阵抽中 / 敌方补映射），优先显示该兵种专属兵营图；
   * 无 unitId 时回落 Lv1~4 通用骨架图。
   * @param {string} unitId 兵种 id（字符串，如 swordsman），可选
   */
  buildingArtKey(type, level, isEnemy, unitId) {
    if (type === 'barracks') {
      const artIdx = unitId ? (getUnitArtIndex(unitId) || 0) : 0;
      if (artIdx >= 1 && artIdx <= 40) {
        return ART_PREFIXES.barracksUnit + String(artIdx).padStart(2, '0');
      }
      return ART_PREFIXES.barracks + String(Math.max(1, Math.min(4, level || 1)));
    }
    if (type === 'arrow_tower') return ART_HOOKS.tower;
    if (type === 'gold_mine') return ART_HOOKS.mine;
    if (type === 'headquarters') return isEnemy ? ART_HOOKS.hqEnemy : ART_HOOKS.hqAlly;
    return null;
  }

  /**
   * 建筑贴图：按 type/level 精确构造 key（帧动画按同一 key 派生 bld_<base>_core_v2）。
   */
  _artBuilding(type, level, isEnemy, x, y, size, unitId) {
    const key = this.buildingArtKey(type, level, isEnemy, unitId);
    if (!key || !ART_INDEX[key]) return false;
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
    ctx.font = `bold ${o.fontSize || 14}px "SourceHanSansSC"`;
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
    ctx.font = `${o.bold === false ? '' : 'bold '}${fontSize}px "SourceHanSansSC"`;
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
   * name ∈ ruin / medalGold / settingNotify / tutorialHalo / backPressed
   */
  _artFx(name, x, y, w, h, alpha) {
    const FX_KEYS = {
      ruin: ART_HOOKS.ruin,
      medalGold: ART_HOOKS.medalGold,
      settingNotify: ART_HOOKS.settingNotify,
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
    // Ardot 覆盖层：同步当前界面，并在启用时把 ctx 换成带覆盖的代理
    // （只拦截 fillRect/strokeRect/fillText/strokeText，其余原样透传；未启用时 ctx 不变）
    ArdotLayout.setScreen(this._curScreen);
    if (ArdotLayout.enabled && !this._ardotWrapped) {
      this.ctx = ArdotLayout.wrap(this.ctx);
      this._ardotWrapped = true;
    }
    this._curGameStatus = (gameState && gameState.gameStatus) || 'playing';
    // 本局棋盘布局 id（供 bg/battle_tone_* 5 套色调选图）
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
    // 合规拦截层：仅未成年人时段/时长拦截，画在设置窗口之上、安全区包裹之内
    // 适龄提示确认弹窗已于 2026-12-10 移除，适龄信息只在 Loading 页展示
    if (gameState.compliance && gameState.compliance.blocked) {
      this._drawComplianceOverlay(gameState);
    }
    // 顶栏在「资源栏暗条 / 模态遮罩」之后统一重绘一次，保证标题永远位于所有顶部遮罩之前。
    // 之前仅在 _modalDimActive 时才重绘，导致常驻的资源栏暗条（_drawResourceBar 的 0.55 深条）
    // 把标题压暗——这才是「标题在遮罩下面」的根因。无模态时也重绘，几何同源、无位移。
    this.redrawTopChrome(gameState);
    this._modalDimActive = false;
    ctx.restore();

    // 刘海黑底（顶部）
    /*if (top > 0) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, top);
    }
    // home indicator 黑底（底部）：内容区底 = top + hInner，物理屏底再往下 bottom 像素
    if (bottom > 0) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, top + h, w, bottom);
    }*/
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
      case 'deploy_select': {
        this.drawDeploySelect(gameState);
        // 统一资源栏在界面(含兵种详情/招募/羁绊弹窗)之后叠加，弹窗打开时依然可见
        this._drawResourceBar(gameState);
        // 底栏与大厅统一走同一条路径（规范 R6.1）：底板/分隔线来自共享 chrome spec，
        // 按钮图标/文字/选中态由代码按 lobbyNavMetrics 适配绘制，与点击命中同源。
        // 注意：renderDeploy 已跳过 spec 里的 bind:bottomNav，这里不会重复绘制（R5.2）。
        this._drawLobbyNav(gameState, 3); // 底栏常驻：布阵选中；替代原返回按钮
        this._drawTutorialOverlay(gameState, inputSystem);
        return;
      }
      case 'tech_panel':
        this.drawTechPanel(gameState);
        this._drawResourceBar(gameState);
        this._drawLobbyNav(gameState, 4); // 底栏常驻：科技选中；替代原返回按钮
        return;
      case 'shop':
        this.drawShop(gameState);
        this._drawResourceBar(gameState);
        this._drawLobbyNav(gameState, 0); // 底栏常驻：商店选中；替代原返回按钮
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
        this._drawLobbyNav(gameState, 1); // 底栏常驻：招募选中；替代原返回按钮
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
    // 开局保护计数：前 30 帧内首次见到的建筑视为开局已有，不播 build 揭晓动画
    if (this._animWarmup > 0) this._animWarmup--;
    const { map, players, marchGroups } = gameState;

    // 清屏：底色同样铺满物理全屏，安全区不露底（背景不受安全区影响）
    const full = this._bgFullRect();
    ctx.fillStyle = '#1a202c';
    ctx.fillRect(0, full.y, this.screenWidth, full.h);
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

    // 绘制建筑受击/摧毁帧动画
    this._drawBuildingAnims(Date.now());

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
    // 路线 A：顶部资源栏由主界面共享组件 C/TopBar 的 Ardot spec 驱动，
    // Ardot 里改底板/图标/文字几何、颜色后重新导出即可生效；spec 缺失时回退下方硬编码。
    if (ArdotSpecRenderer.enabled && ArdotSpecRenderer.renderChrome(this, 'topBar', gameState)) return;
    const { ctx } = this;
    const w = this.screenWidth;
    const profile = gameState.profile || {};

    // 2026-12-08：统一资源栏改用大厅素材布局（ui/lobby_resource 底板 + icons/currency_* + 大号数字），
    // 与 drawLobby 原资源栏同源；大厅内那份重复绘制已删除，避免叠画。
    // 设计稿 1206 → 逻辑宽等比换算，与 drawLobby 的 S/px 保持一致。
    const S = w / 1206;
    const px = (v) => Math.round(v * S);
    const art = (key, x, y, bw, bh, alpha = 1) => this._art(key, x, y, bw, bh, { alpha });

    const resVals = [
      { key: 'coin', v: profile.gold ?? 0, icon: 'icons/currency_coin' , x: px(15)},
      { key: 'gem', v: profile.diamond ?? 0, icon: 'icons/currency_gem' , x: px(45)},
      { key: 'stardust', v: profile.stardust ?? 0, icon: 'icons/currency_stardust' , x: px(30)},
    ];
    // 2026-12-08(2)：底框与图标按素材原始尺寸绘制（底框 247×68、图标 90×90，
    // 均为设计稿像素，经 px() 等比换算到逻辑屏），不再拉伸底框 / 缩小图标。
    // 图标左缘与底框左缘对齐并垂直居中（图标完整落在框内），数字在底框内靠右。
    const rbW = px(247), rbH = px(68), rbGap = px(72), rbY = px(32);
    const icS = px(90);                  // 图标原始边长（正方形，源文件 90×90）
    const rbX0 = px(24);                 // 底框左缘距屏幕 px(24)，图标左缘与之对齐
    for (let i = 0; i < 3; i++) {
      const r = resVals[i];
      const x = rbX0 + i * (rbW + rbGap);
      const cy = rbY + rbH / 2;
      art('ui/lobby_resource', x, rbY, rbW, rbH, 1);
      art(r.icon, x - r.x, cy - icS / 2, icS, icS, 1);
      ctx.save();
      ctx.font = `bold ${px(40)}px "SourceHanSansSC"`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ['#FFD23F', '#5BB8E8', '#C485FF'][i];
      ctx.fillText(String(r.v), x + rbW - px(30), cy);
      ctx.restore();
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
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
    ctx.font = 'bold 13px "SourceHanSansSC"';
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
      ctx.font = '10px "SourceHanSansSC"';
      ctx.fillText(cost + '金', x, y + 12);
    }

    // 可翻格待机：六边形边缘微光呼吸（tile_idle 4 帧循环，整体低 alpha ≤0.14，不抢建筑/费用信息）
    const idle = tileIdleFrame(Date.now());
    this._art(idle.key, x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2,
      { alpha: 0.14, fit: 'contain', crop: idle.crop });
  }

  /**
   * 绘制已翻转格子
   */
  drawFlippedTile(tile, x, y, map, gameState) {
    const { ctx } = this;
    const color = this._tileOwnerColor(tile.owner, gameState);
    // 易主扫光触发：渲染层对比 tile.owner 变化（首次见到只登记不播，不改玩法数据）
    const now = Date.now();
    let ownerRec = this._tileOwnerAnim.get(tile);
    if (!ownerRec) {
      ownerRec = { owner: tile.owner, at: 0 };
      this._tileOwnerAnim.set(tile, ownerRec);
    } else if (ownerRec.owner !== tile.owner) {
      ownerRec.owner = tile.owner;
      ownerRec.at = now;
    }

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
      ctx.font = 'bold 30px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // 先落投影再贴图：投影接触点在建筑底部
      this._drawBuildingGroundShadow(x, ART_CY + ART_SIZE * 0.42, ART_SIZE);
      // 贴图优先：BL-01/02 建筑图标；翻格后建筑首次出现时先播 build 6 帧（基准批-v4）
      const _bldUnitId = building.unitData && building.unitData.unitId;
      const _bldKey = this.buildingArtKey(building.type, building.level, false, _bldUnitId);
      if (!this._drawBuildingRevealAnim(tile, _bldKey, x, ART_CY, ART_SIZE)
          && !this._artBuilding(building.type, building.level, false, x, ART_CY, ART_SIZE, _bldUnitId)) {
        ctx.fillText(icon, x, ART_CY);
      }

      // 产出微光（基准批 v4.2）：不再在此常驻绘制。金矿每产出一波金币由 EconomySystem 记一次
      // 事件、Game 调 triggerBuildingAnim(..., 'produce') 播一次 8 帧微光（播完即散），
      // 兵营/大本营不再常亮底座（用户反馈「不要所有建筑正在产出都有」）。

      // 2026-12-04：移除建筑下方 Lv 文字。兵营属性兵种化后地块 lv 只作 maxQuality 门槛，
      // 金矿属性也来自局外强化，建筑上的等级数字已无玩法含义且会显示 Lv0。

      // HP条
      if (building.currentHp < building.maxHp) {
        this.drawHPBar(x, y - HEX_SIZE + 4, building.currentHp / building.maxHp, HEX_SIZE * 0.8);
      }

      // 建筑底部常驻「产出进度条」（2026-12-11 修复可见性 + 兵营语义）。
      // 旧版画在 y + HEX_SIZE - 6（≈y+46），但尖顶格纵向半高 = HEX_SIZE*HEX_FLATTEN ≈ 36.8，
      // 46 已越过本格底尖落进下一行格子范围，被 drawMap 后绘制的相邻格覆盖 → 截图里完全看不见。
      // 新位置 y + HEX_SIZE*0.5（≈y+26）：在建筑贴图底(y+18)与底尖(y+36.8)之间的格内安全区，
      // 宽度按该高度的格宽收窄到 0.6·HEX_SIZE，避免两端超出斜边。
      // 语义：金矿/主城 = 下一枚金币(goldBuffer)；兵营 = 当前这一队生产进度(warriorBuffer/编队阈值)；箭塔不绘制。
      const ownerPlayer = gameState?.players?.find(p => p.id === tile.owner);
      const production = this._buildingProductionProgress(building, ownerPlayer?.groupThresholdReduction || 0);
      if (production) {
        this.drawProgressBar(x, y + HEX_SIZE * 0.5, production.progress, HEX_SIZE * 0.6, production.color);
      }
    } else {
      // 空地
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.font = '10px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('~', x, y);
    }

    // 易主扫光：4 帧透明底光效，叠在格子与建筑之上（不遮挡血条/进度条之上的信息）
    if (ownerRec.at > 0) {
      const capElapsed = now - ownerRec.at;
      if (capElapsed >= 0 && capElapsed < 334) {
        const cap = tileCaptureFrame(capElapsed);
        this._art(cap.key, x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2,
          { alpha: 0.85, fit: 'contain', crop: cap.crop });
      }
    }
  }

  /**
   * 绘制翻转动画中的格子（基准批 v4.6：真 3D 石板绕「水平中轴」翻转）
   *
   * 模型：把格子当成一块有厚度的六边形石板（真实厚度 slabH = 贴图实测侧壁 sideH / cosα），
   * 绕穿过砖体中心的屏幕水平轴翻 180°，相机俯角 α = asin(HEX_FLATTEN) = 45°（棋盘六边形
   * 的压扁率就是这台相机的投影）。世界坐标 X 右 / Y 朝镜头（屏幕下）/ Z 上，绕 X 轴转 -θ
   * （远侧/顶边抬起、朝镜头翻过来；v4.7 按用户反馈「翻转方向反了」把旋转方向反过来）后：
   *   屏幕 y = -Y·q - (Z-slabH/2)·c - (slabH/2)·cosα   （+sideH 对齐静止石砖）
   *   其中 q = -sin(θ+α)、c = cos(θ+α)
   *   → 砖面纵向投影系数 = |sin(θ+α)| / sinα：
   *       θ=0        1.0    （=静止石砖，轮廓/贴图完全重合）
   *       θ=45°      1.414  （顶面正对镜头：满高，砖面朝镜头掀起来）
   *       θ=90°      1.0    （砖体竖直立起：顶面朝向镜头）
   *       θ=135°     0      （砖面正侧对镜头：只剩一条满厚侧壁 slabH，此刻换面）
   *       θ=180°     1.0    （落平，翻开面朝上，与 drawFlippedTile 无跳变）
   *   旧版（v4.5）只按 |cosθ| 纵向压扁：面始终正对镜头、从不侧立也从不正对，读不出旋转角度。
   *   透视 m = camD/(camD + depth·sinθ)：两端归 1（与静止六边形无跳变），中段才有近大远小 trapezoid。
   * 立体感来源：
   *   ① 顶面/底面 12 个投影顶点的凸包 = 石板外轮廓，内部填侧壁渐变（横向石砖明暗 + 立起纵向受光）；
   *   ② 只画当前朝向镜头的那一面（θ<180°-α 顶面=背面石砖，之后底面=翻开面），「面→侧壁→新面」由几何自然给出；
   *   ③ 可见面内容（石砖贴图/阵营色/剪影/揭晓扫光）画在「随投影系数纵向伸缩」的坐标系里，裁到面轮廓；
   *   ④ 中段抬升 sinθ·0.5·HEX、放大 1.12、阴影缩小。
   * 时间轴（v4.6）：正弦缓动 p = (1-cos(π·progress))/2，f(0.5)=0.5 —— 随机格 roll 时机（isFlipping≥0.5）
   *   与换面时机不变。旧 cubic 缓动 0~30% 进度内只转 18°、整段翻转挤在约 1/3 的帧里（帧数不够表现过程）。
   * 只改绘制层，不动 tile.isFlipping 的线性数据语义。
   */
  drawFlippingTile(tile, x, y, map, gameState) {
    const { ctx } = this;
    const progress = tile.isFlipping;

    // ① 时间轴：正弦缓动（起步/落定慢、中段匀）→ 0.75s/60fps 的 45 帧里约 2/3 的帧都在中间角度
    const p = 0.5 * (1 - Math.cos(Math.PI * progress));
    const theta = p * Math.PI;

    // ② 几何：全部在函数内由 solidBoardMetrics() / HEX_SIZE 现算（模块顶层算会 NaN）
    const board = solidBoardMetrics();
    const sinA = HEX_FLATTEN;                        // 相机俯角正弦（= 棋盘六边形 y 压扁率）
    const cosA = Math.sqrt(Math.max(1e-4, 1 - sinA * sinA));
    const alpha = Math.atan2(sinA, cosA);
    const slabH = board.sideH / cosA;                // 石板真实厚度：静止投影 = 贴图实测侧壁
    const c = Math.cos(theta + alpha);
    const q = -Math.sin(theta + alpha);              // 绕 X 轴转 -θ：q<0 顶面朝镜头（背面）；q>0 底面朝镜头（翻开面）
    const front = q > 0;
    const kFace = Math.abs(q) / sinA;                // 可见面纵向投影系数（静止 = 1）
    const perspAmt = Math.sin(theta);                // 透视强度：两端 0、中段最大
    const camD = HEX_SIZE * 5;
    const liftEnv = Math.sin(theta);                 // 抬升/放大包络：0→1→0
    const lift = liftEnv * HEX_SIZE * 0.5;
    const zoom = 1 + liftEnv * 0.12;
    const settleT = Math.max(0, (progress - 0.86) / 0.14);
    const settle = 1 + Math.sin(settleT * Math.PI) * 0.045;   // 落定回弹
    const k = zoom * settle;

    // 投影：世界 (X,Y,Z) → 屏幕（相对格子中心；+sideH 让 θ=0 的顶面正好落在静止位置）
    const proj = (X, Y, Z) => {
      const sy = -Y * q - (Z - slabH / 2) * c - (slabH / 2) * cosA + board.sideH;
      const depth = -Y * c + (Z - slabH / 2) * q;
      const m = camD / (camD + depth * perspAmt);
      return { x: X * m, y: sy * m };
    };
    const world = [];
    for (let i = 0; i < 6; i++) {
      const ang = Math.PI / 3 * i + Math.PI / 6;
      world.push({ X: HEX_SIZE * Math.cos(ang), Y: HEX_SIZE * Math.sin(ang) });
    }
    const topCap = world.map(v => proj(v.X, v.Y, slabH));
    const botCap = world.map(v => proj(v.X, v.Y, 0));
    const hull = convexHull(topCap.concat(botCap));
    const cap = front ? botCap : topCap;
    const capC = proj(0, 0, front ? 0 : slabH);
    const tracePath = (pts) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
    };

    // ③ 接地阴影：离地越高越小越淡
    ctx.save();
    ctx.globalAlpha = 0.34 * (1 - liftEnv * 0.55);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x, y + HEX_SIZE * 0.46,
      HEX_SIZE * 0.78 * (1 - liftEnv * 0.34), HEX_SIZE * 0.2 * (1 - liftEnv * 0.34),
      0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y - lift);
    ctx.scale(k, k);

    // ④ 侧壁（12 顶点凸包 - 可见面 = 朝镜头的侧面）：横向石砖明暗 + 立起纵向受光（上亮下沉）
    tracePath(hull);
    {
      const side = ctx.createLinearGradient(-HEX_SIZE, 0, HEX_SIZE, 0);
      side.addColorStop(0, '#4b5b65');
      side.addColorStop(0.32, '#556570');
      side.addColorStop(0.6, '#4b5b65');
      side.addColorStop(0.78, '#39454f');
      side.addColorStop(1, '#2b3740');
      ctx.fillStyle = side;
      ctx.fill();
      if (liftEnv > 0.02) {
        let minY = Infinity, maxY = -Infinity;
        for (const pt of hull) {
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
        const vert = ctx.createLinearGradient(0, minY, 0, Math.max(minY + 1, maxY));
        vert.addColorStop(0, `rgba(206,230,255,${(0.34 * liftEnv).toFixed(3)})`);
        vert.addColorStop(0.42, 'rgba(206,230,255,0)');
        vert.addColorStop(1, `rgba(4,9,16,${(0.46 * liftEnv).toFixed(3)})`);
        ctx.fillStyle = vert;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(10,16,26,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // ⑤ 可见面：先按投影后的多边形铺底色，再在「随投影系数伸缩」的坐标系里画砖面内容（裁到面轮廓）
    const color = this._tileOwnerColor(tile.owner, gameState);
    tracePath(cap);
    ctx.fillStyle = front ? this.lightenColor(color, 0.15) : TILE_BACK_COLOR;
    ctx.fill();
    ctx.save();
    tracePath(cap);
    ctx.clip();
    ctx.translate(capC.x, capC.y);
    ctx.scale(1, Math.max(0.03, kFace));

    if (!front) {
      // 背面（未翻开面）：暗石砖，保留与相邻可翻格同族的石砖质感
      this._artHex(ART_HOOKS.hexBright, 0, 0, 0.62);
    } else {
      // 正面（翻开面）：与 drawFlippedTile 的底色顺序一致，落定无跳变
      this._artHex(ART_HOOKS.hexBright, 0, 0);
      this._drawTileOwnerTint(0, 0, color);
      // 建筑剪影：仅翻出正面时绘制
      if (tile.presetBuilding) {
        let silType = '?';
        let silColor = '#fbbf24';
        const pb = tile.presetBuilding;
        if (pb.type !== 'random' && pb.type !== 'empty') {
          silType = pb.type;
          const cfg = BUILDING_CONFIG[silType];
          const lc = cfg ? (cfg[pb.level || 1] || cfg[1]) : null;
          silColor = lc ? this.lightenColor(lc.color, 0.42) : '#cbd5e1';
        } else if (tile.isRandomResult && tile.isRandomResult.type !== 'empty') {
          silType = tile.isRandomResult.type;
          const cfg = BUILDING_CONFIG[silType];
          const lc = cfg ? (cfg[tile.isRandomResult.level || 1] || cfg[1]) : null;
          silColor = lc ? this.lightenColor(lc.color, 0.42) : '#cbd5e1';
        }
        // 随机格 roll（progress=0.5）之前正面已露出 → 先显示问号剪影，避免结果在翻转中途突然冒出。
        // 64px：约为精细大图(72)的 0.89 倍，中心上移按同比例，减小翻完瞬间的尺寸/位置跳变
        this._drawBuildingSilhouette(silType, 0, -7, 64, silColor);
      }
    }

    // 揭晓高光：从 roll 时刻起向外掠过的一道亮带，收尾淡出
    if (front) {
      const sweep = (progress - 0.5) / 0.5;
      const sweepAlpha = sweep > 0 ? Math.sin(Math.min(1, sweep) * Math.PI) * 0.3 : 0;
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
    }
    ctx.restore();   // 退出砖面内容（clip + 投影系数坐标系）

    // 可见面描边（画在投影后的真实轮廓上，与透视/侧倾严格贴合）
    tracePath(cap);
    ctx.strokeStyle = front ? color : TILE_BACK_BORDER;
    ctx.lineWidth = front ? 2 : 1;
    ctx.stroke();

    // ⑥ 受光：越侧立越暗（kFace 小）；正对镜头（kFace > 1）提亮；棱边高光随侧立/正对亮起
    const edgeAmt = Math.max(0, 1 - kFace);
    if (edgeAmt > 0.01) {
      tracePath(cap);
      ctx.fillStyle = `rgba(9,14,24,${(0.38 * edgeAmt).toFixed(3)})`;
      ctx.fill();
    }
    const faceOn = Math.max(0, Math.min(1, (kFace - 1) / (1 / sinA - 1)));
    const rim = Math.min(1, Math.max(0.5 * edgeAmt, 0.42 * faceOn));
    if (rim > 0.02) {
      tracePath(cap);
      ctx.strokeStyle = `rgba(255,244,214,${rim.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }

  /** 每局开局清空角色动画状态，避免上一局残留队伍被误判为死亡出虚影；同步清建筑/地块动画缓存 */
  resetUnitActors() {
    this._unitActors.clear();
    this._deathGhosts.length = 0;
    this._buildingAnims.length = 0;
    this._tileRevealAt = new WeakMap();
    this._tileOwnerAnim = new WeakMap();
    // 开局 warmup：前 30 帧内首次见到的建筑视为「开局已有」，不播 build 动画
    this._animWarmup = 30;
  }

  /**
   * 建筑揭晓 build 动画（6 帧 / 500ms）：翻格后建筑首次被绘制时播放。
   * 开局已有建筑（warmup 窗口内首次见到）记为 0 不播；返回 true 表示已用帧图绘制。
   */
  _drawBuildingRevealAnim(tile, artKey, x, y, size) {
    if (!artKey || !tile) return false;
    let at = this._tileRevealAt.get(tile);
    if (at === undefined) {
      at = this._animWarmup > 0 ? 0 : Date.now();
      this._tileRevealAt.set(tile, at);
    }
    if (!at) return false;
    const elapsed = Date.now() - at;
    if (elapsed < 0 || elapsed >= 500) return false;
    const anim = buildingCoreFrame(artKey, 'build', elapsed);
    if (!anim || !anim.key) return false;
    return this._art(anim.key, x - size / 2, y - size / 2, size, size,
      { alpha: 0.95, fit: 'contain', crop: anim.crop });
  }

  /**
   * 触发建筑帧动画（由 CombatSystem / TowerSystem / Game 调用，世界坐标）：
   * hit 受击 3f / destroy 摧毁 6f（按静态建筑 key 取 bld_<base>_core_v2）；
   * fire 箭塔开火 8f / produce 金矿产出波微光 8f（building_fx）。
   * 队列上限 8，避免多队同时攻城时堆积。
   * @param {string} artKey 建筑静态图 key（如 'buildings/tower'）；缺省时 fire 回退箭塔图集，hit/destroy 不播
   */
  triggerBuildingAnim(x, y, buildingType, state, artKey) {
    if (!x || !y) return;
    const st = state === 'destroy' ? 'destroy'
      : (state === 'fire' ? 'fire' : (state === 'produce' ? 'produce' : 'hit'));
    const now = Date.now();
    const limitOf = (s) => (s === 'destroy' ? 720
      : (s === 'fire' || s === 'produce' ? 666 : 300));
    this._buildingAnims = this._buildingAnims.filter(a => now - a.bornAt < limitOf(a.state));
    if (this._buildingAnims.length >= 8) this._buildingAnims.shift();
    const key = artKey || (st === 'fire' ? ART_HOOKS.tower : null);
    this._buildingAnims.push({ x, y, type: buildingType, state: st, artKey: key, bornAt: now });
  }

  /** 绘制建筑受击/摧毁/开火/产出波帧动画（2.5D 世界空间，按 y 排序，叠在队伍之后） */
  _drawBuildingAnims(now) {
    if (!this._buildingAnims || !this._buildingAnims.length) return;
    const { ctx } = this;
    const kept = [];
    for (const a of this._buildingAnims) {
      const elapsed = now - a.bornAt;
      const isDestroy = a.state === 'destroy';
      const isFire = a.state === 'fire';
      const isProduce = a.state === 'produce';
      const limit = isDestroy ? 720 : (isFire || isProduce ? 666 : 300);
      if (elapsed >= limit) continue;
      kept.push(a);
      const size = 72;
      const p = elapsed / limit;
      ctx.save();
      if (isDestroy) {
        ctx.globalAlpha = Math.max(0, 1 - Math.max(0, (p - 0.6) / 0.4));
      }
      if (isFire) {
        // 开火爆光（v4.2 缩小）：1.5×HEX_SIZE≈78px，冲击环≈74px 略大于 72px 塔身，
        // 旧版 2.3×≈120px 溢到邻格（用户反馈「过大了」）。爆心仍是箭塔塔尖。
        const fx = buildingFxFrame('fire', elapsed);
        const fs = HEX_SIZE * 1.5;
        const fy = a.y - HEX_SIZE * 0.98;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        this._art(fx.key, a.x - fs / 2, fy - fs / 2, fs, fs,
          { alpha: 1, fit: 'contain', crop: fx.crop });
        ctx.restore();
      } else if (isProduce) {
        // 金矿产出波微光（v4.2）：每产 1 金币一次，8 帧 666ms 播完即散；落点=金矿底座(y+14)，
        // 前后各做 80ms 淡入 / 180ms 淡出，避免硬切。lighter 叠加保证在金色建筑上可见。
        const pf = buildingFxFrame('produce', elapsed);
        const ps = HEX_SIZE * 1.8;
        const env = Math.min(1, elapsed / 80) * Math.max(0, Math.min(1, (limit - elapsed) / 180));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        this._art(pf.key, a.x - ps / 2, a.y + 14 - ps / 2, ps, ps,
          { alpha: 0.95 * env, fit: 'contain', crop: pf.crop });
        ctx.restore();
      } else if (a.artKey) {
        const anim = buildingCoreFrame(a.artKey, a.state, elapsed);
        this._art(anim.key, a.x - size / 2, a.y - size * 0.75, size, size,
          { alpha: 1, fit: 'contain', crop: anim.crop });
      }
      ctx.restore();
    }
    this._buildingAnims = kept;
  }

  /** 取（或初始化）队伍的动画状态；状态切换时重置该态计时 */
  _unitActorState(group, now) {
    let st = this._unitActors.get(group.id);
    if (!st) {
      st = { bornAt: now, stateAt: now, state: group.state, shot: null, headingX: 0, headingY: 0 };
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
   * 以角色**脚底**为原点画兵种立绘（调用方 translate 到脚底落点）；外层已完成 rotate / scale。
   * unitId 有两种来源：敌方/旧数据给数字序号；玩家兵营走 deploymentBundle，
   * 从 getUnitStats() 继承的是字符串 id（如 'swordsman'）。字符串必须经
   * getUnitArtIndex 映射到 1~40，否则全部回落 01 号，战斗里看不出上阵差异。
   */
  _drawUnitSprite(shot, alpha) {
    const id = typeof shot.unitId === 'number'
      ? shot.unitId
      : (getUnitArtIndex(shot.unitId) || 1);
    const anim = shot.anim;
    const s = UNIT_ACTOR_SIZE;
    // 帧内脚底基线 60/64 → 贴图原点对齐脚底（y 向上为负），换尺寸不用改任何落点。
    const top = -s * UNIT_FOOT_ANCHOR;
    // 帧动画图集（unit_38 幼龙 / unit_01 剑士…，见 ANIM_UNIT_IDS）：按 4×4 单元格裁剪 + 方向翻转；
    // 无图集时回退静态 unit_small_XX，保证 40 兵种全部正常显示。
    if (anim) {
      return this._art(anim.key, -s / 2, top, s, s,
        { alpha, fit: 'contain', crop: anim.crop, flipX: anim.flipX });
    }
    return this._art(pick_unitSmall(id), -s / 2, top, s, s, { alpha });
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
      ctx.translate(gh.x, gh.y + UNIT_FOOT_Y + p * 14);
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

    // 2.5D 深度排序：按 y 从小到大绘制，前方（y 大）队伍自然遮挡后方；
    // 同屏常规 ≤30 队，O(n log n) 开销可忽略，不改 MarchGroup 数据与点击命中。
    const sortedGroups = marchGroups.slice().sort((a, b) => (a.pixelY || 0) - (b.pixelY || 0));

    for (const group of sortedGroups) {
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
      st.shot.anim = null; // 帧动画描述由下方按 8 方向/状态填充，不写回 MarchGroup

      const attackRange = group.getAttackRange ? group.getAttackRange() : 1;
      const isRanged = attackRange > 1;
      const combatStyles = group._combatStyles || group.combatStyles || ['melee'];
      const isMagic = combatStyles.includes('magic');
      const fighting = group.state === 'fighting_warrior' || group.state === 'fighting_building';

      // 基础半径：战士数 + 品质加成（高品质兵种略大）——与圆盘/命中格心距约束同源
      const baseRadius = 10 + Math.min(8, group.warriors / 4) + (quality - 1) * 0.6;

      // === 四态时序：出生 > 攻击 > 移动 ===
      const spawnP = (now - st.bornAt) / UNIT_SPAWN_MS;
      const isSpawn = spawnP < 1;
      const attackP = ((now - st.stateAt) % UNIT_ATTACK_MS) / UNIT_ATTACK_MS;

      // 朝向：优先交战目标，其次「正在前往的路标」，最后兜底 targetPixelX/Y。
      // 注意：真实行军只写 waypoints / waypointIndex（MarchSystem 逐段推进），
      // targetPixelX/Y 仅调试注入时才有值。旧代码直接拿 targetPixelX=0 当目标，
      // 导致所有行军队伍都朝世界原点 (0,0) 取方向——「向上移动」时播成了左上 NW 的图集。
      const ft = group.fightTarget;
      let ddx = 0, ddy = 0;
      if (ft && Number.isFinite(ft.pixelX) && Number.isFinite(ft.pixelY)) {
        ddx = ft.pixelX - x;
        ddy = ft.pixelY - y;
      } else {
        const wp = group.waypoints && group.waypoints[group.waypointIndex];
        if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
          ddx = wp.x - x;
          ddy = wp.y - y;
        } else if (Number.isFinite(group.targetPixelX) && Number.isFinite(group.targetPixelY)) {
          ddx = group.targetPixelX - x;
          ddy = group.targetPixelY - y;
        }
      }
      if (Math.hypot(ddx, ddy) < 0.5) {
        // 已到达/静止：沿用上一帧朝向，避免朝向瞬间跳回默认方向
        ddx = st.headingX || 0;
        ddy = st.headingY || 0;
      } else {
        st.headingX = ddx;
        st.headingY = ddy;
      }
      const dlen = Math.hypot(ddx, ddy) || 1;
      const dirX = ddx / dlen, dirY = ddy / dlen;

      // === 2.5D 8 方向帧动画（有图集的兵种见 AnimAtlasSystem.ANIM_UNIT_IDS：v3 幼龙 38、v5 剑士 01…）===
      const _unitId = typeof st.shot.unitId === 'number'
        ? st.shot.unitId : (getUnitArtIndex(st.shot.unitId) || 1);
      const anim = unitAnimFrame(_unitId, dirOf(ddx, ddy), fighting ? 'attack' : 'move',
        fighting ? ((now - st.stateAt) % UNIT_ATTACK_MS) : (now - st.stateAt));
      st.shot.anim = anim;
      const z = anim ? anim.defaultZ : 0; // 高度轴：sy = y - z，落地影仍贴 y

      // === 落地投影：随离地高度 z 收缩，让角色立在底盘上而不是贴纸飘着 ===
      const shadowScale = 1 - z / 80;
      ctx.save();
      ctx.fillStyle = 'rgba(10,18,32,0.32)';
      ctx.beginPath();
      ctx.ellipse(x, y + baseRadius * 0.62,
        UNIT_ACTOR_SIZE * 0.32 * shadowScale, UNIT_ACTOR_SIZE * 0.09 * shadowScale,
        0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2026-12-11：移除兵种脚下的阵营底盘圆圈与品质描边，立绘资源自身已含完整视觉。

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
        oy = (1 - spawnP) * 8 - z;
      } else if (anim) {
        // 帧动画（基准批 v3）：攻击前扑、振翅起伏、尾巴摆动全部画在帧里，
        // 这里不再叠加前冲/缩放/旋转等程序化变形，只留 2.5D 高度轴。
        ox = 0;
        oy = -z;
        scale = 1;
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
      ctx.translate(x + ox, y + oy + UNIT_FOOT_Y);
      if (rot) ctx.rotate(rot);
      if (scale !== 1) ctx.scale(scale, scale);
      this._drawUnitSprite(st.shot, alpha);
      ctx.restore();

      // 出生扩散环画在角色之上，0.42s 内消失（圆心落在脚底落点，不悬在角色腰上）
      if (isSpawn) this._drawSpawnRing(x, y + UNIT_FOOT_Y, playerColor, spawnP);

      // 立绘可见内容顶边（帧内顶缓冲 2px），血条/品质光晕以它为基准，换贴图尺寸不再飘离头顶
      const unitTopY = y - z + UNIT_FOOT_Y - UNIT_ACTOR_SIZE * (UNIT_FOOT_ANCHOR - UNIT_CONTENT_TOP);
      const unitCenterY = unitTopY + UNIT_ACTOR_SIZE * (UNIT_FOOT_ANCHOR - UNIT_CONTENT_TOP - 0.5);

      // === 品质光晕：极弱，只做边缘提亮，不盖角色 ===
      this._art(pick_qualityGlow(quality), x - UNIT_ACTOR_SIZE / 2 - 6, unitCenterY - (UNIT_ACTOR_SIZE + 12) / 2,
        UNIT_ACTOR_SIZE + 12, UNIT_ACTOR_SIZE + 12, { alpha: 0.12 });

      // === 队伍血条（新增）：比例口径 warriors / max(_initialWarriors, 当前) ===
      const hpMax = Math.max(1, group._initialWarriors || group.warriors || 1);
      const hpRatio = Math.max(0, Math.min(1, (group.warriors || 0) / hpMax));
      this.drawUnitHPBar(x, unitTopY - 7, hpRatio, baseRadius * 2 + 8, qColor);

      // 2026-12-11：移除立绘下方的生命数量文字；耐久信息仍由上方队伍血条表达。
      // === 战斗状态标记 ===
      if (fighting) {
        ctx.save();
        ctx.font = 'bold 14px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f87171';
        ctx.fillText('⚔', x + baseRadius + 8, unitTopY - 4);
        ctx.restore();
      }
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
   * 建筑底部「产出进度」。返回 null 表示该建筑不显示进度条（箭塔等）。
   *
   * 金矿/主城：EconomySystem 每帧按 goldRate*dt 累积 goldBuffer，满 1 扣 1，
   *   小数部分就是「下一次产 1 金币」的进度 → 直接取 goldBuffer 小数。
   * 兵营：warriorBuffer 每帧累加 warriorRate*dt，攒够「编队阈值」就生成一队并清空。
   *   用户口径要的是「当前这一队的生产进度」= warriorBuffer / 实际编队阈值（0→1 走满即出一队），
   *   而不是旧版的「下一名单兵」小数部分。阈值口径必须与 EconomySystem.update 完全一致：
   *   effectiveThreshold = max(3, groupThreshold - groupThresholdReduction)（兽族3阶羁绊减 2）。
   */
  _buildingProductionProgress(building, groupThresholdReduction = 0) {
    if (!building || building.type === 'arrow_tower') return null;
    // 仅用于绘制，保留 3 位小数即可；避免浮点值出现 0.30000000000000004 的抖动。
    const frac = (value) => {
      const raw = Math.max(0, Number(value) || 0);
      return Math.round((raw - Math.floor(raw)) * 1000) / 1000;
    };

    // 主城与金矿都产金币；主城即使带其他速率口径，也优先按金币进度表达。
    if (building.type === 'headquarters' || building.producesGold?.()) {
      return { progress: frac(building.goldBuffer), color: '#fbbf24' };
    }

    // 兵营：当前这一队的生产进度，分母取与 EconomySystem 同源的实际编队阈值。
    if (building.producesWarriors?.()) {
      const threshold = Math.max(3, (building.groupThreshold || 9) - (groupThresholdReduction || 0));
      const progress = Math.min(1, Math.max(0, (Number(building.warriorBuffer) || 0) / threshold));
      return { progress: Math.round(progress * 1000) / 1000, color: '#60a5fa' };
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
    ctx.font = 'bold 13px "SourceHanSansSC"';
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
    // M6（2026-12-31）：有单局硬上限时显示倒计时（剩余 mm:ss），无上限时沿用正计时
    const maxDur = Number(gameState.battleMaxDuration) || 0;
    const shownTime = maxDur > 0 ? Math.max(0, maxDur - gameState.elapsedTime) : gameState.elapsedTime;
    const minutes = Math.floor(shownTime / 60);
    const seconds = Math.floor(shownTime % 60);
    const timeStr = (maxDur > 0 ? '剩余' : '') + minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    ctx.fillStyle = '#a0aec0';
    ctx.font = '11px "SourceHanSansSC"';
    const layoutTag = gameState.layoutName ? ' ⬆' + gameState.layoutName : ' ⬆向上进攻';
    ctx.fillText(timeStr + ' ·' + layoutTag, w / 2, 32);

    // 状态带 A 左：金币 / 战士数（正式货币图标，不再用 emoji）
    ctx.textAlign = 'left';
    const goldText = String(Math.floor(player.gold));
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 15px "SourceHanSansSC"';
    if (!this._artIcon(ART_PREFIXES.currency, 'coin', 15, 17, 14, 1)) ctx.fillText('◆', 8, 18);
    ctx.fillText(goldText, 24, 18);
    const marchingWarriors = player.getTotalMarchingWarriors(gameState.marchGroups);
    const bufferedWarriors = player.getBufferedWarriors();
    const warText = String(Math.floor(marchingWarriors + bufferedWarriors));
    ctx.fillStyle = '#EAF8FF';
    ctx.font = 'bold 13px "SourceHanSansSC"';
    if (!this._artIcon(ART_PREFIXES.hud, 'battle', 15, 37, 14, 1)) ctx.fillText('⚔', 8, 38);
    ctx.fillText(warText, 24, 38);

    // 状态带 A 右：敌方金币 / 战士数（右对齐到 enemyRight，与设置按钮左缘保持 ≥14px 呼吸位）
    const enemyRight = w - 109;
    if (enemies.length > 0) {
      const firstEnemy = enemies[0];
      ctx.textAlign = 'right';
      const eGold = String(Math.floor(firstEnemy.gold));
      ctx.fillStyle = '#FCA5A5';
      ctx.font = 'bold 13px "SourceHanSansSC"';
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
      ctx.font = '10px "SourceHanSansSC"';
      ctx.fillText(truncateName(player.name) || '我方', leftCX, 69);
      this.drawHPBar(leftCX, 81, hpRatio, barW);
    }
    if (enemies.length > 0) {
      const aliveEnemies = enemies.filter(e => e.isAlive());
      if (aliveEnemies.length > 0 && aliveEnemies[0].base && aliveEnemies[0].base.building) {
        const firstEnemy = aliveEnemies[0];
        const hpRatio = firstEnemy.base.building.currentHp / firstEnemy.base.building.maxHp;
        ctx.fillStyle = '#f87171';
        ctx.font = '10px "SourceHanSansSC"';
        ctx.fillText(truncateName(firstEnemy.name) || '敌方', rightCX, 69);
        this.drawHPBar(rightCX, 81, hpRatio, barW);
      }
    }
    // VS 徽章（纯文字装饰，标记对战关系，非按钮）
    ctx.fillStyle = '#FFD23F';
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
      ctx.font = '10px "SourceHanSansSC"';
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
    ctx.font = '11px "SourceHanSansSC"';
    ctx.fillStyle = '#a0aec0';
    for (let i = 0; i < hints.length; i++) {
      ctx.fillText(hints[i], w * (i + 0.5) / 3, hintY + 40);
    }
  }

  /**
   * 绘制上阵选择界面
   * 玩家在战斗前安排兵种/羁绊上阵
   * 2026-12-11：上阵改走「详情 → 上阵 → 替换窗口」，无拖拽；支持滚动浏览图鉴
   */
  drawDeploySelect(gameState) {
    // 路线 A：Ardot 为设计主源。若存在导出 spec 则直接按 spec 渲染，
    // Ardot 中修改坐标/尺寸/文本并重新导出后，此处无需改动即可生效。
    if (ArdotSpecRenderer.enabled && ArdotSpecRenderer.getSpec('deploy_select')) {
      const previousArdotLayout = ArdotLayout.enabled;
      ArdotLayout.setEnabled(false);
      try {
        if (ArdotSpecRenderer.renderDeploy(this, gameState)) {
          // 路线 A 只负责静态界面（槽位/羁绊/建筑/图鉴/底栏）。点击卡片弹出的
          // 招募/替换/羁绊/建筑/兵种详情属于交互覆盖层，必须继续绘制，
          // 否则表现为「卡片点开详情、羁绊/建筑按钮点击无弹窗」。
          this._drawDeployOverlays(gameState);
          return;
        }
      } finally {
        ArdotLayout.setEnabled(previousArdotLayout);
      }
    }
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const summary = gameState.deploymentSummary;
    const profile = gameState.profile;
    const scrollY = gameState.metaScrollY || 0;

    // === 布局（P36：统一走 RenderSystem.deployLayout，与 Game 命中框同源）===
    // 横排元素宽度按屏宽自适应（iPhone 5 320 屏宽下硬编码会溢出左右屏），
    // 区块垂直锚点由 deployLayout 一次性算好，渲染与点击共用同一份，杜绝双源漂移。
    const L = RenderSystem.deployLayout(w, h, this.safeAreaTop || 0);
    const autoSynergies = gameState.autoSynergies || [];
    const unitListY = L.unit.listY;

    // 背景 / 标题：接入晴空乐园统一骨架（天蓝→云白 + 底图占位期仅作纹理）
    const leftLimit = RenderSystem.headerLeftLimit(
      [profile?.gold, profile?.diamond, profile?.stardust], w);
    this._screenBg();
    //2026.12.14隐藏布阵界面右上角标题部分
    // this._screenHeader('对战准备', { cy: L.titleY, accent: UI_THEME.orange, leftLimit });

    // 品质色（Q1-Q6: 白/绿/蓝/紫/橙/红）—— 槽位与卡片共用
    const QUALITY_COLORS = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
    const QUALITY_NAMES = ['普通', '精良', '稀有', '史诗', '传说', '神话'];
    const qualityColor = (q) => QUALITY_COLORS[(q || 1) - 1] || '#9ca3af';

    // === 兵种槽位 ===
    // 2026-12-11《对战准备》正式素材：蓝色面板底 + 左上标题底，替换程序化分区标签。
    const uslot = L.slot;
    const DEPLOY_FRAME_KEYS = ['gray', 'green', 'blue', 'purple', 'orange', 'red'];
    const _panelW = Math.min(w - 16, Math.round(405 * w / 430));
    const _panelH = Math.round(405 * w / 430) > 0 ? Math.round(137 * w / 430) : 137;
    const _panelX = (w - _panelW) / 2;
    this._art('deploy/panel_slot', _panelX, L.slot.labelY - 4, _panelW, _panelH,
      { alpha: 1, fit: 'fill' });
    const _tabW = Math.round(72 * w / 430), _tabH = Math.round(28 * w / 430);
    this._art('deploy/title_tab', _panelX + 10, L.slot.labelY - 4, _tabW, _tabH,
      { alpha: 1, fit: 'fill' });
    ctx.save();
    ctx.font = `bold ${Math.max(11, Math.round(14 * w / 430))}px "SourceHanSansSC"`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#ffffff';
    const _tabTx = _panelX + 17, _tabTy = L.slot.labelY + 8;
    ctx.strokeText('兵种槽位', _tabTx, _tabTy);
    ctx.fillText('兵种槽位', _tabTx, _tabTy);
    ctx.restore();

    const uStartX = (w - (uslot.count * uslot.w + (uslot.count - 1) * uslot.gap)) / 2;
    const unitSlots = summary?.units || [];
    for (let i = 0; i < uslot.count; i++) {
      const sx = uStartX + i * (uslot.w + uslot.gap);
      const slotData = unitSlots[i] || { empty: true, slot: i };
      const qColor = qualityColor(slotData.quality);

      // 2026-12-14：卡牌尺寸与内容完整对标大厅「上阵兵种」——卡框/文字底均取大厅正式素材，
      // 只显示居中等级（亮黄填充 + 黑描边）。尺寸由 deployLayout 复用 lobbyDeployCardW/H，
      // 与大厅逐像素一致；deploy/frame_* 等布阵专属框仅保留给图鉴卡使用。
      const _q = slotData.quality || 1;
      const _slotQ = Math.min(Math.max(_q, 1), 6) - 1;
      const _slotFrameKey = ['ui/lobby_slot_gray', 'ui/lobby_slot_green', 'ui/lobby_slot_blue',
        'ui/lobby_slot_purple', 'ui/lobby_slot_orange', 'ui/lobby_slot_red'][_slotQ];
      const _slotTextKey = ['ui/lobby_text_gray', 'ui/lobby_text_green', 'ui/lobby_text_blue',
        'ui/lobby_text_purple', 'ui/lobby_text_orange', 'ui/lobby_text_red'][_slotQ];
      const _frameOk = this._art(_slotFrameKey, sx, uslot.y, uslot.w, uslot.h, { alpha: 0.9 });
      if (!_frameOk) {
        // 贴图未加载时的程序化兜底（几何与大厅卡同，仅视觉降级）
        this._cardBg({ x: sx, y: uslot.y, w: uslot.w, h: uslot.h, r: 8 }, {
          tint: slotData.empty ? 'rgba(255,255,255,0.10)' : 'rgba(20,36,62,0.97)',
          border: slotData.empty ? 'rgba(150,180,215,0.40)' : qColor,
          flat: true,
        });
      }
      let slotArtDrawn = false;
      if (!slotData.empty) {
        const _uid = getUnitArtIndex(slotData.unitId || slotData.id)
          || slotData.artIndex
          || Number(slotData.unitId || slotData.id || slotData.unitIndex || 0);
        if (_uid >= 1 && _uid <= 40) {
          ctx.save();
          this._roundRectPath(sx, uslot.y, uslot.w, uslot.h, 8);
          ctx.clip();
          // 2026-12-30：与大厅同口径，立绘以当前矩形（卡高×0.9、174:216）中心等比缩至 85%
          const baseH = uslot.h * 0.9;
          const artH = baseH * UNIT_CARD_ART_SCALE, artW = artH * 174 / 216;
          const artY = uslot.y + (baseH - artH) / 2;
          slotArtDrawn = this._artUnit(_uid, sx + uslot.w / 2 - artW / 2, artY,
            artW, artH, false, { alpha: 0.98, fit: 'cover' });
          ctx.restore();
        }
      }

      if (slotData.empty) {
        ctx.fillStyle = 'rgba(234,248,255,0.70)';
        ctx.font = `7px "SourceHanSansSC"`;
        ctx.textAlign = 'center';
        ctx.fillText('空槽', sx + uslot.w / 2, uslot.y + uslot.h / 2);
      } else {
        // emoji 兜底：立绘加载失败时才画，避免与人物图叠字
        if (!slotArtDrawn) {
          ctx.fillStyle = QUALITY_COLORS[_slotQ] || '#9ca3af';
          ctx.font = 'bold 22px "SourceHanSansSC"';
          ctx.textAlign = 'center';
          ctx.fillText(slotData.icon || '?', sx + uslot.w / 2, uslot.y + uslot.h * 0.46);
        }
        // 底部文字底：136×40 / 157×242 等比、居中贴在卡底；只显示等级
        const artSpec = LOBBY_DEPLOY_CARD_ART;
        const bandW = Math.max(1, Math.round(uslot.w * artSpec.textW / artSpec.cardW));
        const bandH = Math.max(1, Math.round(uslot.w * artSpec.textH / artSpec.cardW));
        const bandX = sx + Math.round((uslot.w - bandW) / 2);
        const bandY = uslot.y + uslot.h - bandH - 6;
        const bandOk = this._art(_slotTextKey, bandX, bandY, bandW, bandH, { alpha: 1 });
        if (!bandOk) {
          ctx.fillStyle = 'rgba(6,14,30,0.80)';
          ctx.fillRect(bandX, bandY, bandW, bandH);
        }
        ctx.save();
        ctx.font = `${Math.max(7, Math.round(bandH * 0.8))}px "SourceHanSansSC"`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#000000';
        const _lvText = 'Lv.' + (slotData.level || 1);
        const _lvX = bandX + bandW / 2, _lvY = bandY + bandH / 2;
        ctx.strokeText(_lvText, _lvX, _lvY);
        ctx.fillStyle = '#FFF071';
        ctx.fillText(_lvText, _lvX, _lvY);
        ctx.restore();
      }
    }

    // === 自动羁绊预览面板（4 类风格羁绊，按上阵兵种自动派生，无需手选） ===
    // 2026-12-11：菱形羁绊底图（激活/未激活两套）替换方块卡；命中几何仍取 ap。
    const ap = L.synergy;
    const aStartX = ap.startX; // 与 Game 点击命中同源（autoSynergyCardLayout）
    const synergyStyleOrder = ['melee', 'ranged', 'defense', 'magic'];
    for (let i = 0; i < ap.count; i++) {
      const sx = aStartX + i * (ap.size + ap.gap);
      const syn = autoSynergies.find((s) => s && s.style === synergyStyleOrder[i]) || autoSynergies[i];
      const styleKey = syn?.style || synergyStyleOrder[i];
      const isActive = syn && syn.level > 0;
      const styleColor = STYLE_COLORS[styleKey] || '#a855f7';
      const synCX = sx + ap.size / 2;
      const _synKey = 'deploy/synergy_0' + (i + 1) + (isActive ? '' : '_off');
      const _synW = Math.round(ap.size * 167 / 175);
      const _synH = ap.size;
      const _synY = ap.y - 6;
      this._art(_synKey, synCX - _synW / 2, _synY, _synW, _synH, { alpha: 1, fit: 'contain' });
      // 图标兜底：贴图缺失时保留原风格色符号，避免空菱形
      let synArtDrawn = this._artIcon(ART_PREFIXES.synergy, styleKey, synCX, _synY + _synH * 0.44,
        Math.round(ap.size * 0.5), isActive ? 0.98 : 0.42);
      if (!synArtDrawn) {
        ctx.fillStyle = isActive ? styleColor : 'rgba(234,248,255,0.42)';
        ctx.font = 'bold 34px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.fillText(syn?.icon || '?', synCX, _synY + _synH * 0.52);
      }
      // 底部进度：黄字 + 黑描边（标注 30 → 430 屏约 11px）
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `bold ${Math.max(10, Math.round(13 * w / 430))}px "SourceHanSansSC"`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#000000';
      const _synText = isActive ? `${syn.level}/${syn.maxLevel || 6}` : `0/${syn?.maxLevel || 6}`;
      const _synTy = _synY + _synH - 12;
      ctx.strokeText(_synText, synCX, _synTy);
      ctx.fillStyle = '#fff071';
      ctx.fillText(_synText, synCX, _synTy);
      ctx.textBaseline = 'alphabetic';
    }

    // === 建筑强化展示 ===
    // 2026-12-11《对战准备》正式素材：整块蓝色横幅 + 三张独立建筑图标 + 文字。
    const bldSlotW = L.building.w, bldSlotH = L.building.h, bldGap = L.building.gap;
    const bldStartX = (w - (3 * bldSlotW + 2 * bldGap)) / 2;
    const bldSlotY = L.building.y;
    // 底图严格按标注 255 高（= bldSlotH）绘制，不再额外上下外扩，避免压住下方图鉴标题条。
    const _bannerW = Math.min(w - 16, Math.round(430 * w / 430));
    this._art('deploy/banner_building', (w - _bannerW) / 2, bldSlotY, _bannerW,
      bldSlotH, { alpha: 1, fit: 'fill' });
    const buildings = summary?.buildings || {};
    // 2026-12-04：原「兵营强化」卡改为「主城强化」（兵营属性已由兵种决定）。
    const bldKeys = ['headquarters', 'arrow_tower', 'gold_mine'];
    const bldNames = { headquarters: '主城', arrow_tower: '箭塔', gold_mine: '金矿' };
    const bldArtKeys = ['icon_castle', 'icon_tower', 'icon_gold'];
    const bldFallback = ['🏰', '➶', '◆'];
    // 2026-12-28 对齐 Ardot C_BuildingCard 更新（母版卡 180×255，1290 画布）：
    //   img:building 250×250 @(-35,-35) 越出卡框、txt:name fs42 @(5,149)、
    //   txt:level fs32 @(5,188)、img:badge 49×48 @(140,184)。
    // 卡片实例相对横幅顶下移 8px（926 vs 918），故相对横幅顶：
    //   建筑图 top=-27、名称中心 177、等级中心 215、角标中心 (+74.5, 216)。
    const bldS = w / 1290;
    const bldIconSize = 250 * bldS;
    for (let i = 0; i < 3; i++) {
      const bldType = bldKeys[i];
      const bldData = buildings[bldType] || { level: 1, maxLevel: 1 };
      const sx = bldStartX + i * (bldSlotW + bldGap);
      const bldCX = sx + bldSlotW / 2;
      // 正式图标：Ardot img:building 250×250，向上溢出卡框 35px
      let bldArtDrawn = this._art('deploy/' + bldArtKeys[i],
        bldCX - bldIconSize / 2, bldSlotY - 27 * bldS, bldIconSize, bldIconSize, { alpha: 1, fit: 'contain' });
      if (!bldArtDrawn) {
        ctx.fillStyle = UI_THEME.orangeDeep;
        ctx.font = 'bold 30px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.fillText(bldFallback[i], bldCX, bldSlotY + bldIconSize * 0.62);
      }
      // 名称 + Lv：白字/黄字 + 深棕描边（fs42 / fs32）
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const _nameY = bldSlotY + 177 * bldS;
      const _bldName = (bldData && bldData.name) || bldNames[bldType] || bldType;
      ctx.font = `bold ${Math.max(11, Math.round(42 * bldS))}px "SourceHanSansSC"`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3a1d11';
      ctx.strokeText(_bldName, bldCX, _nameY);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(_bldName, bldCX, _nameY);
      const isMaxLevel = bldData.level >= bldData.maxLevel;
      const _lvY = bldSlotY + 215 * bldS;
      const _lvText = `Lv.${bldData.level}/${bldData.maxLevel}`;
      ctx.font = `bold ${Math.max(10, Math.round(32 * bldS))}px "SourceHanSansSC"`;
      ctx.strokeText(_lvText, bldCX, _lvY);
      ctx.fillStyle = '#fff071';
      ctx.fillText(_lvText, bldCX, _lvY);
      // 等级右侧黄色感叹号角标（btn_shang），仅未满级时显示；Ardot img:badge 49×48 @(140,184)
      if (!isMaxLevel) {
        const _badgeW = 49 * bldS, _badgeH = 48 * bldS;
        this._art('deploy/tag_up',
          bldCX + 74.5 * bldS - _badgeW / 2, bldSlotY + 216 * bldS - _badgeH / 2,
          _badgeW, _badgeH, { alpha: 1, fit: 'contain' });
      }
      ctx.textBaseline = 'alphabetic';
    }
    // 旧版"已拥有羁绊列表"已废弃（2026-09-09 改造：羁绊不再手选）
    // 当前等级加成由上方 autoSynergyPanel 卡片直接展示

    // === 「兵种图鉴」标题栏（固定区，不随兵种列表滚动） ===
    const unitCards = gameState.unitCards || gameState.collectedUnits || [];
    const ownedCount = unitCards.filter(u => u.owned !== false).length;
    const totalCount = unitCards.length || 40;
    const _codexW = Math.min(w - 16, 430 * w / 430);
    // 标题条落在「建筑区底 ~ 列表顶」之间（430 屏为 400~430），避免被首行卡片压住。
    const _codexH = Math.min(L.unit.listY - (L.building.y + L.building.h) - 2,
      Math.round(30 * w / 430));
    const _codexY = L.building.y + L.building.h + 2;
    this._art('deploy/bar_codex_title', (w - _codexW) / 2, _codexY,
      _codexW, _codexH, { alpha: 1, fit: 'fill' });
    ctx.save();
    ctx.font = `bold ${Math.max(13, Math.round(15 * w / 430))}px "SourceHanSansSC"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000000';
    const _codexText = `兵种图鉴 (${ownedCount}/${totalCount})`;
    const _codexTy = _codexY + _codexH / 2;
    ctx.strokeText(_codexText, w / 2, _codexTy);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(_codexText, w / 2, _codexTy);
    ctx.restore();

    // === 列表容器底：深蓝正式底图，填满可视区（顶端不侵入图鉴标题条） ===
    const _listTop = unitListY + 1;
    const _listMaxH = L.scrollAreaBottom - unitListY - 1;
    const _unitRows = Math.ceil(Math.max(1, unitCards.length) / Math.max(1, L.unit.perRow));
    const _contentH = _unitRows * (L.unit.h + L.unit.gap) - L.unit.gap + 16;
    const _listH = Math.min(_listMaxH, Math.max(_contentH, 128));
    this._art('deploy/bg_codex', (w - _codexW) / 2, _listTop, _codexW, _listH,
      { alpha: 1, fit: 'fill' });
    this._cardBg(
      { x: 8, y: _listTop, w: w - 16, h: _listH, r: 14 },
      { tint: 'rgba(6,14,28,0.24)', flat: true }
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
      const qColor = qualityColor(unit.quality);
      const centerX = cx + card.w / 2;

      // 2026-11-24：未拥有卡同样表达品质——降透明度的品质色整卡边框；2026-12-18 起信息条改为居中"未拥有"。
      // 描边不交给 _cardBg —— 立绘会盖住卡内描边，改到本卡绘制末尾统一补画。
      const cardBorder = owned ? qColor : hexToRgba(qColor, 0.66);
      this._cardBg({ x: cx, y: cy, w: card.w, h: card.h, r: 12 }, {
        tintGradient: owned ? ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)']
                            : ['rgba(20,34,58,0.94)', 'rgba(10,19,36,0.96)'],
        edge: owned ? qColor : hexToRgba(qColor, 0.5),
        edgeSide: 'left',
        flat: true, // 夜色卡面必须平面底：_drawRaisedCard 预填白柔光会把夜色冲成灰白板
      });
      // 2026-12-11 正式卡框：bztj_* 品质框（269×398 取景）替换程序化整卡底。
      const _frameKey = DEPLOY_FRAME_KEYS[(unit.quality || 1) - 1];
      this._art('deploy/frame_' + _frameKey, cx, cy, card.w, card.h,
        { alpha: owned ? 1 : 0.66, fit: 'fill' });

      // 2026-11-24：抽出补画描边，立绘盖住卡内描边后仍走一次保四边轮廓完整。
      const strokeCardBorder = () => {
        this._roundRectPath(cx + 1.5, cy + 1.5, card.w - 3, card.h - 3, 10.5);
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = 3; // 品质边框加粗到 3px，夜色底上清晰可辨
        ctx.stroke();
      };

      // ---- 立绘：按卡高放大铺满整卡，圆角裁剪收口；底部信息条随后叠在立绘上 ----
      ctx.save();
      this._roundRectPath(cx, cy, card.w, card.h, 12);
      ctx.clip();
      let unitArtDrawn = false;
      ctx.save();
      // 2026-12-18：立绘不再按 owned 压暗（移除 globalAlpha 0.46）；未拥有态改由
      // Ardot C_CodexCard.img:Owned 黑色蒙版表达，立绘保持正常显示。
      if (unit.artIndex >= 1 && unit.artIndex <= 40) {
        unitArtDrawn = this._artUnit(unit.artIndex, cx + (card.w - cardArtW) / 2, cy,
          cardArtW, cardArtH, false, { alpha: 0.98, fit: 'cover' });
      }
      ctx.restore();
      if (!unitArtDrawn) {
        ctx.save();
        ctx.fillStyle = qColor;
        ctx.font = 'bold 40px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.fillText(unit.icon || '?', centerX, cy + card.h * 0.52);
        ctx.restore();
      }
      // 未拥有：叠加 Ardot C_CodexCard.img:Owned 黑色蒙版（70% 黑、圆角 20），
      // 盖在立绘之上、信息条之下。卡内框 x=20/268, y=19/398, w=228/268, h=355/398。
      if (!owned) {
        this._roundRectPath(cx + card.w * 20 / 268, cy + card.h * 19 / 398,
          card.w * 228 / 268, card.h * 355 / 398, card.w * 20 / 268);
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fill();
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
      ctx.fillStyle = owned ? 'rgba(6,14,30,0.80)' : 'rgba(4,10,22,0.86)';
      ctx.fill();
      ctx.strokeStyle = owned ? 'rgba(234,248,255,0.34)' : 'rgba(234,248,255,0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#000000';
      if (owned) {
        // 2026-11-30：风格标签移除，信息条只保留一行——等级（左）+ 招募进度（右，无「招募」字样），垂直居中。
        ctx.textAlign = 'left';
        ctx.font = `bold ${Math.max(10, Math.round(11 * w / 430))}px "SourceHanSansSC"`;
        const _lvOwned = 'Lv.' + unit.level;
        ctx.strokeText(_lvOwned, cx + infoInset, infoMidY);
        ctx.fillStyle = UI_THEME.gold;
        ctx.fillText(_lvOwned, cx + infoInset, infoMidY);
        ctx.textAlign = 'right';
        if (unit.level >= MAX_UNIT_LEVEL) {
          ctx.strokeText('MAX', cx + card.w - infoInset, infoMidY);
          ctx.fillStyle = '#6ee7a8';
          ctx.fillText('MAX', cx + card.w - infoInset, infoMidY);
        } else if (unit.recruitRequired > 0) {
          const needed = unit.recruitRequired * unit.level;
          const current = unit.recruitCount || 0;
          const _cnt = current + '/' + needed;
          ctx.strokeText(_cnt, cx + card.w - infoInset, infoMidY);
          ctx.fillStyle = current >= needed ? '#6ee7a8' : 'rgba(234,248,255,0.86)';
          ctx.fillText(_cnt, cx + card.w - infoInset, infoMidY);
        }
      } else {
        // 2026-12-18 布阵改版：未拥有不显示等级/进度，底部居中「未拥有」纯文字（无底框信息条）。
        // 2026-12-18 位置适配：对齐 Ardot C_CodexCard.txt:notOwned 卡内框
        // x=20/268, y=327/398, w=228/268, h=38/398，水平垂直居中，无投影。
        const noX = cx + card.w * 20 / 268;
        const noY = cy + card.h * 327 / 398;
        const noW = card.w * 228 / 268;
        const noH = card.h * 38 / 398;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `bold ${Math.max(10, Math.round(12 * w / 430))}px "SourceHanSansSC"`;
        ctx.strokeText('未拥有', noX + noW / 2, noY + noH / 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('未拥有', noX + noW / 2, noY + noH / 2);
      }
      ctx.textBaseline = 'alphabetic';

      // ---- 角标：上阵标记 / 可升级（二者同处卡牌右上角，互斥不重叠）----
      // 2026-12-18 布阵改版：未拥有不再显示右上角标，解锁状态改由底部居中「未拥有」文字表达。
      // 2026-12-14：「上阵」由卡顶居中改为右上角贴放，与「可升级 ↑」角标同一区域。
      // 2026-11-30：上阵编号「阵N」统一改为「上阵」——玩家只需知道已上阵，顺序在图鉴排序中已表达。
      const tagW = Math.min(card.w - 6, Math.round(58 * w / 430));
      const tagH = Math.round(tagW * 68 / 162);
      const tagX = cx + card.w - tagW - 3, tagY = cy + 2;
      if (isDeployed && owned) {
        // 正式「上阵」蓝条（162×68），白字 + 黑描边（标注 42 → 约 15px）
        this._art('deploy/tag_deployed', tagX, tagY, tagW, tagH, { alpha: 1, fit: 'fill' });
        ctx.save();
        ctx.font = `bold ${Math.max(10, Math.round(13 * w / 430))}px "SourceHanSansSC"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#000000';
        const _tagTx = tagX + tagW / 2, _tagTy = tagY + tagH / 2;
        ctx.strokeText('上阵', _tagTx, _tagTy);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('上阵', _tagTx, _tagTy);
        ctx.restore();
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
        ctx.font = 'bold 11px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('↑', cx + card.w - 9, cy + 9 + 0.5);
        ctx.textBaseline = 'alphabetic';
      }
      // 2026-12-18：移除原 !owned 分支的 tag_locked 右上角标。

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
    ctx.font = '9px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('点击卡片查看详情  |  详情内「上阵」自选替换目标', tip.x + tip.w / 2, tip.y + 16);
    ctx.fillStyle = 'rgba(198,220,244,0.82)';
    ctx.fillText('布阵完成后回大厅点「开战」出战', tip.x + tip.w / 2, tip.y + 34);
    ctx.textBaseline = 'alphabetic';

    // 2026-12-11：长按拖拽跟手卡已移除，上阵改走详情 → 替换窗口

    // === 交互覆盖层（替换/羁绊/建筑/兵种详情）===
    // 与路线 A 共用同一方法，保证 spec 渲染与兜底渲染的弹窗行为一致。
    this._drawDeployOverlays(gameState);

  }

  /**
   * 布阵页交互覆盖层：替换目标窗口 / 羁绊·建筑·兵种详情。
   * 路线 A（Ardot spec）与手写兜底路径都调用本方法，避免 spec 分支提前 return
   * 导致「点击卡片/羁绊/建筑无弹窗」。
   */
  _drawDeployOverlays(gameState) {
    // === 替换目标窗口覆盖层（优先于其它弹窗，均与详情互斥）===
    if (gameState.replacePickerUnitId) {
      this._drawReplacePicker(gameState);
      return;
    }

    // === 羁绊/建筑/兵种详情面板（三者互斥，羁绊优先）===
    if (gameState.synergyDetailId && gameState.synergyDetailData) {
      this._drawSynergyDetailPanel(gameState);
    } else if (gameState.buildingDetailType && gameState.buildingDetailData) {
      this._drawBuildingDetailPanel(gameState);
    } else if (gameState.unitDetailId && gameState.unitDetailData) {
      this._drawUnitDetailPanel(gameState);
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
    const gap = 12;
    const size = Math.max(63, Math.min(72, Math.floor((screenWidth - 16 - (count - 1) * gap) / count)));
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
  static deployLayout(w, h, safeAreaTop = 0) {
    // 路线 A：若布阵页由 Ardot spec 驱动，命中布局也直接用 spec 派生，
    // 保证「渲染坐标」与「点击命中」同源 —— Ardot 改坐标后两边一起变。
    if (ArdotSpecRenderer.enabled) {
      const spec = ArdotSpecRenderer.getSpec('deploy_select');
      // 命中布局必须与路线 A 渲染用同一个屏宽适配系数 k，
      // 否则窄屏下卡片视觉缩放后点击命中仍按 430 基准，出现「点不中/点错卡」。
      const k = lobbyFit(w, h).k;
      // 传入真实屏宽高与刘海：getDeployLayout 需与渲染用同一个内容画布居中偏移，
      // 且 nodeRect 对 full/底部固定按 safeAreaTop 动态减、对 content 固定减 177（E28）——
      // 命中必须带同一真实刘海，否则浏览器/异形屏上「渲染减 X、命中减 Y」不一致就会错位。
      const fromSpec = spec && ArdotSpecRenderer.getDeployLayout(spec, k, w, h, safeAreaTop);
      if (fromSpec) return fromSpec;
    }
    // 区块间距：屏高越大留得越开（矮屏 14 / 中屏 18 / 高屏 22）
    const SECTION_GAP = h >= 780 ? 20 : (h >= 680 ? 16 : 12);

    const titleY = 25;

    // --- 兵种槽位（顶部区域，须避开统一资源栏 0~50 的覆盖带）---
    const slotLabelY = 62;
    const slotY = 90;
    // 上阵槽（2026-12-14）：尺寸完整对标大厅出战卡——直接复用 lobbyDeployCardW/H/SlotGap，
    // 两处卡框(157×242)、文字底(136×40)与命中几何从此同源，不再各存一套常量。
    const slotH = lobbyDeployCardH(w, h);

    // --- 羁绊（4 类风格卡，正方形）---
    const synLabelY = slotY + slotH + SECTION_GAP;
    const synPanel = RenderSystem.autoSynergyCardLayout(w, synLabelY + 10);

    // --- 建筑强化（3 张卡）---
    const bldLabelY = synPanel.y + synPanel.size ;
    const bldY = bldLabelY;
    // 2026-12-14：《对战准备》底图 banner_building 标注 255px（设计稿基准宽 1206），
    // 等比换算到屏宽；窄屏兜底 78 保证图标 + 两行文字仍能完整放进横幅。
    const bldH = Math.max(78, Math.round(255 * w / 1206));

    // --- 已拥有兵种（可滚动区，标题固定不随滚动）---
    const unitLabelY = bldY + bldH + SECTION_GAP + 12;
    // 卡片改成云白厚底后投影更明显，标题与首行卡之间留 12px 呼吸位
    const unitListY = unitLabelY + 12;

    return {
      sectionGap: SECTION_GAP,
      titleY,
      slot: {
        y: slotY,
        h: slotH,
        labelY: slotLabelY,
        gap: lobbyDeploySlotGap(w, h),
        count: 6,
        w: lobbyDeployCardW(w, h),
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
    this._drawModalScrim('rgba(0,0,0,0.6)');

    const { panelW, panelH, panelX, panelY } = RenderSystem.synergyDetailPanelLayout(w, h);

    // 2026-12-28 Ardot 排版复核：母版 1088×1659（C_ModalSynergyDetail 67:36），
    // 图层顺序严格按 Ardot 子节点次序：
    //   bg → title_bar(47,253) → top_glow(200,-133) → text_bg(45.5,454)
    //   → ribbon(-81,335.5) → close(943,27)
    // 2026-12-29：大图标以 Ardot 92:422 img_jiban01_da 贴图为准（modal/synergy_icon），
    // 不再叠加运行时 icons/synergy_<style>（两者叠画会出现两个图标）。
    const p = new ModalPainter(ctx, { x: panelX, y: panelY, w: panelW, h: panelH }, 1088, 1659);
    const artOn = this._artEnabled !== false;
    if (artOn) {
      p.art('synergy_bg', 0, 0, 1088, 1659);
      p.art('synergy_title_bar', 47, 253, 994, 81);
      p.art('synergy_top_glow', 200, -133, 687, 449);
      p.art('synergy_text_bg', 45.5, 454, 997, 1030);
      p.art('synergy_icon', 391, 15, 306, 321);
      p.art('synergy_ribbon', -81, 335.5, 1250, 193);
    }

    // 关闭按钮：Ardot 图优先，命中几何与 Game 同源
    if (artOn) p.art('modal_btn_close_blue', 943, 27, 128, 132);
    else this._drawCloseButton({ x: panelX + panelW - 36, y: panelY + 10, w: 26, h: 26 },
      { style: 'detail', fontSize: 15 });

    // 标题（运行时羁绊名）+ 等级
    p.text(d.name || '?', 327, 320, 418, 113, 78, { color: '#ffffff', stroke: '#000000', strokeWidth: 3 });
    p.text(d.active ? `Lv.${d.level}/${d.maxLevel}` : '未激活', 327, 408, 418, 87, 60,
      { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });

    // 两个分区标题条（Ardot 紫底条 + 白字）
    if (artOn) {
      p.art('modal_section_title_bg', 374.5, 521, 339, 69);
      p.art('modal_section_title_bg', 375, 782, 339, 69);
    }
    p.text('如何激活', 398, 521, 290, 64, 48, { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
    p.text('等级效果', 399, 782.5, 290, 64, 48, { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });

    // 激活说明底板（Ardot 92:433：@86,614,916×144 圆角28 #0f2562 15%）
    {
      const box = p.rect(86, 614, 916, 144);
      ctx.save();
      this._roundRectPath(box.x, box.y, box.w, box.h, p.len(28));
      ctx.fillStyle = 'rgba(15,37,98,0.15)';
      ctx.fill();
      ctx.restore();
    }
    // 激活说明（运行时文案）：Ardot 92:439 @(115,633.5,858×105) fs36 lineHeight60 顶对齐，
    // 文案中为内联「战斗风格」图标 92:440 @(236,616,72,80) 留位，故拆成
    // 「上阵「」+ 图标 + 「<风格>」风格兵种…」；首行自图标右侧 x=318 起排，超出可用宽度按字符折行，
    // 续行回到左边界 x=115。所有行共用同一 60 高行盒（自 633.5 顶对齐起算），
    // 「上阵「」前缀与首行同一行盒，避免两段文字垂直错位。
    const styleName = { melee: '近战', ranged: '远程', defense: '防御', magic: '法术' }[d.style] || '近战';
    const maxLevel = d.maxLevel || 6;
    const fsMaster = 36;
    const boxLeft = 115;
    const remLeft = 318;            // 图标右缘 308 + 间距 10
    const boxRight = boxLeft + 858; // Ardot 文本宽 858 → 973
    const lineH = 60;
    const firstLineY = 633.5;
    if (artOn) p.art('modal_style_' + (d.style || 'melee'), 236, 616, 72, 80);
    const remText = `${styleName}」风格兵种，每 1 个提升 1 级（最高 Lv.${maxLevel}）`;
    const wrapLines = (() => {
      ctx.save();
      ctx.font = FontSystem.font(p.len(fsMaster), 'bold');
      const lines = [];
      let cur = '';
      for (const ch of remText) {
        const test = cur + ch;
        const left = lines.length === 0 ? remLeft : boxLeft;
        if (cur && ctx.measureText(test).width > p.len(boxRight - left)) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
      ctx.restore();
      return lines;
    })();
    p.text('上阵「', boxLeft, firstLineY, 108, lineH, fsMaster,
      { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
    wrapLines.forEach((line, i) => {
      const left = i === 0 ? remLeft : boxLeft;
      p.text(line, left, firstLineY + i * lineH, boxRight - left, lineH, fsMaster,
        { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
    });

    // 等级效果列表（Ardot 92:465 Group，2026-12-29 更新）：
    //   底托 list_db_general @86,875,916×564；行底 list_top_general @875、list_mid_general @1063/1251/1347；
    //   当前等级紫胶囊 img_dengjidi @(115, 行顶-8, 191×76)；
    //   文案 y=892+i×94：左侧 Lv 列 @115 w192.8 居中 fs48（92:450-455），
    //   右侧效果列 @115 w858 右对齐 fs40（92:456-461）。
    const levels = d.levels || [];
    if (artOn) {
      p.art('synergy_list_bg', 86, 875, 916, 564);
      p.art('synergy_list_row_top', 86, 875, 916, 94);
      p.art('synergy_list_row_mid', 86, 1063, 916, 94);
      p.art('synergy_list_row_mid', 86, 1251, 916, 94);
      p.art('synergy_list_row_mid', 86, 1347, 916, 94);
      const curIdx = levels.findIndex((lv) => lv && lv.isCurrent);
      if (curIdx >= 0) p.art('synergy_level_badge', 115, 892 + curIdx * 94 - 8, 191, 76);
    }
    for (let i = 0; i < 6; i++) {
      const lv = levels[i];
      const rowY = 892 + i * 94;
      const isCur = !!(lv && lv.isCurrent);
      const dim = !lv || (!lv.active && !lv.isCurrent);
      // Ardot 颜色口径：Lv 列当前/已达成白字黑描边、未达成 #5a677a 无描边；
      // 效果列当前 #d5beff、已达成白字、未达成 #5a677a（均为黑描边仅限非未达成）。
      const lvColor = dim ? '#5a677a' : '#ffffff';
      const effColor = isCur ? '#d5beff' : (dim ? '#5a677a' : '#ffffff');
      const stroke = dim ? null : '#000000';
      p.text(`Lv.${i + 1}`, 115, rowY, 192.8, 60, 48,
        { align: 'center', color: lvColor, stroke, strokeWidth: 2 });
      const eff = lv ? (lv.effects || []).join('  ') : '';
      p.text(eff, 115, rowY, 858, 60, 40,
        { align: 'right', color: effColor, stroke, strokeWidth: 2 });
    }

    // 底部说明（两行，运行时 tip）：Ardot 92:468 @(46,1501,995×108) fs36 #064c93 居中
    const tipText = d.tip || '羁绊由上阵兵种自动派生，无需手动选择\n等级 = 上阵的该风格兵种数量';
    const tipR = p.rect(46, 1501, 995, 108);
    ctx.save();
    ctx.font = FontSystem.font(p.len(36), 'bold');
    ctx.fillStyle = '#064c93';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tipLines = String(tipText).split('\n');
    tipLines.forEach((line, i) => ctx.fillText(line, tipR.x + tipR.w / 2,
      tipR.y + tipR.h / 2 + (i - (tipLines.length - 1) / 2) * p.len(52)));
    ctx.restore();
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
    this._drawModalScrim('rgba(0,0,0,0.6)');

    // 布局（与 Game._handleBuildingDetailTap 共享，含升级按钮命中区）
    const L = RenderSystem.buildingDetailPanelLayout(w, h);

    // 2026-12-28 Ardot 排版复核：母版 1088×1659（C_ModalBuildingDetail 67:38），
    // 图层顺序严格按 Ardot 子节点次序：
    //   bg(0,-5) → top_glow(98,-312) → icon(180,-298) → text_bg(45.5,449)
    //   → ribbon(-81,330.5) → close(943,20) → 文字/属性/升级/消耗/按钮
    const p = new ModalPainter(ctx, { x: L.panelX, y: L.panelY, w: L.panelW, h: L.panelH }, 1088, 1659);
    const artOn = this._artEnabled !== false;
    if (artOn) {
      p.art('synergy_bg', 0, -5, 1088, 1659);          // 蓝底（复用羁绊底图）
      p.art('building_top_glow', 98, -312, 892, 557);  // 顶部光效
      p.art('building_text_bg', 45.5, 449, 997, 959);  // 文字底板
      // 建筑主视觉：按当前建筑类型取对应 728×728 正式图标（Ardot 92:555 为 icon_zhucheng 主城示例）
      const iconRect = p.rect(180, -298, 728, 728);
      const iconKey = {
        headquarters: 'deploy/icon_castle',
        arrow_tower: 'deploy/icon_tower',
        gold_mine: 'deploy/icon_gold',
      }[bld.type];
      if (iconKey) {
        ArtSystem.draw(ctx, iconKey, iconRect.x, iconRect.y, iconRect.w, iconRect.h,
          { alpha: 1, fit: 'contain' });
      }
      // 2026-12-29：原 building_icon 兜底与 deploy/icon_castle 字节相同（重复资源已删），
      // 图标不可用时由下方程序化主视觉兜底。
      p.art('synergy_ribbon', -81, 330.5, 1250, 193);  // 彩带（压在文字底板之上）
    }
    // 关闭按钮
    if (artOn) p.art('modal_btn_close_blue', 943, 20, 128, 132);
    else this._drawCloseButton({ x: L.panelX + L.panelW - 36, y: L.panelY + 10, w: 26, h: 26 },
      { style: 'detail', fontSize: 15 });

    // 建筑名 + 等级（运行时）
    p.text(bld.name || bld.type, 335, 315, 418, 113, 78, { color: '#ffffff', stroke: '#000000', strokeWidth: 3 });
    p.text(`Lv.${bld.level}`, 385, 403, 318, 87, 60, { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });

    // 升级指示 Lv.cur → Lv.next（Ardot 92:616 FRAME @(239,531,611×87)：
    //   Lv.cur @239 w194 右对齐 fs60；箭头 icon_jiantou @499,536,91×77；Lv.next @656 w194 左对齐 fs60）
    const cost = bld.upgradeCost;
    const maxed = !cost || cost.maxed || !bld.nextStats;
    p.text(`Lv.${bld.level}`, 239, 531, 194, 87, 60,
      { align: 'right', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
    let arrowDrawn = false;
    if (artOn) arrowDrawn = p.art('building_arrow', 499, 536, 91, 77);
    if (!arrowDrawn) p.text('➜', 499, 536, 91, 77, 56, { color: '#ffb02e' });
    p.text(maxed ? 'MAX' : `Lv.${bld.level + 1}`, 656, 531, 194, 87, 60,
      { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });

    // 属性行（Ardot 92:617 FRAME @(87,672) 竖排 4 行，行距 107、行高 89）：
    //   主城 = 生命/产金/防御/攻击（Ardot 示例）；
    //   箭塔 = 生命/攻击/射程/攻速；金矿 = 生命/产金/建造（按各建筑实际配置项，避免出现整行「—」）
    const ATTR_ROWS = {
      headquarters: [
        { label: '生命', key: 'hp', icon: 'building_stat_hp', w: 60, h: 53 },
        { label: '产金', key: 'goldRate', suffix: '/秒', icon: 'building_stat_gold', w: 67, h: 47 },
        { label: '防御', key: 'defense', icon: 'building_stat_defense', w: 55, h: 62 },
        { label: '攻击', key: 'attackDamage', icon: 'building_stat_attack', w: 54, h: 55 },
      ],
      arrow_tower: [
        { label: '生命', key: 'hp', icon: 'building_stat_hp', w: 60, h: 53 },
        { label: '攻击', key: 'attackDamage', icon: 'building_stat_attack', w: 54, h: 55 },
        { label: '射程', key: 'range', icon: 'modal_stat_range', w: 64, h: 62 },
        { label: '攻速', key: 'attackCooldown', suffix: 's', icon: 'modal_stat_speed', w: 48, h: 59 },
      ],
      gold_mine: [
        { label: '生命', key: 'hp', icon: 'building_stat_hp', w: 60, h: 53 },
        { label: '产金', key: 'goldRate', suffix: '/秒', icon: 'building_stat_gold', w: 67, h: 47 },
        { label: '建造', key: 'cost', icon: 'modal_stat_production', w: 57, h: 62 },
      ],
    };
    const attrDefs = ATTR_ROWS[bld.type] || ATTR_ROWS.headquarters;
    const fmtVal = (row, v) => (v == null ? '—' : `${v}${row.suffix || ''}`);
    const attrTop = 672;
    for (let i = 0; i < attrDefs.length && i < 4; i++) {
      const row = attrDefs[i];
      const rowY = attrTop + i * 107;
      if (artOn) {
        p.art('building_attr_row', 87, rowY, 915, 89);
        // 图标居中于行内 (98,44.5)（Ardot 四行图标中心均为此坐标）
        p.art(row.icon, 87 + 98 - row.w / 2, rowY + 44.5 - row.h / 2, row.w, row.h);
      }
      const cur = bld.stats ? bld.stats[row.key] : undefined;
      const next = bld.nextStats ? bld.nextStats[row.key] : undefined;
      p.text(row.label, 259.5, rowY + 14.5, 268, 60, 48,
        { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
      p.text(fmtVal(row, cur), 430.5, rowY + 15, 200, 60, 48,
        { align: 'right', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
      if (!maxed) {
        if (artOn) p.art('building_arrow_small', 694.5, rowY + 26.5, 29, 36);
        p.text(next != null ? fmtVal(row, next) : '', 788.5, rowY + 15, 202, 60, 48,
          { align: 'left', color: '#72d779', stroke: '#000000', strokeWidth: 2 });
      }
    }

    // 消耗行（Ardot 92:634 FRAME @(86,1136) 两行、行距 121：
    //   bg @86,y 915×103；货币图标 @140,y+6.5 90×90；标签 @259,y+22 96×60 左对齐 fs48；
    //   数值 @478,y+22 268×60 居中 fs48；对勾 icon_duigou @869,y+19 77×65）
    // 升级花费（与 DeploymentSystem.upgradeBuilding 同源）
    const curCurrency = bld.currency || { stardust: 0, gold: 0 };
    const costRows = [
      { label: '星尘', need: cost?.starDust, have: curCurrency.stardust ?? 0, y: 1136, icon: 'modal_icon_stardust' },
      { label: '金币', need: cost?.gold, have: curCurrency.gold ?? 0, y: 1257, icon: 'modal_icon_gold' },
    ];
    for (const row of costRows) {
      if (artOn) {
        p.art('building_cost_row', 86, row.y, 915, 103);
        // 货币图标按运行时币种取星尘/金币 90×90 正式图标（Ardot 示例两行均为 icon_baoshi 占位）
        p.art(row.icon, 140, row.y + 6.5, 90, 90);
      }
      const ok = row.need == null || row.have >= row.need;
      p.text(row.label, 259, row.y + 22, 96, 60, 48,
        { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
      // Ardot 92:630 数值为「拥有/需求」双色：拥有数达标绿 #72d779、不足 #ff6b6b，
      // 「/需求」保持白字（Ardot 示例 100/206：100 绿、/206 白），整段在 (478,268) 内居中
      if (row.need != null) {
        const haveStr = String(row.have);
        const needStr = '/' + row.need;
        ctx.save();
        ctx.font = FontSystem.font(p.len(48), 'bold');
        const wHave = ctx.measureText(haveStr).width / p.sx;
        const wNeed = ctx.measureText(needStr).width / p.sx;
        ctx.restore();
        const startX = 478 + (268 - (wHave + wNeed)) / 2;
        p.text(haveStr, startX, row.y + 22, wHave, 60, 48,
          { align: 'left', color: ok ? '#72d779' : '#ff6b6b', stroke: '#000000', strokeWidth: 2 });
        p.text(needStr, startX + wHave, row.y + 22, wNeed, 60, 48,
          { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
      } else {
        p.text(String(row.have), 478, row.y + 22, 268, 60, 48,
          { align: 'center', color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
      }
      let checkDrawn = false;
      if (artOn && ok) checkDrawn = p.art('building_check', 869, row.y + 19, 77, 65);
      if (!checkDrawn) {
        p.text(ok ? '✓' : '✕', 869, row.y + 19, 77, 65, 48, { color: ok ? '#72d779' : '#ff6b6b' });
      }
    }

    // 升级按钮（Ardot 92:640 @(272,1432,544×167)，文案 92:635 @(335,1442,418×142) fs78）
    const canUpgrade = !maxed && !!bld.canAfford;
    if (artOn) {
      p.art('building_upgrade_btn', 272, 1432, 544, 167, { alpha: canUpgrade ? 1 : 0.55 });
      p.text(maxed ? '已满级' : (canUpgrade ? '升级' : '资源不足'), 335, 1442, 418, 142, 78,
        { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });
    } else if (canUpgrade) {
      this._primaryButton({ x: L.btnX, y: L.btnY, w: L.btnW, h: L.btnH, r: 10 }, '升级');
    }
  }

  /**
   * 绘制兵种详情/升级面板
   */
  /**
   * 替换目标窗口（2026-12-11）：列出 6 个上阵槽位，点选其一完成替换。
   * 几何全部来自 replacePickerLayout，与 Game._handleReplacePickerTap 同源。
   */
  _drawReplacePicker(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const L = RenderSystem.replacePickerLayout(w, h);
    const pendingId = gameState.replacePickerUnitId;
    const unitCards = gameState.unitCards || [];
    const pending = unitCards.find(u => u.id === pendingId);
    const slots = (gameState.deploymentSummary && gameState.deploymentSummary.units) || [];

    // 遮罩
    this._modalDimActive = true;
    this._drawModalScrim('rgba(0,0,0,0.6)');

    // 2026-12-22 完整迁移 Ardot 替换窗口彩色美术稿：母版 1088×1420。
    const p = new ModalPainter(ctx, { x: L.panelX, y: L.panelY, w: L.panelW, h: L.panelH }, 1088, 1420);
    const artOn = this._artEnabled !== false;
    if (artOn) {
      p.art('replace_bg', 0, 0, 1088, 1420);
      p.art('replace_text_bg', 45.5, 183, 997, 1054);
      p.art('replace_title_bg', 186.5, 228, 715, 69);
    }

    // 标题 + 副标题（运行时：待上阵兵种名；括号按 Ardot 92:657 为【】）
    p.text('选择替换的目标', 306, 47, 476, 98, 68, { color: '#ffffff', stroke: '#000000', strokeWidth: 3 });
    const pendingName = pending?.name || pendingId || '';
    p.text(`将【${pendingName}】上阵·点选要替换的槽位`, 256, 235.5, 576, 52, 36,
      { color: '#ffffff', stroke: '#000000', strokeWidth: 2 });

    // 关闭按钮（命中几何与 Game 同源，用 L.close）
    if (artOn) p.art('modal_btn_close_blue', 943, 25, 128, 132);
    else this._drawCloseButton(L.close, { style: 'detail', fontSize: 15 });

    // 6 个槽位卡（3列×2行，逻辑矩形来自 layout）。
    // 2026-12-29 同步 Ardot C_ReplaceCard（200:17，COMPONENT_SET，Quality 6 变体）：
    //   每张卡拆为三层 ——
    //   ① img:frame 268×398 @(0,0)：按品质取 modal/replace_card_<quality> 卡框（仅卡框，无烤死立绘/等级）；
    //   ② img:unit 216×336 @(26,27)：运行时按槽位 artIndex 画真实兵种立绘（fit cover，与图鉴卡同策略）；
    //   ③ txt:unitLevel @(87.5,323,93×46) fs30 粗体 #fff071 黑描边 2（母版 px）：运行时 Lv.等级。
    //   空槽位保留卡框（灰）+「空槽位」提示；美术通道关闭/卡框缺失时才回落程序化卡面。
    const QUALITY_COLORS = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
    const CARD_W = 268, CARD_H = 398, CARD_GAP_X = 40, CARD_GAP_Y = 43;
    const GRID_X = 102, GRID_Y = 341;
    for (let i = 0; i < L.cells.length; i++) {
      const c = L.cells[i];
      const sd = slots[i] || { empty: true, slot: i };
      const quality = sd.quality || 1;
      const qColor = QUALITY_COLORS[quality - 1] || '#9ca3af';
      const cardKey = QUALITY_CARD_KEY[quality] || QUALITY_CARD_KEY[1];
      const col = i % 3;
      const row = Math.floor(i / 3);
      const mx = GRID_X + col * (CARD_W + CARD_GAP_X);
      const my = GRID_Y + row * (CARD_H + CARD_GAP_Y);
      let frameDrawn = false;
      if (artOn) frameDrawn = p.art(cardKey, mx, my, CARD_W, CARD_H);
      if (frameDrawn) {
        if (!sd.empty) {
          // 立绘层 img:unit：母版 (26,27,216,336)
          const ur = p.rect(mx + 26, my + 27, 216, 336);
          let unitDrawn = false;
          if (sd.artIndex >= 1 && sd.artIndex <= 40) {
            unitDrawn = this._artUnit(sd.artIndex, ur.x, ur.y, ur.w, ur.h, false,
              { alpha: 1, fit: 'cover' });
          }
          if (!unitDrawn) {
            ctx.save();
            ctx.fillStyle = qColor;
            ctx.font = FontSystem.font(p.len(120), 'bold');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(sd.icon || '?', ur.x + ur.w / 2, ur.y + ur.h / 2);
            ctx.restore();
          }
          // 等级文字层 txt:unitLevel
          p.text(`Lv.${sd.level || 1}`, mx + 87.5, my + 323, 93, 46, 30,
            { color: '#fff071', stroke: '#000000', strokeWidth: p.len(2) });
        } else {
          p.text('空槽位', mx + 87.5, my + 323, 93, 46, 30,
            { color: 'rgba(255,255,255,0.78)' });
        }
        continue;
      }

      // ---- 程序化兜底（美术通道关闭 / 卡框素材不可用）----
      this._cardBg({ x: c.x, y: c.y, w: c.w, h: c.h, r: 10 }, {
        tintGradient: ['rgba(46,72,112,0.96)', 'rgba(20,36,62,0.97)'],
        tint: 'rgba(20,36,62,0.97)',
        border: sd.empty ? 'rgba(150,180,215,0.40)' : qColor,
        flat: true,
      });
      // 立绘（居中偏上，运行时）
      let artDrawn = false;
      if (!sd.empty && sd.artIndex >= 1 && sd.artIndex <= 40) {
        const artSpan = c.h - 26;
        ctx.save();
        this._roundRectPath(c.x + (c.w - artSpan) / 2, c.y + 20, artSpan, artSpan, 8);
        ctx.clip();
        artDrawn = this._artUnit(sd.artIndex, c.x + (c.w - artSpan) / 2, c.y + 20,
          artSpan, artSpan, true, { alpha: 0.98, fit: 'contain' });
        ctx.restore();
      }
      // 底部等级条（运行时）
      this._roundRectPath(c.x + 4, c.y + c.h - 24, c.w - 8, 20, 6);
      ctx.fillStyle = 'rgba(6,14,30,0.88)';
      ctx.fill();
      ctx.fillStyle = sd.empty ? 'rgba(198,220,244,0.72)' : UI_THEME.cloud;
      ctx.font = 'bold 10px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = sd.empty ? '空槽位' : `Lv.${sd.level || 1}`;
      ctx.fillText(label, c.x + c.w / 2, c.y + c.h - 14, c.w - 12);
      if (!artDrawn && !sd.empty) {
        ctx.fillStyle = qColor;
        ctx.font = 'bold 22px "SourceHanSansSC"';
        ctx.fillText(sd.icon || '?', c.x + c.w / 2, c.y + c.h / 2);
      }
    }

    // 底部提示（固定文，与 Ardot 一致）
    const tipR = p.rect(256, 1288, 576, 52);
    ctx.fillStyle = '#064c93';
    ctx.font = FontSystem.font(p.len(36), 'bold');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('点选槽位完成替换·点击空白处取消', tipR.x + tipR.w / 2, tipR.y + tipR.h / 2);
    ctx.textBaseline = 'alphabetic';
  }

  _drawUnitDetailPanel(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const unit = gameState.unitDetailData;
    const profile = gameState.profile;
    const isOwned = unit.owned !== false;

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    this._drawModalScrim('rgba(0,0,0,0.6)');

    // 几何全部来自 *Layout()（与 Game._handleUnitDetailTap 同源），只把 Ardot 母版美术映射进来
    const L = RenderSystem.unitDetailPanelLayout(w, h);
    const { panelX, panelW, panelH, panelY } = L;
    const acts = RenderSystem.unitDetailActionLayout(w, h);
    const qColors = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
    const quality = unit.quality || 1;
    const qColor = qColors[quality - 1] || '#9ca3af';
    const accentColor = QUALITY_ACCENT[quality] || '#a1d869';
    const qArt = QUALITY_ART[quality] || QUALITY_ART[2];
    const artOn = this._artEnabled !== false;

    // 2026-12-22 完整迁移 Ardot 兵种详情彩色美术稿：母版 1088×1907（C_ModalUnitDetail）
    const p = new ModalPainter(ctx, { x: L.panelX, y: L.panelY, w: L.panelW, h: L.panelH }, 1088, 1907);
    if (artOn) {
      p.art(qArt.bg, 0, 0, 1088, 1907);
      p.art(qArt.glow, 51, -222, 986, 616);
      p.art(qArt.arc, 47, 253, 994, 81);
      p.art('modal_text_bg', 45.5, 444, 997, 1192);
    } else {
      this._cardBg({ x: L.panelX, y: L.panelY, w: L.panelW, h: L.panelH }, {
        r: 18,
        tintGradient: ['rgba(32,52,84,0.985)', 'rgba(14,26,48,0.99)'],
        tint: 'rgba(16,30,54,0.99)',
        border: qColor,
        flat: true,
      });
    }

    // 半身立绘：母版 (39,-413.5,1010,842)，只取源图上方 65% 保证头部完整
    const artR = p.rect(39, -413.5, 1010, 842);
    let detailArtDrawn = false;
    if (unit.artIndex >= 1 && unit.artIndex <= 40) {
      detailArtDrawn = this._artUnit(unit.artIndex, artR.x, artR.y, artR.w, artR.h, false,
        { alpha: 1, fit: 'contain', crop: { bottom: 0.35 } });
    }
    if (!detailArtDrawn) {
      ctx.save();
      ctx.font = FontSystem.font(p.len(150), 'bold');
      ctx.fillStyle = qColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unit.icon || '?', artR.x + artR.w / 2, artR.y + artR.h / 2);
      ctx.restore();
    }

    // 彩带（Ardot 89:4 panel_caidai_lv）：图层在立绘之上、所有文字之下
    if (artOn) p.art(qArt.ribbon, -81, 331, 1250, 193);

    // 关闭按钮：Ardot 图优先；命中几何与 Game 同源
    if (artOn) p.art('modal_btn_close', 972, 34.5, 84, 84);
    else this._drawCloseButton({ x: panelX + panelW - 35, y: panelY + 4, w: 28, h: 28 },
      { style: 'card', fontSize: 17, glyph: '×' });

    // 名称（母版 92:231，78px 白字黑描边）
    p.text(unit.name || '?', 377, 309, 338, 113, 78,
      { color: '#ffffff', stroke: '#000000', strokeWidth: p.len(4) });

    // 2026-12-28 对齐 C_ModalUnitDetail 最新结构：组件按 Quality 6 变体 ×（已拥有 / 未拥有）分组。
    // 头部只保留「名称 + 居中战斗风格行」——品质名文字（原 121:619「传说」）已从设计稿移除，
    // 品质改由整套变体素材（底图/彩带/标题弧/顶部光晕）与强调文字色表达。
    // 已拥有：等级徽章 121:348 @(83,507) + Lv（重点色随品质）；未拥有：无等级徽章、无 Lv 文案。
    if (isOwned) {
      if (artOn) p.art('modal_level_badge', 83, 507, 133, 66);
      p.text(`Lv.${unit.level}`, 99, 508, 104, 62, 42,
        { color: accentColor, stroke: '#000000', strokeWidth: p.len(4) });
    }

    // 战斗风格行（Ardot 类别 Frame：水平居中、hug contents、gap 40，单项 222×80 = 图标72×80 + 文字@89）
    // 运行时按 combatStyles 顺序渲染 0~2 项（17 个兵种有双战斗方式），整行按总宽居中于 1088 母版。
    const styleNames = { melee: '近战', ranged: '远程', defense: '防御', magic: '法术' };
    const STYLE_ICON = { melee: 'modal_style_melee', ranged: 'modal_style_ranged',
      defense: 'modal_style_defense', magic: 'modal_style_magic' };
    const combatStyles = (unit.combatStyles || []).filter(s => styleNames[s] || s);
    if (combatStyles.length) {
      const ITEM_W = 222, ITEM_GAP = 40, ROW_Y = 408;
      const totalW = combatStyles.length * ITEM_W + (combatStyles.length - 1) * ITEM_GAP;
      const startX = (1088 - totalW) / 2;
      combatStyles.forEach((s, i) => {
        const ix = startX + i * (ITEM_W + ITEM_GAP);
        if (artOn) {
          p.art(STYLE_ICON[s] || 'modal_style_melee', ix, ROW_Y, 72, 80);
        } else {
          const iconR = p.rect(ix, ROW_Y, 72, 80);
          this._artIcon(ART_PREFIXES.synergy, s,
            iconR.x + iconR.w / 2, iconR.y + iconR.h / 2, Math.min(iconR.w, iconR.h) * 0.9, 1);
        }
        p.text(styleNames[s] || s, ix + 89, ROW_Y, 120, 80, 60,
          { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: p.len(4) });
      });
    }

    // 属性区：NotOwned 无等级组，Frame 2 @y524.5（Owned @587），整体上移 62.5
    const statShift = isOwned ? 0 : -62.5;
    const statRows = [
      ['modal_stat_attack',     '攻击',     unit.attackCoeff.toFixed(2),                 86,  587, 106,   607,   54, 55],
      ['modal_stat_hp',         '生命',     unit.hpCoeff.toFixed(2),                     561, 587, 578,   607.5, 60, 53],
      ['modal_stat_speed',      '速度',     unit.speedCoeff.toFixed(2),                  86,  693, 109,   711,   48, 59],
      ['modal_stat_range',      '射程',     `${unit.attackRange}格`,                     561, 693, 576,   709.5, 64, 62],
      ['modal_stat_production', '生产',     `${Number(unit.productionTime || 3).toFixed(1)}s`, 86, 799, 104.5, 815.5, 57, 62],
      ['modal_stat_barracks',   '建筑生命', `${Math.round(unit.barracksDurability || 20)}`, 561, 799, 577.5, 824, 61, 45],
    ];
    for (const [iconKey, label, value, bx, rawBy, ix, rawIy, iw, ih] of statRows) {
      const by = rawBy + statShift;
      const iy = rawIy + statShift;
      if (artOn) {
        p.art('modal_stat_row', bx, by, 440, 94);
        p.art('modal_stat_icon_plate', bx + 7, by + 6.5, 82, 82);
        p.art(iconKey, ix, iy, iw, ih);
      }
      p.text(label, bx + 98, by + 16.5, 182, 61, 42,
        { align: 'left', color: '#32496b' });
      p.text(value, bx + 230, by + 16.5, 182, 61, 42,
        { align: 'right', color: '#ffffff', stroke: '#000000', strokeWidth: p.len(3) });
    }

    // 特殊（运行时文案）
    if (unit.special && unit.special.desc) {
      const specialShift = isOwned ? 0 : -33;
      if (artOn) p.art('modal_skill_row_mid', 86, 907 + specialShift, 916, 84);
      p.text(`特殊：${unit.special.desc}`, 116, 915 + specialShift, 857, 66, 42,
        { align: 'left', color: accentColor, stroke: '#000000', strokeWidth: p.len(4) });
    }

    // 技能列表（3蓝默认 + 2紫Lv.6/12 + 1橙Lv.18；品质≥5 默认解锁橙色主动）
    const skills = unit.skills || [];
    const isSkillUnlocked = (sk) =>
      (sk.unlockLevel || 1) <= 1
      || (sk.kind === 'active' && (unit.quality || 1) >= 5)
      || (unit.level || 1) >= (sk.unlockLevel || 1);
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
    const unlockedCount = skills.filter(isSkillUnlocked).length;
    const skillShift = isOwned ? 0 : -3.5;
    if (artOn) p.art('modal_skill_header', 85, 1005 + skillShift, 916, 84);
    p.text(`技能（${unlockedCount}/${skills.length}）`, 116.5, 1013 + skillShift, 885, 66, 42,
      { align: 'left', color: '#ffffff', stroke: '#000000', strokeWidth: p.len(4) });
    for (let i = 0; i < 6; i++) {
      const rowY = 1098 + i * 84 + skillShift;
      if (artOn && (i === 1 || i === 3 || i === 5)) {
        p.art(i === 5 ? 'modal_skill_row_bottom' : 'modal_skill_row_mid', 85, rowY - 7, 916, 85);
      }
      const sk = skills[i];
      if (!sk) continue;
      const unlocked = isSkillUnlocked(sk);
      const isActive = sk.kind === 'active';
      // Ardot 92:209-223 / 131:132-142：已解锁被动名 #ffffff、已解锁主动名 #ffa668（均 fs36 + 黑描边 sw4）；
      // 说明列已解锁恒为白字；未解锁整行 #5a677a 无描边。
      const nameColor = unlocked ? (isActive ? '#ffa668' : '#ffffff') : '#5a677a';
      const descColor = unlocked ? '#ffffff' : '#5a677a';
      const nameOpts = unlocked
        ? { align: 'left', color: nameColor, stroke: '#000000', strokeWidth: p.len(4) }
        : { align: 'left', color: nameColor };
      const descOpts = unlocked
        ? { align: 'left', color: descColor, stroke: '#000000', strokeWidth: p.len(4) }
        : { align: 'left', color: descColor };
      p.text(sk.name, 116, rowY, 216, 66, 36, nameOpts);
      p.text(`${isActive ? '主动' : '被动'}・${skLabel(sk)}`, 402, rowY, 355, 66, 36, descOpts);
      if (!unlocked) {
        p.text(`锁 Lv.${sk.unlockLevel}`, 757, rowY, 216, 66, 36,
          { align: 'right', color: '#5a677a' });
      } else if (isActive) {
        // Ardot 131:133：已解锁主动技能右侧显示「主动」标签（替换被动行的对勾）
        p.text('主动', 757, rowY, 216, 66, 36,
          { align: 'right', color: '#ffa668', stroke: '#000000', strokeWidth: p.len(4) });
      } else if (artOn) {
        // 对勾垂直居中于行（Ardot 92:227-229 @y1108/1189/1270，行高 66 / 对勾高 51）
        p.art('modal_icon_check', 911.88, rowY + 7.5, 61, 51);
      }
    }

    // 招募进度 / 解锁消耗（运行时）
    const recruitNeeded = (unit.recruitRequired || 0) * unit.level;
    const recruitCurrent = unit.recruitCount || 0;
    const recruitReady = recruitNeeded > 0 && recruitCurrent >= recruitNeeded;
    const isMaxLevel = unit.level >= MAX_UNIT_LEVEL;
    let canUpgrade = false;

    if (isOwned) {
      if (artOn) {
        p.art('modal_prog_bg', 237, 520, 678, 40);
        const fillR = p.rect(239.5, 522.5, 673, 35);
        const ratio = isMaxLevel ? 1 : Math.min(1, recruitCurrent / Math.max(1, recruitNeeded));
        ArtSystem.draw(ctx, 'modal/modal_prog_fill', fillR.x, fillR.y,
          Math.max(1, fillR.w * ratio), fillR.h, { alpha: 1, fit: 'fill' });
      }
      // Ardot 92:402：白字黑描边 sw4，右对齐于 (936,509.5,66,61)
      p.text(isMaxLevel ? '已满级' : `${recruitCurrent}/${recruitNeeded}`, 936, 509.5, 66, 61, 42,
        { align: 'right', color: '#ffffff', stroke: '#000000', strokeWidth: p.len(4) });
    }

    if (isOwned && !isMaxLevel) {
      // === 升级消耗 ===（运行时成长 + 正式资源图标）
      const cost = unit.upgradeCost || { starDust: 0, gold: 0 };
      const scaledStarDust = Math.floor((cost.starDust || 0) * Math.pow(UPGRADE_COST_GROWTH, unit.level - 1));
      const scaledGold = Math.floor((cost.gold || 0) * Math.pow(UPGRADE_COST_GROWTH, unit.level - 1));
      const hasStarDust = (profile?.stardust || 0) >= scaledStarDust;
      const hasGold = (profile?.gold || 0) >= scaledGold;
      canUpgrade = recruitReady && hasStarDust && hasGold;
      if (artOn) {
        // Ardot 92:12：底条 → 图标 → 数值；图标必须压在底条之上，否则被底条盖住
        p.art('modal_cost_bar', 63, 1645, 204, 80);
        p.art('modal_cost_bar', 299.5, 1645, 204, 80);
        p.art('modal_icon_stardust', 46, 1642, 90, 90);
        p.art('modal_icon_gold', 282.5, 1642, 90, 90);
      }
      p.text(scaledStarDust, 119, 1645, 132, 80, 42,
        { align: 'right', color: hasStarDust ? '#72d779' : '#ff8080',
          stroke: '#000000', strokeWidth: p.len(4) });
      p.text(scaledGold, 355.5, 1645, 132, 80, 42,
        { align: 'right', color: hasGold ? '#72d779' : '#ff8080',
          stroke: '#000000', strokeWidth: p.len(4) });
    }

    // 底部按钮：美术铺到代码命中矩形，文案全部运行时注入
    const deployedUnits = profile?.deployment?.units || [];
    const isDeployed = deployedUnits.includes(unit.id);
    const drawAction = (rect, label, disabled = false, primary = false) => {
      if (artOn) {
        const artKey = primary ? 'modal_btn_primary'
          : (disabled ? 'modal_btn_secondary_disabled' : 'modal_btn_secondary');
        ArtSystem.draw(ctx, 'modal/' + artKey, rect.x, rect.y, rect.w, rect.h,
          { alpha: 1, fit: 'fill' });
      } else {
        this._cardBg(rect, {
          r: 10,
          tintGradient: disabled ? NIGHT.cardSoft : ['rgba(92,64,24,0.95)', 'rgba(48,32,16,0.96)'],
          tint: disabled ? NIGHT.solid : 'rgba(48,32,16,0.96)',
          border: disabled ? NIGHT.borderDim : 'rgba(251,191,36,0.6)',
          flat: true,
        });
      }
      ctx.save();
      ctx.font = FontSystem.font(p.len(60), 'bold');
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = disabled ? '#3b4650' : '#000000';
      ctx.lineWidth = p.len(5);
      ctx.lineJoin = 'round';
      const tx = rect.x + rect.w / 2;
      const ty = rect.y + rect.h / 2;
      ctx.strokeText(label, tx, ty);
      ctx.fillText(label, tx, ty);
      ctx.restore();
    };

    if (!isOwned) {
      // Ardot 121:572 按钮组：单个「前往获取」@(315,1702.5,458,122)，橙底 btn_erji_cheng_001
      drawAction(acts.goto, '前往获取', false, true);
    } else {
      // Ardot 母版：左「升级」(92:394 灰底)、右「已上阵/上阵」(92:389 绿底)。
      // 文案固定按设计稿：条件不足只切禁用底图与描边色，不改文字。
      drawAction(acts.upgrade, '升 级', isMaxLevel || !canUpgrade);
      drawAction(acts.deploy, isDeployed ? '已上阵' : '上 阵');
    }

    // Ardot 未拥有分组（131:114，随 Quality 变体各一份）：
    // 底牌 131:154 @(48,-8.5,227,145) + 「未拥有」fs60 白字黑描边 sw4 @(66,-0.5,191,91)，位于最顶层。
    // 该分组内只有底牌 / Frame 2（属性·特殊·技能）/ 单个黄底按钮，不含等级徽章与品质名。
    if (!isOwned) {
      if (artOn) p.art('modal_notowned_badge', 48, -8.5, 227, 145);
      p.text('未拥有', 66, -0.5, 191, 91, 60,
        { color: '#ffffff', stroke: '#000000', strokeWidth: p.len(4) });
    }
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
    this._drawModalScrim('#050914');
    const full = this._bgFullRect();
    this._art(RESULT_BG[isWin ? 'won' : 'lost'], 0, full.y, this.screenWidth, full.h, { fit: 'cover', alpha: 0.7 });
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
    ctx.font = '12px "SourceHanSansSC"';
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
      ctx.font = 'bold 14px "SourceHanSansSC"';
      // 箭头已含方向，数值取绝对值，避免出现「▼-22」双负号
      const arrow = up ? '▲+' : '▼';
      ctx.fillText(`奖杯 ${arrow}${Math.abs(rewards.trophyDelta)}  →  ${rewards.trophies}杯`, cx, cy - 10);
      // 段位变动标记
      if (rewards.tierUp) {
        ctx.fillStyle = UI_THEME.gold;
        ctx.font = 'bold 12px "SourceHanSansSC"';
        ctx.fillText(`⬆ 晋升【${rewards.tier.icon}${rewards.tier.label}】！`, cx, cy + 8);
      } else {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '11px "SourceHanSansSC"';
        ctx.fillText(`${rewards.tier.icon}${rewards.tier.label}段位`, cx, cy + 8);
      }
    }

    // 招募进度
    const recruitSummary = gameState.recruitSummary || [];
    if (recruitSummary.length > 0) {
      const recruitText = recruitSummary.slice(0, 4).map(r => `${r.icon}×${r.count}`).join('  ');
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px "SourceHanSansSC"';
      ctx.fillText('本局招募: ' + recruitText + (recruitSummary.length > 4 ? ' ...' : ''), cx, cy + 24);

      // 胜利时显示招募进度减半提示
      if (isWin) {
        ctx.fillStyle = '#C4B5FD';
        ctx.font = '10px "SourceHanSansSC"';
        ctx.fillText('（胜利招募进度×0.5，通过抽卡获取更多兵种）', cx, cy + 40);
      }
    }

    if (!isWin) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = 'bold 13px "SourceHanSansSC"';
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
        ctx.font = 'bold 13px "SourceHanSansSC"';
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
        ctx.font = 'bold 17px "SourceHanSansSC"';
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
    // 外框铺满物理全屏（含刘海），挖洞坐标仍在内容区；nonzero 规则下洞内保持透明
    const tutFull = this._bgFullRect();
    ctx.rect(0, tutFull.y, w, tutFull.h);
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
    ctx.font = 'bold 20px "SourceHanSansSC"';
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
    ctx.font = 'bold 14px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`\u65b0\u624b\u5f15\u5bfc ${tut.step + 1}/4`, w / 2, cardY + 20);

    // 正文（按字符宽度自动换行，最多3行）
    ctx.fillStyle = NIGHT.body;
    ctx.font = '12px "SourceHanSansSC"';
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
    ctx.font = '10px "SourceHanSansSC"';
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

  drawLobby(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const profile = gameState.profile;

    // === 大厅 v4：430×873 基准画布等比适配（2026-12-10）===
    // k = min(w/430, h/873)；设计稿 1206 像素按 k*430/1206 换算。
    // 430×932 时 k=1，与既有手调表现逐像素一致；其它机型整套布局等比缩放，平板横向留边。
    const { k, designS } = lobbyFit(w, h);
    const S = designS;
    const px = (v) => Math.round(v * S);
    const art = (key, x, y, bw, bh, alpha = 1) => this._art(key, x, y, bw, bh, { alpha });

    // 背景：新 bg 已铺满（含天空暗纹），保留极轻暗角保证顶部/底部文字可读
    // 暗角随背景一起延伸到物理全屏，避免安全区上下出现亮度断层
    this._drawBackdrop(w, h, 1);
    const full = this._bgFullRect();
    const vg = ctx.createLinearGradient(0, full.y, 0, full.y + full.h);
    vg.addColorStop(0, 'rgba(6,18,38,0.26)');
    vg.addColorStop(0.18, 'rgba(6,18,38,0)');
    vg.addColorStop(0.82, 'rgba(6,18,38,0)');
    vg.addColorStop(1, 'rgba(6,18,38,0.20)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, full.y, w, full.h);

    const ladderTier = gameState.ladderTier;
    const ladderProgress = gameState.ladderProgress;

    // === 描边文字：标注图统一参数（思源黑体 bold / 白字 / 黑描边 / 投影）===
    const outlineText = (text, cx, cy, size, opts = {}) => {
      const o = opts || {};
      const fs = Math.max(8, Math.round(size * (o.scale === undefined ? S : o.scale)));
      ctx.save();
      ctx.font = `bold ${fs}px "SourceHanSansSC"`;
      ctx.textAlign = o.align || 'center';
      ctx.textBaseline = o.vAlign || 'middle';
      ctx.lineJoin = 'round';

      // 投影：仅显式传 shadowBlur 时启用（标注图功能按钮投影 7）；其他文字维持无投影
      if (o.shadowBlur) {
        ctx.shadowColor = o.shadowColor || 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = o.shadowBlur;
        ctx.shadowOffsetY = o.shadowOffsetY === undefined ? 1 : o.shadowOffsetY;
      }

      // stroke 为 0 代表不要描边
      const strokeWidth = o.stroke === undefined ? Math.max(2, px(4)) : o.stroke;
    
      if (strokeWidth > 0) {
        ctx.lineWidth = strokeWidth;
        ctx.strokeStyle = o.strokeColor || '#000000';
        if (typeof ctx.strokeText === 'function') ctx.strokeText(text, cx, cy);
      }
    
      ctx.fillStyle = o.fill || '#ffffff';
      if (typeof ctx.fillText === 'function') ctx.fillText(text, cx, cy);
      ctx.restore();
    };
    
    // === 顶部资源栏 ===
    // 2026-12-08：统一由 renderScreen 尾部的 _drawResourceBar 绘制（同款素材布局），
    // 此处原有重复绘制已移除，避免大厅叠画两份。

    // 设置入口已于 2026-12-10 迁入账号窗口：大厅不再绘制 lobby_setting_base / hud_setting，
    // 也不再保留 [w-45,w-10]×[10,40] 命中（见 Game.handleLobbyClick）。

    // === 左上玩家信息卡：zuo_mc 名称条 + zuo_zl 战力条 ===
    const card = lobbyPlayerCardRect(w, h);
    art('ui/lobby_name_bar', card.x, card.y, px(383), px(115), 1);
    art('ui/lobby_arrow', card.x + px(325), card.y + px(10) + Math.max(8, Math.round(36 * S))/2, px(21), px(11), 1);
    outlineText((gameState.accountInfo?.nickname || '领主'), card.x + px(45), card.y + px(15), 36,
      { align: 'left', vAlign:'top', scale: S, fill: '#ffffff', stroke: 2 ,strokeColor:'#01305C'});
    if (gameState.accountInfo?.uid) {
      outlineText('账号尾号 ' + gameState.accountInfo.uid.slice(-6), card.x + px(45), card.y + px(70), 30,
        { align: 'left', vAlign: 'top', scale: S, fill: '#063D70' , stroke: 0});
    }
    art('ui/lobby_power_bar', card.x, card.y + px(135), px(420), px(117), 1);
    art('ui/lobby_power_icon', card.x + px(350), card.y + px(155), px(26), px(28), 1);
    if (gameState.powerInfo) {
      const pi = gameState.powerInfo;
      outlineText('战力' + pi.total, card.x + px(45), card.y + px(150), 36,
        { align: 'left', vAlign: 'top', scale: S, fill: '#ffffff', stroke: 1.5 });
      outlineText(
        `段位参考 ${pi.reference}`,
        card.x + px(45), card.y + px(205), 30,
        { align: 'left', vAlign: 'top', scale: S, fill: '#7E560A', stroke: 0, shadow: false });
    }

    // === 右上功能按钮纵列（分享/任务/成就/排行榜[+通行证]）===
    // 与 Game.lobbyRowCount() 同源：排行榜固定 idx=3，通行证随 battlePass 折叠（5/4）。
    const _features2 = ConfigLoader.getSafe('game')?.features || {};
    const _rowCount = _features2.battlePass !== false ? 5 : 4;
    const funcArt = ['icons/lobby_share', 'icons/lobby_quest', 'icons/lobby_achieve',
      'icons/nav_rank', 'icons/lobby_pass'];
    const funcLbl = ['分享', '任务', '成就', '排行榜', '通行证'];
    const shareClaimed = gameState.shareRewardClaimed;
    for (let i = 0; i < _rowCount; i++) {
      const rect = lobbyFuncBtnRect(i, w, h, _rowCount);
      this._drawPressed(rect, gameState.press, () => {
        const cx = rect.x + rect.w / 2;
        // 图标尺寸从按钮 rect 派生（上留 px(20)、下留文字带 px(14)），
        // 不再用固定 px(110) 与 48px 上限打架；430 屏图标 36px、文字 y=98，零重叠。
        const iconS = rect.h - px(20) - px(14);
        const iconCx = cx;
        const iconX = iconCx - iconS / 2;
        const iconY = rect.y + px(20);
        art(funcArt[i], iconX, iconY, iconS, iconS, 1);
        outlineText(funcLbl[i], iconCx, rect.y + rect.h - px(10), 38,
        { scale: S, fill: '#ffffff', stroke: 4, shadowBlur: 7 });
        if (i === 0 && !shareClaimed) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(rect.x + rect.w - 5, rect.y + 5, 4, 0, Math.PI * 2); ctx.fill();
        }
        // 正方形边长线框基准：青色实线=图标边长框，黄色虚线=按钮正方形 rect（w=h，来自 Layout）
        if (this.showFuncIconGuide) {
          ctx.save();
          ctx.lineWidth = Math.max(1, S);
          ctx.strokeStyle = '#00e5ff';
          ctx.strokeRect(iconX, iconY, iconS, iconS);
          // 模拟画布/基础库可能没有 setLineDash：虚线降级为实线，不影响主流程
          if (typeof ctx.setLineDash === 'function') {
            ctx.setLineDash([Math.max(2, S * 2), Math.max(2, S * 2)]);
          }
          ctx.strokeStyle = 'rgba(255, 210, 63, 0.9)';
          ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
          ctx.fillStyle = '#00e5ff';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.font = `${Math.max(10, px(22))}px SourceHanSansSC`;
          ctx.fillText(`图标边长 ${Math.round(iconS)}`, iconX + iconS, iconY - Math.max(2, S));
          ctx.restore();
        }
      });
    }

    // === 大段位城堡：按段位显示 rank_01~08（2026-12-09 移除单一 ui/lobby_castle，还原段位化逻辑）===
    // 组合单元整体在 [顶部玩家卡/功能按钮底, 上阵区上方] 内，坐标由 Layout.lobbySeasonCombo 统一计算
    const ladderComboLayout = (ladderTier || ladderProgress)
      ? lobbySeasonCombo(w, h, _rowCount) : null;
    // index 0-7 对应 rank_01(青铜)~rank_08(王者)；底栏「大厅」按钮仍用 ui/lobby_castle，素材不删。
    const rankKey = ladderTier
      ? String((ladderTier.index || 0) + 1).padStart(2, '0')
      : '01';
    if (ladderComboLayout && ladderTier) {
      const { badgeR, badgeY } = ladderComboLayout;
      const cx = w / 2;
      // 历史尺寸 badgeR*2（小于标注图时期的 2.6 系数），不挤压下方进度条
      const badgeImgSize = Math.round(badgeR * 2);
      // 段位城堡与夜景背景的物理整合：接地阴影在城堡之前，环境色/土台压暗/边缘雾在城堡之后。
      this._artIcon(ART_PREFIXES.rank, rankKey, cx, badgeY + px(80), badgeImgSize, 1);
    }

    // === 段位进度条：prog_02 槽 + prog_01 填充 + 奖杯 + 杯数文字 ===
    if (ladderTier && ladderProgress) {
      const { barX, barY, barH, trophyCx, trophyCy, trophySize } = ladderComboLayout;
      const barW = ladderBarWidth(w, h);
      // 新素材贴图层（prog_02 槽 + prog_01 填充 + 奖杯），失败时上面的程序化绘制接管
      art('ui/lobby_progress_track', barX, barY - px(8), barW + px(48), barH + px(16), 1);
      const ratio = Math.max(0, Math.min(1, ladderProgress.ratio || 0));
      if (ratio > 0) art('ui/lobby_progress_fill', barX, barY, Math.max(px(20), barW * ratio), barH, 1);
      // 奖杯正方形（边长由 Layout.LADDER_TROPHY_SIZE 提供），中轴即进度条左端；与进度条共用水平中线
      art('ui/lobby_trophy', trophyCx - trophySize / 2, trophyCy - trophySize / 2,
        trophySize, trophySize, 1);
      ctx.save();
      ctx.shadowColor = 'rgba(6,14,30,0.95)';
      outlineText(`${ladderProgress.cur || 0}/${ladderProgress.need || 200}杯`,
        barX + barW / 2, barY + barH / 2, 36, { scale: S, fill: '#ffffff', stroke: 2, strokeColor:'#452368' });
      ctx.restore();
      // 赛季剩余天数（程序文本，标注图字号 30）
      const seasonText = gameState.seasonDaysLeft
        ? `赛季剩余${gameState.seasonDaysLeft}天` : '';
      if (seasonText) outlineText(seasonText, w / 2, barY + barH + px(50), 36,
        { scale: S, fill: '#FFF071', stroke: 6, shadow: 6 });
    }

    // === 上阵兵种卡：db_bc 底板 + 品质色卡底 + 40 兵种立绘 + 程序文字 ===
    const deployY = lobbyDeployLabelY(w, h);
    const deployCardY = lobbyDeployCardY(w, h);
    const deployCardH = lobbyDeployCardH(w, h);
    const panelW = lobbyDeployPanelW(w, h);
    const panelTop = lobbyDeployPanelTop(w, h);
    // 2026-12-10 修复：必须传 h，与 panelTop 使用同一 k；只传 w 会按 w/430 推导，
    // 导致 panel 高度与顶部定位错配（375 上 119 vs 102），贴图底边被拉低压向开战按钮。
    const box = { x: (w - panelW) / 2, y: panelTop, w: panelW, h: lobbyDeployPanelH(w, h), r: 12 };
    art('ui/lobby_panel', box.x - 2, box.y - 2, box.w + 4, box.h + 6, 0.92);
    outlineText('上阵兵种', w / 2, deployY, 48, {vAlign: 'top', scale: S, fill: '#ffffff', stroke: 2,
      strokeColor: '#01305c', shadow: false });

    if (profile && profile.deployment) {
      const deployables = ConfigLoader.getSafe('deployables');
      const units = profile.deployment.units || [];
      // 2026-12-11：卡牌资源更新为 157×242（LOBBY_DEPLOY_CARD_ART），显示仍按 430 基准 54×85。
      // 仅当极端窄屏总宽超出 panel 时按比例压缩卡宽兜底，标准屏严格保持资源比例。
      const n = units.length;
      const slotGap = lobbyDeploySlotGap(w, h);
      const wantedW = lobbyDeployCardW(w, h);
      const maxSlotW = n > 0 ? Math.floor((panelW - (n - 1) * slotGap) / n) : wantedW;
      const slotW = Math.max(1, Math.min(wantedW, maxSlotW));
      const totalW = n * slotW + Math.max(0, n - 1) * slotGap;
      const slotStartX = Math.round(box.x + (box.w - totalW) / 2);
      const y = deployCardY;
      const slotH = deployCardH;
      // 卡背景与底部文字底按 6 档品质取对应色素材（灰/绿/蓝/紫/橙/红），换图同名覆盖即可，无需改代码。
      const qSlots = ['ui/lobby_slot_gray', 'ui/lobby_slot_green', 'ui/lobby_slot_blue',
        'ui/lobby_slot_purple', 'ui/lobby_slot_orange', 'ui/lobby_slot_red'];
      const qTextBg = ['ui/lobby_text_gray', 'ui/lobby_text_green', 'ui/lobby_text_blue',
        'ui/lobby_text_purple', 'ui/lobby_text_orange', 'ui/lobby_text_red'];
      for (let i = 0; i < units.length; i++) {
        const ax = slotStartX + i * (slotW + slotGap);
        const unitId = units[i];
        const u = (unitId && deployables?.units?.[unitId]) ? deployables.units[unitId] : null;
        const q = u?.quality || 1;
        art(qSlots[Math.min(q - 1, qSlots.length - 1)], ax, y, slotW, slotH, 0.9);
        if (u) {
          const collected = profile.collectedUnits[unitId];
          const artIdx = getUnitArtIndex(unitId);
          let drawn = false;
          if (artIdx >= 1 && artIdx <= 40) {
            ctx.save();
            this._roundRectPath(ax, y, slotW, slotH, 8);
            ctx.clip();
            const baseH = slotH * 0.9;
            const artH = baseH * UNIT_CARD_ART_SCALE, artW = artH * 174 / 216;
            const artY = y + (baseH - artH) / 2;
            drawn = this._artUnit(artIdx, ax + slotW / 2 - artW / 2, artY, artW, artH, false,
              { alpha: 0.98, fit: 'cover' });
            ctx.restore();
          }
          if (!drawn) {
            ctx.fillStyle = QUALITY_COLORS[q - 1] || '#9ca3af';
            ctx.font = 'bold 22px "SourceHanSansSC"';
            ctx.textAlign = 'center';
            ctx.fillText(u.icon || '?', ax + slotW / 2, y + slotH * 0.46);
          }
          // 底部文字底：按新资源 136×40 / 卡框 157×242 等比、居中贴在卡底；只显示等级。
          const artSpec = LOBBY_DEPLOY_CARD_ART;
          const bandW = Math.max(1, Math.round(slotW * artSpec.textW / artSpec.cardW));
          const bandH = Math.max(1, Math.round(slotW * artSpec.textH / artSpec.cardW));
          const bandX = ax + Math.round((slotW - bandW) / 2);
          const bandY = y + slotH - bandH - 6;
          const bandKey = qTextBg[Math.min(q - 1, qTextBg.length - 1)];
          const bandDrawn = art(bandKey, bandX, bandY, bandW, bandH, 1);
          if (!bandDrawn) {
            ctx.fillStyle = 'rgba(6,14,30,0.80)';
            ctx.fillRect(bandX, bandY, bandW, bandH);
          }
          // 2026-12-11：品质文字已移除，等级居中显示；深蓝描边提升浅色品质底上的可读性
          ctx.save();
          ctx.font = `${Math.max(7, Math.round(bandH * 0.8))}px "SourceHanSansSC"`;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#000000';
          const lvText = 'Lv.' + (collected?.level || 1);
          const lvX = bandX + bandW / 2, lvY = bandY + bandH / 2;
          ctx.strokeText(lvText, lvX, lvY);
          ctx.fillStyle = '#FFF071';
          ctx.fillText(lvText, lvX, lvY);
          ctx.restore();
        } else {
          ctx.fillStyle = 'rgba(234,248,255,0.7)';
          ctx.font = '7px "SourceHanSansSC"';
          ctx.textAlign = 'center';
          ctx.fillText('空槽', ax + slotW / 2, y + slotH / 2);
        }
      }
    }

    // === 开战按钮：btn_kz 贴底 + 程序文本（选中态 xz 按放大处理）===
    // 联网入口已合并到「开战」按钮（异步 PvP 匹配 + 超时降级 AI），不再单独渲染联机/加入按钮
    const BL = { w: lobbyBattleBtnW(w, h), h: lobbyBattleBtnH(w, h) };
    const blY = lobbyBattleY(w, h);
    const battleRect = { x: (w - BL.w) / 2, y: blY, w: BL.w, h: BL.h };
    this._drawPressed(battleRect, gameState.press, () => {
      const bx = (w - BL.w) / 2;
      const pressed = !!gameState.press;
      const bw = pressed ? BL.w * 1.06 : BL.w;
      const bh = pressed ? BL.h * 1.06 : BL.h;
      art('ui/lobby_battle', (w - bw) / 2, blY - (bh - BL.h) / 2 + px(10), bw, bh, 1);
      const is = px(76);
      art('ui/lobby_battle_icon', w / 2 - px(150), blY + BL.h / 2 - is / 2, is, is, 1);
      outlineText('开战', w / 2 + px(30), blY + BL.h / 2 , 78, { scale: S, fill: '#ffffff', stroke: 4,shadow: 7 });
    });

    // 新手引导遮罩（Phase 6 重做：分步教学叠加层，由 renderScreen 统一调用 _drawTutorialOverlay）

    // 底部导航：大厅界面固定选中第 3 项「大厅」（索引 2），默认态与从子界面点回大厅都显示选中底图
    this._drawLobbyNav(gameState, 2);
  }



  /**
   * 底部导航栏（大厅与 4 个常驻子界面共用，常驻显示）
   * 5 项：商店 / 招募 / 大厅 / 布阵 / 科技；排行榜已移至右上角功能按钮。
   * @param {object} gameState
   * @param {number} activeIndex 当前选中项索引（大厅界面固定传 2，即「大厅」项）
   */
  _drawLobbyNav(gameState, activeIndex) {
    const ctx = this.ctx;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const { k, designS } = lobbyFit(w, h);
    const S = designS;
    const px = (v) => Math.round(v * S);
    const art = (key, x, y, bw, bh, alpha = 1) => this._art(key, x, y, bw, bh, { alpha });
    const outlineText = (text, cx, cy, size, opts = {}) => {
      const o = opts || {};
      const fs = Math.max(8, Math.round(size * (o.scale === undefined ? S : o.scale)));
      ctx.save();
      ctx.font = `bold ${fs}px "SourceHanSansSC"`;
      ctx.textAlign = o.align || 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = o.stroke === undefined ? Math.max(2, Math.round(4 * S)) : o.stroke;
      ctx.strokeStyle = o.strokeColor || '#000000';
      if (o.shadow !== false) {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = Math.max(2, Math.round(7 * S));
        ctx.shadowOffsetY = 1;
      }
      if (typeof ctx.strokeText === 'function') ctx.strokeText(text, cx, cy);
      ctx.fillStyle = o.fill || '#ffffff';
      if (typeof ctx.fillText === 'function') ctx.fillText(text, cx, cy);
      ctx.restore();
    };

    const _features = ConfigLoader.getSafe('game')?.features || {};
    const navCount = _features.shop !== false ? 5 : 4;
    // 底栏几何与 Game._handleLobbyNavClick 共用 Layout.lobbyNavMetrics（430 基准 × k）
    const m = lobbyNavMetrics(w, h, navCount);
    const navGap = m.gap, btnW = m.btnW, btnH = m.btnH;
    const navY = m.y, navStartX = m.startX;
    // 顺序与 Game._handleLobbyNavClick 完全一致：商店/招募/大厅/布阵/科技
    const navLabels = ['商店', '招募', '大厅', '布阵', '科技'];
    const navArt = ['icons/nav_shop', 'icons/nav_gacha', 'icons/nav_lobby',
      'icons/nav_deploy', 'icons/nav_tech'];
    // 路线 A：底栏底板与分隔线来自主界面共享组件 C/NavBar 的 Ardot spec。
    // 按钮图标/文字/选中态仍由下方代码绘制，保留运行时选中态、角标与按压反馈；
    // spec 缺失时完整回退到下方硬编码绘制。
    const usedChrome = ArdotSpecRenderer.enabled
      && ArdotSpecRenderer.renderChrome(this, 'bottomNav', gameState,
        (n) => n.name === 'bg:nav' || n.name.startsWith('div:'));
    if (!usedChrome) {
      art('ui/lobby_nav_bg', 0, m.bgTop, w, h - m.bgTop, 0.92);
      // 2026-12-09 按钮之间的间隙中间补分隔线（原图 6×171 设计像素，1206 基准）
      // 条数 = navCount-1，随商店开关自适应；画在按钮之前作为底图层，不侵入选中态底图
      const divW = px(6);
      const divH = px(171);
      const divY = navY + btnH / 2 - divH / 2; // 垂直居中于按钮区
      for (let i = 0; i < navCount - 1; i++) {
        const gapCx = navStartX + i * (btnW + navGap) + btnW + navGap / 2;
        art('ui/lobby_nav_divider', gapCx - divW / 2, divY, divW, divH, 1);
      }
    }
    for (let i = 0; i < navCount; i++) {
      const x = navStartX + i * (btnW + navGap);
      const rect = { x, y: navY, w: btnW, h: btnH };
      this._drawPressed(rect, gameState.press, () => {
        const cx = x + btnW / 2;
        const selected = i === activeIndex;
        if (selected) {
          // 标注图 dk_xz：选中项铺蓝色斜纹底图（原图 333×316，按按钮宽拉伸填满底栏）
          const selH = Math.round(80 * k);
          art('ui/lobby_nav_selected', x - btnW * 0.15, h - selH, btnW * 1.3, selH, 1);
        }
        // 选中态 _xz 不单独注册：沿用常态图标放大绘制（设计稿 210×210，常态 132×132）
        const iconS = selected ? Math.min(px(210), Math.round(btnW * 1))
          : Math.round(btnW * 0.8);
        const iconY = selected ? navY - px(18) : navY + Math.round(2 * k);
        art(navArt[i], cx - iconS / 2, iconY, iconS, iconS, 1);
        // 标注图底栏文字：字色 ffffff / 描边 000000 / 描边 4 / 投影 7 / 字号 48
        outlineText(navLabels[i], cx, navY + btnH - px(8), 48,
          { scale: S, fill: '#ffffff', stroke: Math.max(2, px(4)), strokeColor: '#000000',
            shadowBlur: Math.max(2, px(7)) });
        // 角标样式/位置/适配全部对齐 Ardot C/NavBar_Btn 的 tag:bg / tag:num。
        // 设计值集中在 NAV_BADGE_ARDOT_SPEC（Ardot 1290 设计像素），按 px()/designS 换算，
        // 不随 badgeCount 位数改变几何；显隐与数字仍由 gameState.lobbyBadges 运行时决定。
        const badgeKey = navLabels[i] === '布阵' ? 'deploy'
          : navLabels[i] === '科技' ? 'tech' : null;
        const badgeCount = badgeKey ? (gameState.lobbyBadges?.[badgeKey] || 0) : 0;
        if (badgeCount > 0) {
          const badge = NAV_BADGE_ARDOT_SPEC;
          const badgeW = Math.max(1, px(badge.width));
          const badgeH = Math.max(1, px(badge.height));
          const bx = x + btnW - px(badge.anchorFromRight);
          const by = navY + px(badge.anchorFromTop);
          this._roundRectPath(bx - badgeW / 2, by - badgeH / 2, badgeW, badgeH,
            Math.min(badgeW, badgeH) / 2);
          ctx.fillStyle = badge.color;
          ctx.fill();
          ctx.fillStyle = badge.fontColor;
          ctx.font = `bold ${Math.max(7, px(badge.fontPx))}px "${badge.fontFamily}"`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeCount >= 100 ? badge.maxLabel : String(badgeCount), bx, by + 0.5);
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
    // 2026-12-08：页签回到内容区底部（常驻底栏上方），与排行榜同类底部布局
    const tabY = navTabY(h);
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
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
    // 节点网格从内容顶 88 起（页签在底部，不占顶部空间）
    const nodesStartY = TECH_NODES_Y - (gameState.metaScrollY || 0);

    // 裁剪：节点从内容顶 88 开始，底部停在分页按钮上方
    this._beginScrollClip(ctx, w, h, SUBPAGE_CONTENT_TOP, navTabClipBottom(h));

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
      ctx.font = 'bold 12px "SourceHanSansSC"';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(node.name, x + pad, y + pad);

      // 描述
      ctx.fillStyle = !hasPrereq ? NIGHT.hint : NIGHT.body;
      ctx.font = '9px "SourceHanSansSC"';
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
      ctx.font = '9px "SourceHanSansSC"';
      ctx.textAlign = 'left';
      ctx.fillText('Lv.' + level + '/' + node.maxLevel, x + pad, y + pad + 46);

      // 消耗：星尘前缀改用正式资源图标（与顶部资源栏同源），图片未就绪时回退 ✦ 文本
      if (!isMax && hasPrereq) {
        const costStr = String(nextCost);
        ctx.font = '9px "SourceHanSansSC"';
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
        ctx.font = '8px "SourceHanSansSC"';
        ctx.textAlign = 'right';
        ctx.fillText('需' + (prereqNode?.name || '?') + node.prerequisite.level + '级', x + nodeW - pad, y + pad + 46);
      } else {
        ctx.fillStyle = ON_DARK.green;
        ctx.font = 'bold 9px "SourceHanSansSC"';
        ctx.textAlign = 'right';
        ctx.fillText('MAX', x + nodeW - pad, y + pad + 46);
      }

      // 可升级标记
      if (hasPrereq && !isMax && canAfford) {
        ctx.fillStyle = ON_DARK.green;
        ctx.font = 'bold 10px "SourceHanSansSC"';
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
        ctx.font = 'bold 14px "SourceHanSansSC"';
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
      ctx.font = 'bold 27px "SourceHanSansSC"';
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
    // 2026-12-08：页签回到内容区底部（常驻底栏上方），列表顶回到内容顶 88。
    const tabY = navTabY(screenHeight);
    const avail = screenWidth - SIDE * 2;
    const tabW = Math.max(38, Math.floor((avail - (n - 1) * tabGap) / n));

    const cardX = SIDE;
    const itemW = avail;
    const itemH = 70;
    const gap = 8;
    const listStartY = SUBPAGE_CONTENT_TOP; // 88，页签在底部不占顶部空间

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
    return Math.max(0, contentBottom - navTabClipBottom(screenHeight));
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(items[i].categoryName, x + L.tabW / 2, L.tabY + L.tabH / 2);
    }

    // 商品列表
    const cat = items[gameState.shopTab];
    if (!cat) return;
    const { cardX, itemW, itemH, gap, btnW, btnH } = L;
    const startY = RenderSystem.shopItemTop(0, gameState.metaScrollY || 0, L);

    // 裁剪：商品列表在资源栏下方开始、底部停在分页按钮上方
    this._beginScrollClip(ctx, w, h, SUBPAGE_CONTENT_TOP, navTabClipBottom(h));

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
        ctx.font = 'bold 13px "SourceHanSansSC"';
        ctx.fillText(item.name, cardX + 8, iy + 8);

        // 单次奖励（贴图 + 数字；贴图未就绪时回落 ◆✧✦券）
        this._drawCurrencyRun(Object.entries(item.reward || {}), cardX + 8, iy + 28, {
          fontSize: 12, color: item.exhausted ? NIGHT.hint : UI_THEME.gold,
          prefix: '每次 ',
        });

        // 可领次数 + 领取规则
        ctx.fillStyle = item.exhausted ? NIGHT.hint : NIGHT.body;
        ctx.font = '10px "SourceHanSansSC"';
        const ruleText = item.exhausted
          ? '今日已领完，明日再来'
          : (item.needAd ? '观看广告后领取' : '首次直接领取，无需广告');
        ctx.fillText(`还可领 ${item.dailyRemaining} 次 · ${ruleText}`, cardX + 8, iy + 48);

        // 右上：已领 / 上限
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '10px "SourceHanSansSC"';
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
          ctx.font = 'bold 11px "SourceHanSansSC"';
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
      ctx.font = 'bold 13px "SourceHanSansSC"';
      ctx.fillText(item.name, cardX + 8, iy + 8);

      // 描述
      if (item.desc) {
        ctx.fillStyle = NIGHT.hint;
        ctx.font = '10px "SourceHanSansSC"';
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
        ctx.font = '10px "SourceHanSansSC"';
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
        ctx.font = 'bold 11px "SourceHanSansSC"';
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
        ctx.font = 'bold 13px "SourceHanSansSC"';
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
          ctx.font = 'bold 12px "SourceHanSansSC"';
          ctx.fillText(row.t, cardX + 36, ry);
          ctx.fillStyle = NIGHT.hint;
          ctx.font = '10px "SourceHanSansSC"';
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
  /**
   * Ardot 弹窗母版统一布局（C_ModalSynergyDetail / C_ModalBuildingDetail 共用 1088×1659）。
   * 2026-12-28 修正：此前误用 overlay 实例裁剪框（990×1622 / 1020×1410）当面板尺寸，
   * 导致母版被非等比压缩（宽高比 0.610 / 0.722 vs 母版 0.656）。
   * 以母版 1088×1659 为准：430×932 基准下 362.67×553，左右各留 33.67；
   * offsetY 为相对垂直居中的下移量（料 = 实际位置 − 居中位置，逻辑px）。
   */
  static _modalMasterLayout(screenWidth, screenHeight, offsetY) {
    const baseW = 1088 / 3;
    const baseH = 1659 / 3;
    const scale = Math.min(1, (screenWidth - 20) / baseW, (screenHeight - 24) / baseH);
    const panelW = baseW * scale;
    const panelH = baseH * scale;
    const panelX = (screenWidth - panelW) / 2;
    let panelY = (screenHeight - panelH) / 2 + offsetY * scale;
    panelY = Math.max(4, Math.min(panelY, screenHeight - panelH - 4));
    return { panelW, panelH, panelX, panelY, scale };
  }

  static buildingDetailPanelLayout(screenWidth, screenHeight) {
    // Ardot 24:4 panel:buildingDetail：母版 1088×1659 原点 @(101,645)/1290 → 基准 y=215
    const L = RenderSystem._modalMasterLayout(screenWidth, screenHeight, 25.5);
    const s = L.panelW / 1088; // 母版设计px → 逻辑px
    const close = { x: L.panelX + 943 * s, y: L.panelY + 20 * s, w: 128 * s, h: 132 * s };
    // 升级按钮 Ardot 92:640 @(272,1432,544,167)
    const btnX = L.panelX + 272 * s;
    const btnY = L.panelY + 1432 * s;
    const btnW = 544 * s;
    const btnH = 167 * s;
    return { ...L, panelW: L.panelW, panelH: L.panelH, panelX: L.panelX, panelY: L.panelY,
      btnW, btnH, btnX, btnY, close };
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
   * 2026-12-22 对齐 Ardot：已拥有 = 升级(左, 92:394 灰底) + 上阵(右, 92:389 绿底)；
   * 未拥有 = NotOwned 按钮组 121:572 单个「前往获取」@母版(315,1702.5,458,122)。
   */
  static unitDetailActionLayout(screenWidth, screenHeight) {
    const { panelW, panelX, panelY, panelH } = RenderSystem.unitDetailPanelLayout(screenWidth, screenHeight);
    const btnH = 38;
    const btnY = panelY + panelH - 50;
    const btnGap = 10;
    const btnW = (panelW - 40 - btnGap) / 2;
    const leftBtnX = panelX + 20;
    return {
      btnH: btnH, btnY: btnY,
      upgrade: { x: leftBtnX, y: btnY, w: btnW, h: btnH, r: 10 },
      deploy: { x: leftBtnX + btnW + btnGap, y: btnY, w: btnW, h: btnH, r: 10 },
      // NotOwned「前往获取」按母版比例映射到逻辑面板（非整行）
      goto: {
        x: panelX + 315 * panelW / 1088,
        y: panelY + 1702.5 * panelH / 1907,
        w: 458 * panelW / 1088,
        h: 122 * panelH / 1907,
        r: 10,
      },
    };
  }

  /**
   * 替换目标窗口布局（2026-12-11，渲染与 Game._handleReplacePickerTap 共用单一真相源）
   * 从兵种详情「上阵」进入，列出 6 个上阵槽位供玩家点选替换。
   * @returns {{panelW,panelH,panelX,panelY,close,gridY,cellW,cellH,cellGap,cells:Array<{x,y,w,h,slot}>}}
   */
  static replacePickerLayout(screenWidth, screenHeight) {
    // 2026-12-22 Ardot 同步：设计基准 430×932 下替换窗口 1080×1362 设计px
    //   → 逻辑 360×454，中心 (215, 466)，较居中偏下 6 逻辑。
    //   卡片网格由 2列×3行（横条）改为 Ardot 的 3列×2行（竖卡）。
    //   布局全部按母版 C_ModalReplacePicker 1088×1420 的真实比例换算：
    //     2026-12-29 对齐 C_ReplaceCard 更新：卡 x=102/410/718 宽268、y=341/782 高398
    //     → 左右边距102、列间距40、行间距43、卡片顶 y=341。
    const scale = Math.min(screenWidth / 430, screenHeight / 932);
    const panelW = Math.min(screenWidth - 24, 360);
    const designH = 1362 / 3; // 454 逻辑
    const panelH = Math.min(screenHeight - 40, designH * scale);
    const panelX = (screenWidth - panelW) / 2;
    const panelY = (screenHeight - panelH) / 2 + 6 * scale;
    const sx = panelW / 1088;   // 母版宽 → 逻辑面板宽
    const sy = panelH / 1420;   // 母版高 → 逻辑面板高
    const pad = 102 * sx;
    const cellW = 268 * sx;
    const cellH = 398 * sy;
    const cellGapX = 40 * sx;
    const cellGapY = 43 * sy;
    const headerH = 341 * sy;   // 卡片顶边相对面板顶（副标题区）
    const gridY = panelY + headerH;
    const close = { x: panelX + 943 * sx, y: panelY + 25 * sy, w: 128 * sx, h: 96 * sy };
    const cells = [];
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      cells.push({
        slot: i,
        x: panelX + pad + col * (cellW + cellGapX),
        y: gridY + row * (cellH + cellGapY),
        w: cellW,
        h: cellH,
      });
    }
    return { panelW, panelH, panelX, panelY, close, gridY, cellW, cellH,
      cellGap: cellGapX, cellGapX, cellGapY, pad, sx, sy, cells };
  }

  /**
   * 羁绊详情面板布局（渲染与点击统一使用，防止命中区与绘制偏移）
   */
  static synergyDetailPanelLayout(screenWidth, screenHeight) {
    // Ardot 24:3 panel:synergyDetail：母版 1088×1659 原点 @(101,618)/1290 → 基准 y=206
    const L = RenderSystem._modalMasterLayout(screenWidth, screenHeight, 16.5);
    const s = L.panelW / 1088;
    // 关闭按钮 Ardot 67:36 btn_guanbi @(943,27,128,132)
    const close = { x: L.panelX + 943 * s, y: L.panelY + 27 * s, w: 128 * s, h: 132 * s };
    return { panelW: L.panelW, panelH: L.panelH, panelX: L.panelX, panelY: L.panelY, close };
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
    ctx.font = '12px "SourceHanSansSC"';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    // 用 top 基线让 12px 描述从卡片上沿 +9 开始（原 +6 太贴边），均匀留白约 9px
    this._fitText(String(item.desc || ''), x + 8, y + 9, itemW - 84, 12, 'left', 'top');

    // 进度：与描述底（约 y+21）间隔约 9px
    ctx.fillStyle = NIGHT.body;
    ctx.font = '10px "SourceHanSansSC"';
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('领取', x + itemW - 40, y + 25);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    } else if (item.claimed) {
      ctx.fillStyle = NIGHT.hint;
      ctx.font = 'bold 11px "SourceHanSansSC"';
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
      ctx.font = 'bold 14px "SourceHanSansSC"';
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
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
    ctx.font = 'bold 10px "SourceHanSansSC"';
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
      ctx.font = 'bold 10px "SourceHanSansSC"';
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
    ctx.font = '10px "SourceHanSansSC"';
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
      ctx.font = 'bold 11px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(boards[i].label, x + tabW / 2, tabY + tabH / 2);
    }

    // 榜单数据
    const data = gameState.leaderboardData;
    if (!data || data.entries.length === 0) {
      ctx.fillStyle = ON_DARK.hint;
      ctx.font = '13px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.fillText('暂无数据', w / 2, h / 2);
      return;
    }

    const metric = data.board.metric;
    const unit = data.board.unit;
    // 2026-11-21：原 100 使首行卡片顶(90)被页签底(102)压住；改为页签底+12 gutter 的行中心
    const listStartY = LEADERBOARD_LIST_Y;
    const rowH = LEADERBOARD_ROW_H;

    ctx.font = '12px "SourceHanSansSC"';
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
        ctx.font = 'bold 9px "SourceHanSansSC"';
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
        ctx.font = 'bold 12px "SourceHanSansSC"';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${i + 1}`, 28, y);
      }
      // 名字
      ctx.fillStyle = e.isPlayer ? UI_THEME.gold : NIGHT.title;
      ctx.font = e.isPlayer ? 'bold 12px "SourceHanSansSC"' : '12px "SourceHanSansSC"';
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
      ctx.font = 'bold 12px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`你的排名: 第${data.playerRank}名`, tipX + tipW / 2, tipY + 17);
      ctx.textBaseline = 'alphabetic';
    }

    // 底部说明：移到分页按钮上方（列表末行与页签之间的空隙），避免与下移后的排名胶囊争用底行
    ctx.fillStyle = ON_DARK.hint;
    ctx.font = '10px "SourceHanSansSC"';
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
      ctx.font = '13px "SourceHanSansSC"';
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
    ctx.fillText('图鉴收集', 24, L.ownedY + 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#A855F7';
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
    ctx.font = '10px "SourceHanSansSC"';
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
    ctx.font = 'bold 11px "SourceHanSansSC"';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('概率一览', 24, L.rateTitleY);

    for (let i = 0; i < info.rates.length; i++) {
      const r = info.rates[i];
      const ry = L.rateStartY + i * L.rateStep;
      ctx.fillStyle = qualityColors[r.quality];
      ctx.font = 'bold 11px "SourceHanSansSC"';
      ctx.textAlign = 'right';
      ctx.fillText(qualityNames[r.quality], L.rateLabelRightX, ry);
      // 概率条
      ctx.fillStyle = 'rgba(90,130,175,0.30)';
      ctx.fillRect(L.rateBarX, ry - 4, L.rateBarW, 8);
      ctx.fillStyle = qualityColors[r.quality];
      ctx.fillRect(L.rateBarX, ry - 4, L.rateBarW * r.rate, 8);
      ctx.fillStyle = NIGHT.body;
      ctx.font = '10px "SourceHanSansSC"';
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
    ctx.font = '10px "SourceHanSansSC"';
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
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
    ctx.font = 'bold 10px "SourceHanSansSC"';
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
    ctx.font = 'bold 13px "SourceHanSansSC"';
    const adLabel = adCan ? '看广告免费抽 ×1' : `今日已用完 (${adWatched}/${adLimit})`;
    const adCy = L.adBtnY + L.adBtnH / 2 - 6;
    if (!this._artIcon(ART_PREFIXES.state, 'ad', L.adBtnX + 30, adCy, 16, adCan ? 1 : 0.5)) {
      ctx.fillText('▶', L.adBtnX + 30, adCy + 1);
    }
    ctx.fillText(adLabel, L.adBtnX + L.adBtnW / 2 + 12, adCy);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '9px "SourceHanSansSC"';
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
    ctx.font = 'bold 26px "SourceHanSansSC"';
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

    // 全屏遮罩：海军蓝半透明，比纯黑更贴晴空乐园的冷色调；铺满物理全屏不留安全区空白
    this._drawModalScrim('rgba(6,14,28,0.72)');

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
    // 光晕同样铺满物理全屏，避免刘海区出现无光晕断层
    const gachaFull = this._bgFullRect();
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, gachaFull.y, w, gachaFull.h);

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
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
      ctx.font = 'bold 64px "SourceHanSansSC"';
      ctx.fillText(current.icon || '?', w / 2, cardY + 80);
    }

    // 兵种名称
    ctx.fillStyle = current.isNew ? NIGHT.title : NIGHT.hint;
    ctx.font = 'bold 18px "SourceHanSansSC"';
    ctx.fillText(current.name, w / 2, cardY + 140);

    // 新获得 / 重复（emoji 换正式状态图标，无贴图时退化为纯符号）
    if (current.isNew) {
      const badgeX = w / 2 - 46;
      ctx.fillStyle = ON_DARK.green;
      ctx.font = 'bold 14px "SourceHanSansSC"';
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
        ctx.font = '12px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!this._artIcon(ART_PREFIXES.state, 'stardust', badgeX, cardY + 160, 13, 1)) {
          ctx.fillText('↻', badgeX, cardY + 160);
        }
        ctx.fillText('重复转化', w / 2 + 8, cardY + 160);
        ctx.fillStyle = NIGHT.body;
        ctx.font = '11px "SourceHanSansSC"';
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
    ctx.font = '13px "SourceHanSansSC"';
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
    this._drawModalScrim('rgba(6,14,28,0.62)');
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
      ctx.font = 'bold 20px "SourceHanSansSC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚔', cx, cy + 1);
    }

    // 检索状态（不显示倒计时/等待秒数/超时信息；超时降级由 Game._fallbackToAI 自动处理）
    const dots = '.'.repeat(1 + Math.floor((Date.now() / 400) % 3));
    ctx.fillStyle = NIGHT.title;
    ctx.font = 'bold 15px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`正在检索实力相近的对手${dots}`, cx, panel.y + 121);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '12px "SourceHanSansSC"';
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
      ctx.font = 'bold 17px "SourceHanSansSC"';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, panel.x + 46, titleY);
    } else {
      ctx.fillStyle = NIGHT.title;
      ctx.font = 'bold 17px "SourceHanSansSC"';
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
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
      ctx.font = 'bold 12px "SourceHanSansSC"';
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
    ctx.font = '12px "SourceHanSansSC"';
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
      ctx.font = 'bold 15px "SourceHanSansSC"';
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
   * 绘制设置窗口 / 公告子窗口（覆盖层，点击由 Game._handleSettingsTap 处理）
   * 布局常量与 Game.SETTINGS_LAYOUT 同源（RenderSystem 不导入 Game，避免循环依赖）
   */
  _drawSettingsOverlay(gameState) {
    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    // = Game.SETTINGS_LAYOUT（5 行：音效/音乐/震动/(公告|邮箱并排)/青少年模式）
    const L = { panelW: 290, panelH: 374, rowW: 232, rowH: 44, rowGap: 14, rowStartOffset: 64, closeSize: 30, splitGap: 10 };

    // 半透明遮罩（顶栏由 renderScreen 在遮罩后原样重绘，不再画半透明假图标）
    this._modalDimActive = true;
    this._drawModalScrim('rgba(0,0,0,0.6)');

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

    // 行按钮：0=音效 1=音乐 2=震动 3=公告|邮箱并排 4=青少年模式
    const st = gameState.compliance || {};
    const rows = [
      { label: '音效', on: gameState.audioSfxEnabled !== false, icon: 'music' },
      { label: '背景音乐', on: gameState.audioBgmEnabled !== false, icon: 'notify' },
      { label: '震动', on: gameState.audioHapticEnabled !== false, icon: 'vibrate' },
    ];
    const plainRows = {
      4: st.minorMode ? '青少年模式 · 已开启' : '青少年模式 · 已关闭',
    };
    for (let i = 0; i < 5; i++) {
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
          ctx.font = 'bold 14px "SourceHanSansSC"';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(half.label, hr.x + hr.w / 2 + 8, hr.y + hr.h / 2);
          ctx.textBaseline = 'alphabetic';
        }
      } else {
        // 次按钮：青少年模式（夜色卡）
        this._cardBg(r, { r: 12, tintGradient: NIGHT.cardSoft, tint: NIGHT.solid, border: NIGHT.border });
        ctx.fillStyle = NIGHT.body;
        ctx.font = 'bold 15px "SourceHanSansSC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(plainRows[i], r.x + r.w / 2, r.y + r.h / 2);
        ctx.textBaseline = 'alphabetic';
      }
    }

    // 底部版本信息（弱提示色）
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '10px "SourceHanSansSC"';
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
    this._drawModalScrim('rgba(0,0,0,0.6)');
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
      ctx.font = '11px "SourceHanSansSC"';
      ctx.fillText(this._clipTextByWidth(item.date || '', contentW), contentX, iy + L.dateH / 2);

      // 标题：14px 亮色粗体，与日期形成两级视觉层级；超宽折行而非字符数截断
      ctx.fillStyle = NIGHT.title;
      ctx.font = `bold ${L.titleFontPx}px "SourceHanSansSC"`;
      for (let ti = 0; ti < titleLines.length; ti++) {
        ctx.fillText(this._clipTextByWidth(titleLines[ti], contentW),
          contentX, iy + L.dateH + ti * L.titleH + L.titleH / 2);
      }

      // 正文：12px body 色（对比度 ≥ 4.5:1），行距 18（8px 基线），按宽度折行完整展示
      ctx.fillStyle = NIGHT.body;
      ctx.font = `${L.bodyFontPx}px "SourceHanSansSC"`;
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
      ctx.font = '11px "SourceHanSansSC"';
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
    this._drawModalScrim('rgba(0,0,0,0.6)');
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
      ctx.font = 'bold 14px "SourceHanSansSC"';
      ctx.fillText('暂无邮件', w / 2, p.y + p.h / 2 + 12);
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px "SourceHanSansSC"';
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
      ctx.font = 'bold 13px "SourceHanSansSC"';
      const titleText = `${unread ? '● ' : ''}${mail.title || '邮件'}`;
      ctx.fillText(this._clipTextByWidth(titleText, textRight - (r.x + 12)), r.x + 12, r.y + 19);
      ctx.textAlign = 'right';
      ctx.fillStyle = NIGHT.hint;
      ctx.font = '11px "SourceHanSansSC"';
      // 日期只保留 MM-DD，避免与标题挤压导致末位被裁（原 2026-12-2 截断）
      const rawDate = String(mail.date || '');
      const shortDate = rawDate.length >= 10 ? rawDate.slice(5) : rawDate;
      ctx.fillText(shortDate, r.x + r.w - 10, r.y + 18);

      // 正文首行摘要：12px body 色，右边界避开领取按钮
      ctx.textAlign = 'left';
      ctx.fillStyle = NIGHT.body;
      ctx.font = '12px "SourceHanSansSC"';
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
        ctx.font = 'bold 11px "SourceHanSansSC"';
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
    ctx.font = 'bold 12px "SourceHanSansSC"';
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
    // = Game.ACCOUNT_LAYOUT（与 Game.js 同源约定；2026-12-10 增设设置入口）
    const L = { panelW: 300, panelH: 306, rowH: 70, rowStartOffset: 58, btnH: 46, settingsBtnH: 42, closeSize: 30 };

    // 半透明遮罩（顶栏由 renderScreen 在遮罩后原样重绘）
    this._modalDimActive = true;
    this._drawModalScrim('rgba(0,0,0,0.6)');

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
    ctx.font = 'bold 16px "SourceHanSansSC"';
    ctx.fillText(displayName, r.x + 16, r.y + 24);
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '11px "SourceHanSansSC"';
    ctx.fillText(`微信账号 · ${info.wxAuthorized ? '已授权微信资料' : '未授权微信资料（可正常游玩）'} · ID ${tail}`, r.x + 16, r.y + 48);

    ctx.textAlign = 'center';
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '11px "SourceHanSansSC"';
    ctx.fillText('玩家身份直接绑定微信账号，进度自动云端保存', w / 2, p.y + L.rowStartOffset + L.rowH + 18);
    ctx.fillText('无需也不能在本游戏内注销或切换账号', w / 2, p.y + L.rowStartOffset + L.rowH + 36);

    // 「授权/更新微信资料」按钮：微信真机上会被同几何的原生 UserInfoButton 覆盖
    const profileRect = { x: p.x + 16, y: p.y + L.panelH - L.btnH - 72, w: p.w - 32, h: L.btnH };
    this._cardBg(profileRect, {
      r: 12,
      tintGradient: ['rgba(78,66,36,0.96)', 'rgba(42,36,22,0.98)'],
      tint: 'rgba(42,36,22,0.98)',
      border: UI_THEME.gold,
      flat: true,
    });
    ctx.fillStyle = UI_THEME.gold;
    ctx.font = 'bold 15px "SourceHanSansSC"';
    ctx.fillText('授权/更新微信资料', w / 2, profileRect.y + profileRect.h / 2);

    // 设置入口（2026-12-10 从大厅迁入）：点击由 Game._handleAccountTap 接管，
    // 关闭账号窗口后打开设置面板；几何与 Game.accountSettingsRect 同源。
    const setRect = { x: p.x + 16, y: p.y + L.panelH - L.settingsBtnH - 20, w: p.w - 32, h: L.settingsBtnH };
    this._cardBg(setRect, {
      r: 12,
      tintGradient: NIGHT.cardSoft,
      tint: NIGHT.solid,
      border: NIGHT.border,
      flat: true,
    });
    this._artIcon(ART_PREFIXES.hud, 'setting', setRect.x + 26, setRect.y + setRect.h / 2, 18, 0.95);
    ctx.fillStyle = NIGHT.body;
    ctx.font = 'bold 14px "SourceHanSansSC"';
    ctx.fillText('设置', w / 2 + 8, setRect.y + setRect.h / 2);
  }

  /**
   * 绘制屏幕浮动 Toast 提示（所有屏幕状态通用，最上层）
   */
  /**
   * 未成年人拦截层（最顶层，处于安全区包裹内）：
   *  - 仅 blocked：未成年人时段/时长超限时的强制拦截卡
   * 适龄提示确认弹窗已于 2026-12-10 完全移除（适龄信息只在 Loading 页展示），
   * 本函数不再绘制 8+ 标识与「已知悉」按钮，也不再引用 AGE_RATING_ART_KEY。
   * 只画提示，不改玩法、不改底层命中；按钮几何由 complianceButtonLayout 提供。
   */
  _drawComplianceOverlay(gameState) {
    const c = gameState && gameState.compliance;
    if (!c || !c.blocked) return;

    const { ctx } = this;
    const w = this.screenWidth;
    const h = this.screenHeight;
    const p = complianceCardLayout(w, h);

    // 遮罩（顶栏随后由 renderScreen 原样重绘，不被压暗）
    this._modalDimActive = true;
    ctx.save();
    this._drawModalScrim('rgba(8,15,30,0.78)');

    this._modalShell(p, null, '未成年人保护', { showClose: false });

    // 徽章：未成年人拦截不是适龄标识，用红色感叹号，避免与 Loading 页 8+ 标识语义混淆。
    const badgeX = w / 2;
    const badgeY = p.y + 74;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 25, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', badgeX, badgeY + 1);

    const lines = c.blockReason === 'limit'
      ? ['今日游戏时长已达上限，请明天再来。', '未成年人每日游戏时间不超过 1 小时。']
      : ['当前时段不在未成年人可玩时间内。', '仅周五、周六、周日 20:00–21:00 可游玩。'];

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '13px "SourceHanSansSC"';
    ctx.fillStyle = NIGHT.body;
    let ty = p.y + 122;
    for (const line of lines) {
      ctx.fillText(line, w / 2, ty);
      ty += 24;
    }

    const remain = Math.max(0, Math.ceil((c.remainingSeconds || 0) / 60));
    ctx.fillStyle = NIGHT.hint;
    ctx.font = '11px "SourceHanSansSC"';
    ctx.fillText(`今日剩余可玩时长 ${remain} 分钟`, w / 2, ty + 2);

    // 唯一主按钮：我知道了（明黄 CTA）
    const main = complianceButtonLayout(w, h);
    this._cardBg(main, { r: 12, tint: '#FFD23F', border: 'rgba(43,74,111,0.35)' });
    ctx.fillStyle = '#2B4A6F';
    ctx.font = 'bold 15px "SourceHanSansSC"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('我知道了', w / 2, main.y + main.h / 2);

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
    ctx.font = 'bold 14px "SourceHanSansSC"';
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
