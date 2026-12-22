// src/system/Layout.js —— 横排元素自适应宽度工具
// 设计原则：
//   1. 元素总宽 + 总 gap ≤ screenWidth - 2*padX（不溢出）
//   2. 单元素宽 ≥ minW（保证文字可读、icon 不被裁）
//   3. 屏宽够大时不缩放：单元素宽上限 = 设计稿原值（DESIGN_MAX），防止拉伸变形

/**
 * 计算横排元素单元素自适应宽度
 * @param {number} count  元素数量
 * @param {number} gap    元素之间间隔（px）
 * @param {number} screenW 屏宽（逻辑像素）
 * @param {number} padX   左右内边距之和的一半（默认 8，即左右各 8）
 * @param {number} minW   单元素最小宽度（保证文字可读）
 * @param {number} [maxW] 单元素最大宽度（屏宽够大时不拉伸）
 * @returns {number} 单元素宽
 *
 * 公式：availableW = screenW - 2*padX
 *      width = (availableW - (count-1)*gap) / count
 *      最终 = clamp(width, minW, maxW ?? Infinity)
 */
export function rowItemWidth(count, gap, screenW, padX = 8, minW = 40, maxW) {
  if (count <= 0) return 0;
  const availableW = screenW - 2 * padX;
  const ideal = (availableW - (count - 1) * gap) / count;
  let w = Math.max(minW, ideal);
  if (maxW != null) w = Math.min(maxW, w);
  return w;
}

/**
 * 计算横排起始 X（水平居中）
 * @param {number} count  元素数量
 * @param {number} itemW  单元素宽
 * @param {number} gap    元素之间间隔
 * @param {number} screenW 屏宽
 * @returns {number} 起始 X
 */
export function rowStartX(count, itemW, gap, screenW) {
  if (count <= 0) return 0;
  return (screenW - (count * itemW + (count - 1) * gap)) / 2;
}

/**
 * 计算横排第 i 个元素的 X
 * @param {number} i
 * @param {number} count
 * @param {number} itemW
 * @param {number} gap
 * @param {number} screenW
 * @returns {number} 第 i 个元素 X
 */
export function rowItemX(i, count, itemW, gap, screenW) {
  return rowStartX(count, itemW, gap, screenW) + i * (itemW + gap);
}

/**
 * 设计稿原值参考（用于 maxW 钳制，避免宽屏上元素被拉伸变形）
 * 上阵槽位 52 / 兵种卡 58 / 羁绊槽 105 / 羁绊卡 75 / 功能按钮 88 / 底部 nav 68 / 开战按钮 220
 */
export const LAYOUT_DESIGN_MAX = {
  unitSlot: 52,    // 上阵槽位（设计稿原值，6×52+5×5=337 在 375+ 屏宽下刚好）
  synSlot: 105,
  unitCard: 58,
  synCard: 75,
  lobbySlot: 70,   // 大厅上阵预览卡
  lobbyRow: 88,    // 功能按钮行
  lobbyNav: 68,    // 底部 nav
  battle: 220,     // 开战按钮
  techNode: 150,   // 科技树节点（设计稿原值，2 列）
  techTab: 80,     // 科技树分支标签
  ladderBadgeR: 200, // 大厅段位城堡图标半径上限（图标边长=2R=2/3屏宽；受可用高度钳制）
};

/**
 * 最小宽度（下限，保护文字可读）
 */
export const LAYOUT_MIN = {
  unitSlot: 42,    // Lv.10 + ★★★+icon 最小可读
  synSlot: 80,     // "史诗 · 3级羁绊"
  unitCard: 46,    // icon 18 + Lv.1 18 刚好
  synCard: 60,     // "弓箭手"
  lobbySlot: 42,   // 大厅上阵预览卡最小宽（6 满编在 320 屏 6×46.5+25=304 不溢出）
  lobbyRow: 60,    // "🎖 通行证"
  lobbyNav: 50,    // "🏪 商店"
  battle: 180,
  techNode: 120,   // 描述文字可读下限
  techTab: 68,     // icon + 4 汉字
  ladderBadgeR: 20, // 大厅段位徽章最小半径（图标+段位名仍可读）
};

/**
 * 字号自适应（解决窄屏上"🎖 通行证"等文字溢出按钮的问题）
 *
 * 现象：iPhone 5 (320) 功能按钮 width=70px，但 12px 字号下 "🎖 通行证" 实际渲染 ~62px
 *   (emoji 18px + 空格 4px + 3 个汉字 14px×3=42px)，紧贴按钮边缘，"证"字出屏。
 *
 * 阶梯式降字号（保留整数像素对齐，避免模糊）：
 *   screenW ≥ 360 → baseSize（原字号）
 *   340 ≤ screenW < 360 → baseSize - 1
 *   screenW < 340 → baseSize - 2（最低 8px）
 *
 * @param {number} baseSize  屏宽 ≥360 时使用的字号
 * @param {number} screenW   当前屏宽
 * @param {number} [minSize] 字号下限，默认 8
 * @returns {number} 实际字号
 */
export function adaptiveFontSize(baseSize, screenW, minSize = 8) {
  if (screenW >= 360) return baseSize;
  const delta = screenW >= 340 ? 1 : 2;
  return Math.max(minSize, baseSize - delta);
}

/**
 * 科技树节点宽度（固定 2 列，居中布局）
 * @param {number} screenW
 * @returns {number}
 */
export function techNodeWidth(screenW) {
  return rowItemWidth(2, 10, screenW, 12, LAYOUT_MIN.techNode, LAYOUT_DESIGN_MAX.techNode);
}

/**
 * 科技树分支标签宽度（4 分支，居中布局）
 * @param {number} screenW
 * @returns {number}
 */
export function techTabWidth(screenW) {
  return rowItemWidth(4, 4, screenW, 8, LAYOUT_MIN.techTab, LAYOUT_DESIGN_MAX.techTab);
}

/**
 * 科技树节点高度（渲染与点击同源）。旧值 70 内容顶格，放大到 86 留足上下呼吸。
 */
export const TECH_NODE_H = 86;

/**
 * 科技节点内容内边距（旧值 5 太贴边，统一 10）。
 */
export const TECH_NODE_PAD = 10;

/**
 * 大厅段位进度条高度（城堡下方，居中表现）
 */
export const LADDER_BAR_H = 16;

/**
 * 大厅段位进度条最大宽度守护上限。
 * 实际宽度由 ladderCombo() 按奖杯/inset 派生（430 屏约 252），此值仅作测试断言的合理上界。
 */
export const LADDER_BAR_MAX_W = 260;

/**
 * 大厅段位进度条最小宽度（文字可读下限）
 */
export const LADDER_BAR_MIN_W = 150;

// 段位组合单元垂直间距（城堡 → 进度条 → 赛季文字）
// 2026-12-09：城堡不再在 [顶部功能列底, 上阵区顶] 内居中，改为底边中心锚定屏幕纵向一半；
//             原 LADDER_PAD_TOP / LADDER_PAD_BOTTOM 随旧定位逻辑一并移除。
const LADDER_GAP_CASTLE_BAR = 36;  // 城堡底 → 进度条顶（标注图：城堡主体下沿留出呼吸位，避免进度条压城堡）

/**
 * 奖杯 + 进度条整体组合（2026-12-09）：组合宽度 = 城堡边长左右各收 25px。
 * 奖杯正方形边长 30（逻辑像素）：效果图实测奖杯约 76 设计像素、进度条约 43 设计像素，
 *   按 430/1206 换算 ≈ 27 逻辑像素，取整 30；与进度条高 16 的比例≈1.9，贴合标注图。
 *   历史值 75 逻辑像素相当于设计稿 210px，约为标注图的 2.5 倍，故下调。
 */
export const LADDER_TROPHY_SIZE = 32;
export const LADDER_COMBO_INSET = 9;

/** 赛季剩余时间文字中心相对进度条底的偏移（拉开间距，避免文字贴条） */
export const LADDER_SEASON_TEXT_OFFSET = 16;

/**
 * 大厅 430×873 基准画布（873 = 430×932 的 15 Pro Max 内容区高度：932 − 安全区 top 59）。
 * 所有大厅元素先按基准坐标定义，再按 k 等比映射到任意机型：
 *   k      = min(w/430, hInner/873)   —— 取宽高较小者，保证永不溢出
 *   extra  = hInner − 873*k           —— 极端长屏的富余高度，只加到段位区与底部区的间距
 *   originX= (w − 430*k)/2            —— 平板横向留边，背景仍铺满物理屏
 * 430×932 时 k=1、extra=0、originX=0，与既有手调表现逐像素一致。
 */
export const LOBBY_BASE = Object.freeze({ w: 430, h: 873 });

/**
 * 大厅等比适配系数。仅传屏宽时按基准宽高比推导屏高（k=w/430），兼容旧调用。
 * @param {number} screenW
 * @param {number} [screenH] 内容区逻辑高（= 物理高 − safeArea.top）
 */
export function lobbyFit(screenW, screenH) {
  const w = screenW || LOBBY_BASE.w;
  const h = screenH || (w * LOBBY_BASE.h / LOBBY_BASE.w);
  const k = Math.max(0.1, Math.min(w / LOBBY_BASE.w, h / LOBBY_BASE.h));
  const extra = Math.max(0, h - LOBBY_BASE.h * k);
  const originX = (w - LOBBY_BASE.w * k) / 2;
  // 1206 设计稿像素 → 逻辑像素：430 屏保持原 430/1206 系数，其余屏乘 k
  const designS = k * LOBBY_BASE.w / 1206;
  return { k, extra, originX, designS };
}

const lb = (v, k) => Math.round(v * k);              // 基准逻辑像素
const dp = (v, k) => Math.round(v * k * LOBBY_BASE.w / 1206); // 1206 设计稿像素

/**
 * 大厅段位组合单元布局：大城堡图标 + 段位进度条 + 赛季剩余时间。
 * 基准值（430×873）：R=143 / badgeY=294 / bar=473~489 / season=505 / 贴图圆心=323。
 * 贴图圆心比命中圆心低 dp(80)=29px（素材留白，用户 2026-12-10 拍板保留视觉、命中去贴合），
 * 因此新增 artCy 字段，Game 命中与 RenderSystem 绘制共用。
 */
export function ladderCombo(screenW = 430, screenH = 873) {
  const { k, extra } = lobbyFit(screenW, screenH);
  const badgeR = Math.max(lb(20, k), Math.min(lb(143, k), lb(200, k)));
  // 顶部块基准 y=294；extra 的 35% 分配给段位区，其余留给面板区（间距只增不减）
  const badgeY = lb(873 / 2 - 143, k) + Math.round(extra * 0.35);
  const badgeImgSize = badgeR * 2;
  const comboW = badgeImgSize - 2 * lb(9, k);
  const comboLeft = (screenW - comboW) / 2;
  const trophySize = lb(32, k);
  const trophyCx = comboLeft + trophySize / 2;
  const barX = trophyCx;
  const barW = comboW - Math.round(trophySize / 2);
  const barY = badgeY + badgeR + lb(36, k);
  const barH = lb(16, k);
  const trophyCy = barY + barH / 2;
  const seasonY = barY + barH + lb(16, k);
  const artCy = badgeY + dp(80, k);
  return { badgeR, badgeY, badgeImgSize, comboW, comboLeft,
    barX, barW, barY, barH, trophySize, trophyCx, trophyCy, seasonY, artCy, k };
}

/** 段位进度条净宽（给命中 / 断言用） */
export function ladderBarWidth(screenW, screenH) {
  return ladderCombo(screenW, screenH).barW;
}

// ==================== 大厅布局（430×873 基准画布等比适配）====================
// 顶部资源栏由 _drawResourceBar 独立绘制；大厅设置按钮已于 2026-12-10 移除，入口迁入账号窗口。
export const LOBBY_TOP_Y_BASE = 54;
const FUNC_BTN_H_BASE = 48;
const FUNC_BTN_GAP_BASE = 6;
const PLAYER_CARD_H_BASE = 82;
/** 上阵兵种槽高（布阵页，非大厅卡） */
export const DEPLOY_UNIT_SLOT_H = 100;
export const LOBBY_PANEL_BAR_GAP_DESIGN = 125; // 已弃用：旧锚点参考
export const LOBBY_BATTLE_NAV_GAP_DESIGN = 38; // 设计稿参考（基准屏 14px）
export const LOBBY_BATTLE_BOTTOM = 185;        // 已弃用：430 屏旧参考
export const LOBBY_BATTLE_H = 63;              // 430 基准开战按钮高

/**
 * 顶部资源栏底边 Y（与 RenderSystem._drawResourceBar 同源：rbY=px(32)、rbH=px(68)，S=w/1206）。
 * 资源栏按屏宽 w/1206 绘制，不随 h / k 缩放，故此处直接用 w 计算。
 */
export function lobbyResourceBarBottom(screenW) {
  return Math.round(32 * screenW / 1206) + Math.round(68 * screenW / 1206);
}

/**
 * 大厅顶部内容起始 Y = 资源栏底边 + 固定 19px。
 * 固定间隔取自 430×932 表现（资源栏底 35、玩家卡顶 54 → 19），不随 k 缩放，
 * 避免玩家卡/功能列跟随 k 时与按 w/1206 绘制的资源栏之间间隔漂移。
 * 430 基准：lobbyResourceBarBottom(430)=35 + 19 = 54，与既有手调一致。
 */
export const LOBBY_CARD_RESOURCE_GAP = 19;
export function lobbyTopY(screenW, screenH) {
  return lobbyResourceBarBottom(screenW) + LOBBY_CARD_RESOURCE_GAP;
}

/** 开战按钮宽 / 高：430 基准 235×63 × k */
export function lobbyBattleBtnW(screenW, screenH) { return lb(235, lobbyFit(screenW, screenH).k); }
export function lobbyBattleBtnH(screenW, screenH) { return lb(63, lobbyFit(screenW, screenH).k); }

/** 底栏背景顶 Y（430 基准 screenH−76 × k），保持贴物理屏底 */
export function lobbyNavBgTop(screenH, screenW) {
  return Math.round(screenH - lb(76, lobbyFit(screenW, screenH).k));
}

/** 开战按钮底 → 底栏背景顶间距（基准 14 × k） */
export function lobbyBattleNavGap(screenW, screenH) { return lb(14, lobbyFit(screenW, screenH).k); }
/**
 * 上阵面板底 → 开战按钮顶间距：固定 12px（取自 430×932 表现），不随 k 缩放。
 * 用户 2026-12-10 口径：此间距为固定像素，与屏幕尺寸无关。
 */
export const LOBBY_PANEL_BATTLE_GAP = 12;
export function lobbyBattlePanelGap(screenW, screenH) { return LOBBY_PANEL_BATTLE_GAP; }

/** 右上角功能按钮边长（基准 48 × k），随按钮一并缩小，杜绝图标溢出文字 */
export function lobbyFuncBtnW(screenW, screenH) { return lb(FUNC_BTN_H_BASE, lobbyFit(screenW, screenH).k); }

/**
 * 右上角功能按钮第 i 个 rect：右缘贴物理屏右侧固定 8px（取自 430×932 表现），
 * 不随内容画布 originX 留白。按钮边长仍随 k 等比缩放。
 */
export const LOBBY_FUNC_RIGHT_MARGIN = 8;
export function lobbyFuncBtnRect(i, screenW, screenH, funcCount = 4) {
  const { k } = lobbyFit(screenW, screenH);
  const s = lb(FUNC_BTN_H_BASE, k);
  return {
    x: screenW - LOBBY_FUNC_RIGHT_MARGIN - s,
    y: lobbyTopY(screenW, screenH) + i * (s + lb(FUNC_BTN_GAP_BASE, k)),
    w: s, h: s,
  };
}

/** 右上角功能按钮纵列底部 Y */
export function lobbyFuncBottom(funcCount = 4, screenW = 430, screenH = 873) {
  const k = lobbyFit(screenW, screenH).k;
  const s = lb(FUNC_BTN_H_BASE, k);
  return lobbyTopY(screenW, screenH) + funcCount * s + (funcCount - 1) * lb(FUNC_BTN_GAP_BASE, k);
}

/**
 * 左上玩家信息卡命中矩形：覆盖名条 + 战力条贴图并集（430 基准 150×90，旧命中 137×82 漏掉底部/右侧）。
 * 左缘恒贴物理屏左边 x=0（不随平板 originX 留白）；宽高仍随 k 等比缩放。
 */
export function lobbyPlayerCardRect(screenW, screenH) {
  const { k } = lobbyFit(screenW, screenH);
  return { x: 0, y: lobbyTopY(screenW, screenH), w: dp(420, k), h: lb(90, k) };
}

/**
 * 大厅上阵卡牌资源规格（assets/ui/lobby_slot_*.png / lobby_text_*.png 原始像素）。
 * 2026-12-11 资源更新：卡框 157×242、底部文字底 136×40（旧 152~153×238 / 137×31）。
 * 显示尺寸仍按 430 基准 54×85 等比缩放：6 满编需容于 panel，不按资源像素直接铺屏。
 * 绘制比例（文字底宽高）统一读此常量，避免资源换图后比例失真。
 */
export const LOBBY_DEPLOY_CARD_ART = Object.freeze({ cardW: 157, cardH: 242, textW: 136, textH: 40 });

const DEPLOY_CARD_H_SMALL = 48; // 基准逻辑像素下限（旧 55 为 430 屏值）

/** 大厅上阵卡高（430 基准 85 × k；资源 157×242 等比约 0.648） */
export function lobbyDeployCardH(screenW, screenH) {
  const k = lobbyFit(screenW, screenH).k;
  return Math.max(lb(DEPLOY_CARD_H_SMALL, k), lb(85, k));
}
/** 大厅上阵卡宽（430 基准 54 × k） */
export function lobbyDeployCardW(screenW, screenH) {
  const k = lobbyFit(screenW, screenH).k;
  return Math.max(lb(LAYOUT_MIN.lobbySlot, k), lb(54, k));
}
/** 大厅上阵卡间隙（430 基准 7 × k） */
export function lobbyDeploySlotGap(screenW, screenH) {
  const k = lobbyFit(screenW, screenH).k;
  return Math.max(lb(2, k), lb(7, k));
}
/** 上阵面板宽（430 基准 397 × k），平板留边时限制在内容区内 */
export function lobbyDeployPanelW(screenW, screenH) {
  const { k } = lobbyFit(screenW, screenH);
  return Math.min(screenW - lb(16, k), lb(397, k));
}
/** 上阵面板高（430 基准 137 × k） */
export function lobbyDeployPanelH(screenW, screenH) { return lb(137, lobbyFit(screenW, screenH).k); }

/** 段位进度条底 Y */
export function lobbyLadderBarBottom(screenW, screenH) {
  const c = ladderCombo(screenW, screenH);
  return c.barY + c.barH;
}

/** 开战按钮顶 Y：底栏背景顶 − 14k − 63k = h − 153k */
export function lobbyBattleY(screenW, screenH) {
  return lobbyNavBgTop(screenH, screenW) - lobbyBattleNavGap(screenW, screenH) - lobbyBattleBtnH(screenW, screenH);
}

/** 面板底 Y = 按钮顶 − 12k */
export function lobbyDeployPanelBottom(screenW, screenH) {
  return lobbyBattleY(screenW, screenH) - lobbyBattlePanelGap(screenW, screenH);
}
/** 面板顶 Y = 面板底 − 137k */
export function lobbyDeployPanelTop(screenW, screenH) {
  return lobbyDeployPanelBottom(screenW, screenH) - lobbyDeployPanelH(screenW, screenH);
}
/** 卡片顶 Y = 面板顶 + 39k */
export function lobbyDeployCardY(screenW, screenH) {
  return lobbyDeployPanelTop(screenW, screenH) + lb(39, lobbyFit(screenW, screenH).k);
}
/** 标签中心 Y = 面板顶 + 7k */
export function lobbyDeployLabelY(screenW, screenH) {
  return lobbyDeployPanelTop(screenW, screenH) + lb(7, lobbyFit(screenW, screenH).k);
}

/** 赛季区顶部 Y（兼容旧调用） */
export function lobbySeasonTop(screenW, screenH = 873, funcCount = 4) {
  const card = lobbyPlayerCardRect(screenW, screenH);
  return Math.max(card.y + card.h, lobbyFuncBottom(funcCount, screenW, screenH)) + lb(8, lobbyFit(screenW, screenH).k);
}

/** 赛季区 combo（funcCount 保留兼容，不再参与定位） */
export function lobbySeasonCombo(screenW, screenH, funcCount = 4) { return ladderCombo(screenW, screenH); }

/** 城堡贴图命中圆：圆心对齐素材视觉中心（artCy），半径等于贴图半边长 */
export function lobbyCastleHit(screenW, screenH) {
  const c = ladderCombo(screenW, screenH);
  return { cx: screenW / 2, cy: c.artCy, r: Math.round(c.badgeR * 1.1) };
}

/**
 * 底栏几何（大厅与 4 个常驻子界面共用）：宽 68×高 56×offset 72 全部随 k 缩放，贴物理屏底。
 */
export function lobbyNavMetrics(screenW, screenH, count = 5) {
  const { k } = lobbyFit(screenW, screenH);
  const gap = lb(6, k), pad = lb(8, k);
  const btnW = Math.max(lb(50, k), Math.min(lb(68, k),
    Math.floor((screenW - 2 * pad - (count - 1) * gap) / count)));
  const btnH = lb(56, k);
  const y = Math.round(screenH - lb(72, k));
  return { gap, btnW, btnH, y, bgTop: Math.round(screenH - lb(76, k)),
    startX: (screenW - (count * btnW + (count - 1) * gap)) / 2, k };
}

/**
 * 底栏按钮角标 spec：Ardot C/NavBar_Btn 的 tag:bg / tag:num。
 * 所有数值为 Ardot 1290 设计像素，渲染端统一用 px()/designS 换算：
 * - tag:bg（54:1 / 54:4）：37×38、#FF0000、圆角 45（胶囊）
 * - tag:num（54:3 / 54:5）：SourceHanSansSC Bold 20px、#FFFFFF、居中
 * - anchor：删除前角标 rect（42:3811 / 43:19）中心相对按钮右沿 -15、顶边 +20
 * 尺寸固定，不随 badgeCount 位数变化；显隐与内容仍由运行时 gameState 决定。
 */
export const NAV_BADGE_ARDOT_SPEC = Object.freeze({
  width: 37,
  height: 38,
  color: '#FF0000',
  fontPx: 20,
  fontColor: '#FFFFFF',
  fontFamily: 'SourceHanSansSC',
  anchorFromRight: 15,
  anchorFromTop: 20,
  maxLabel: '99+',
});

/** 底栏第 i 项 rect */
export function lobbyNavItemRect(i, screenW, screenH, count = 5) {
  const m = lobbyNavMetrics(screenW, screenH, count);
  return { x: m.startX + i * (m.btnW + m.gap), y: m.y, w: m.btnW, h: m.btnH };
}

export const LOBBY_V2 = { LOBBY_TOP_Y: LOBBY_TOP_Y_BASE, FUNC_BTN_H: FUNC_BTN_H_BASE,
  FUNC_BTN_GAP: FUNC_BTN_GAP_BASE, PLAYER_CARD_H: PLAYER_CARD_H_BASE,
  DEPLOY_CARD_H: DEPLOY_UNIT_SLOT_H, DEPLOY_CARD_H_SMALL, battlePanelGap: lobbyBattlePanelGap };

/**
 * 顶部资源栏布局：根据最长货币数字字符串自适应
 * PM 2026-09-07：货币上限提到 99999999（8 位），资源栏必须能完整显示
 *
 * @param {number[]} values 3 个资源值（gold/diamond/stardust）
 * @param {number} screenW 屏幕宽（用于 clusterW 钳制到右下不撞设置按钮）
 * @param {number} safeRight clusterX+clusterW 必须 ≤ 此值（默认留给设置按钮）
 * @returns {{cellW:number, cellH:number, pad:number, fontSize:number, clusterW:number, maxChars:number, wide:boolean}}
 */
export function resourceBarLayout(values, screenW, safeRight = 217) {
  let maxChars = 0;
  for (const v of values || []) {
    const n = typeof v === 'number' ? v : Number(v) || 0;
    maxChars = Math.max(maxChars, String(n).length);
  }
  // 分档：≤5 字符用窄格+大字号；6~8 字符用宽格+小字号
  const wide = maxChars > 5;
  const narrow = { cellW: 56, cellH: 17, pad: 4, fontSize: 11 };
  const widen  = { cellW: 76, cellH: 17, pad: 4, fontSize: 9  };
  const cur = wide ? widen : narrow;
  // clusterW 上限：不超过 safeRight 减去 clusterX(8)，保证不撞右上角设置按钮
  const minClusterW = narrow.cellW * 2 + narrow.pad * 2; // 120，保证最窄形态也成立
  let clusterW = cur.cellW * 2 + cur.pad * 2;
  const maxClusterW = Math.max(minClusterW, safeRight - 8);
  if (clusterW > maxClusterW) clusterW = maxClusterW;
  return { ...cur, clusterW, maxChars, wide };
}

/**
 * 设置窗口第 3 行「公告 | 邮箱」并排半宽按钮几何。
 * 渲染（RenderSystem._drawSettingsOverlay）与点击命中（Game._handleSettingsTap）
 * 共用此纯函数，避免两边各写一份拆分算法导致命中/绘制错位。
 *
 * @param {{x:number,y:number,w:number,h:number}} rowRect 第 3 行整行矩形
 * @param {'left'|'right'} side 'left'=公告，'right'=邮箱
 * @param {number} splitGap 两半按钮之间的水平间距
 * @returns {{x:number,y:number,w:number,h:number}} 半宽按钮矩形
 */
export function settingsSplitRect(rowRect, side, splitGap = 10) {
  const halfW = (rowRect.w - splitGap) / 2;
  return side === 'right'
    ? { x: rowRect.x + halfW + splitGap, y: rowRect.y, w: halfW, h: rowRect.h }
    : { x: rowRect.x, y: rowRect.y, w: halfW, h: rowRect.h };
}

/**
 * 公告子窗口布局（UI/UX 优化 2026-12-02）。
 * RenderSystem 不 import Game（循环依赖），公告几何下沉到这里做单一真相源，
 * Game._handleSettingsTap 的公告命中与 RenderSystem._drawAnnounceOverlay 共用。
 */
export const ANNOUNCE_UI = {
  panelW: 320, contentPadX: 16, listTop: 60,
  dateH: 16, titleH: 20, lineH: 18, bodyGap: 4, itemGap: 12, bottomPad: 18,
  maxPanelH: 560, closeSize: 30, titleFontPx: 14, bodyFontPx: 12,
};

/** 单字符宽度估算（em 倍数）：无 ctx 的纯函数，布局与渲染共用同一套折行结果 */
function announceCharWidthEm(ch) {
  const cp = ch.codePointAt(0);
  if (cp > 0xFFFF) return 1.15; // emoji / 代理对，按整体算一个宽字符
  if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch)) return 1.0;
  if (ch === ' ') return 0.3;
  if (/[0-9A-Z]/.test(ch)) return 0.62;
  if (/[a-z]/.test(ch)) return 0.55;
  return 0.85; // 箭头、其它符号
}

/**
 * 公告文本按内容像素宽度折行（保守估算 1.06 倍，确保真实 Canvas 不越界）。
 * 用 Array.from 按 Unicode code point 迭代，避免把 emoji 代理对切成半个字符。
 */
export function wrapAnnounceText(text, maxW, fontPx, continuationPrefix = '') {
  const src = Array.from(String(text || ''));
  const lines = [];
  let cur = '';
  let w = 0;
  let lineIndex = 0;
  const safety = 1.06;
  const unit = (ch) => announceCharWidthEm(ch) * fontPx * safety;
  const measure = (s) => Array.from(s).reduce((sum, ch) => sum + unit(ch), 0);
  const prefixW = measure(continuationPrefix);
  const pushLine = (s) => {
    lines.push(lineIndex > 0 ? continuationPrefix + s : s);
    lineIndex++;
  };
  for (const ch of src) {
    const avail = maxW - (lineIndex > 0 ? prefixW : 0);
    if (cur && w + unit(ch) > avail) {
      // 断点优先落在箭头/标点/空格后（最多回退 5 字），避免拆开「大师」这类词
      const chars = Array.from(cur);
      let breakAt = 0;
      for (let i = chars.length - 1; i >= Math.max(0, chars.length - 5); i--) {
        if (/[\s→：:，,。、（(「『]/.test(chars[i])) { breakAt = i + 1; break; }
      }
      if (breakAt > 0 && breakAt < chars.length) {
        pushLine(chars.slice(0, breakAt).join(''));
        cur = chars.slice(breakAt).join('');
        w = measure(cur);
      } else {
        pushLine(cur);
        cur = '';
        w = 0;
      }
    }
    cur += ch;
    w += unit(ch);
  }
  if (cur) pushLine(cur);
  return lines.length ? lines : [''];
}

/** 预处理公告条目：标题/正文按宽度折行，并记录每条占用高度 */
export function prepareAnnounceItems(list) {
  const L = ANNOUNCE_UI;
  const contentW = L.panelW - L.contentPadX * 2;
  const items = (Array.isArray(list) ? list : []).map((it) => {
    const titleLines = wrapAnnounceText(it.title || '', contentW, L.titleFontPx, '　').slice(0, 2);
    const bodyLines = (Array.isArray(it.lines) ? it.lines : [])
      .flatMap((line) => wrapAnnounceText('· ' + line, contentW, L.bodyFontPx, '　'));
    const h = L.dateH + titleLines.length * L.titleH + L.bodyGap + bodyLines.length * L.lineH;
    return { ...it, _titleLines: titleLines, _bodyLines: bodyLines, _h: h };
  });
  return { items, contentW };
}

/** 公告面板矩形：高度按折行后实际行数自适应，封顶 maxPanelH / 屏幕高-40 */
export function announcePanelLayout(list, screenW, screenH) {
  const L = ANNOUNCE_UI;
  const { items, contentW } = prepareAnnounceItems(list);
  const contentH = items.reduce((s, v) => s + v._h, 0) + Math.max(0, items.length - 1) * L.itemGap;
  const needH = L.listTop + contentH + L.bottomPad;
  const aH = Math.min(L.maxPanelH, screenH - 40, needH);
  return {
    x: (screenW - L.panelW) / 2, y: (screenH - aH) / 2,
    w: L.panelW, h: aH, items, contentW,
  };
}

/** 公告面板关闭按钮矩形 */
export function announceCloseLayout(list, screenW, screenH) {
  const L = ANNOUNCE_UI;
  const p = announcePanelLayout(list, screenW, screenH);
  return { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
}

/**
 * 邮箱子窗口几何（滚动版 2026-12-02）。
 * 与公告一样下沉到这里：RenderSystem 不 import Game，渲染与命中必须共用同一份几何。
 * scrollY 为像素偏移（不再是整页行号），拖动/滚轮连续滚动，最后一张贴可视区底即停。
 */
export const MAIL_UI = {
  panelW: 320, panelH: 420,
  rowH: 66, rowGap: 8, visibleRows: 4, listTop: 56,
  btnW: 62, btnH: 28, closeSize: 30,
  actionH: 30, actionBottom: 12, actionGap: 10,
  scrollBarW: 3,
};

/** 邮箱面板矩形（居中） */
export function mailPanelLayout(screenW, screenH) {
  const L = MAIL_UI;
  return {
    x: (screenW - L.panelW) / 2,
    y: (screenH - L.panelH) / 2,
    w: L.panelW, h: L.panelH,
  };
}

/** 邮箱关闭按钮矩形 */
export function mailCloseLayout(screenW, screenH) {
  const L = MAIL_UI;
  const p = mailPanelLayout(screenW, screenH);
  return { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
}

/** 可视化裁剪区（上下不越过标题带与一键领取按钮） */
export function mailClipLayout(screenW, screenH) {
  const L = MAIL_UI;
  const p = mailPanelLayout(screenW, screenH);
  const step = L.rowH + L.rowGap;
  return {
    x: p.x + 10,
    y: p.y + L.listTop - 2,
    w: p.w - 20,
    h: L.visibleRows * step - L.rowGap + 4,
  };
}

/** 第 index 封邮件卡片矩形（scrollY 像素偏移后） */
export function mailRowLayout(index, scrollY, screenW, screenH) {
  const L = MAIL_UI;
  const p = mailPanelLayout(screenW, screenH);
  return {
    x: p.x + 10,
    y: p.y + L.listTop + index * (L.rowH + L.rowGap) - (scrollY || 0),
    w: p.w - 20,
    h: L.rowH,
  };
}

/** 第 index 封邮件的附件领取按钮矩形 */
export function mailClaimLayout(index, scrollY, screenW, screenH) {
  const L = MAIL_UI;
  const r = mailRowLayout(index, scrollY, screenW, screenH);
  return { x: r.x + r.w - L.btnW - 10, y: r.y + r.h - L.btnH - 8, w: L.btnW, h: L.btnH };
}

/** 面板底部动作行：一键领取（左半）+ 删除已读（右半），等宽并排 */
function mailActionRow(screenW, screenH) {
  const L = MAIL_UI;
  const p = mailPanelLayout(screenW, screenH);
  return {
    x: p.x + 10,
    y: p.y + p.h - L.actionH - L.actionBottom,
    w: p.w - 20,
    h: L.actionH,
  };
}

/** 一键领取按钮矩形（底部左半） */
export function mailClaimAllLayout(screenW, screenH) {
  return settingsSplitRect(mailActionRow(screenW, screenH), 'left', MAIL_UI.actionGap);
}

/** 删除已读按钮矩形（底部右半） */
export function mailDeleteReadLayout(screenW, screenH) {
  return settingsSplitRect(mailActionRow(screenW, screenH), 'right', MAIL_UI.actionGap);
}

/** 列表最大滚动像素：最后一张卡片贴可视区底即停 */
export function mailMaxScroll(mailCount, screenW, screenH) {
  const L = MAIL_UI;
  const step = L.rowH + L.rowGap;
  const contentH = Math.max(0, mailCount - 1) * step + L.rowH;
  const viewH = (L.visibleRows - 1) * step + L.rowH;
  return Math.max(0, contentH - viewH);
}

/** 右侧滚动条轨道/滑块（仅 maxScroll>0 时有意义） */
export function mailScrollBarLayout(mailCount, scrollY, screenW, screenH) {
  const L = MAIL_UI;
  const clip = mailClipLayout(screenW, screenH);
  const maxScroll = mailMaxScroll(mailCount, screenW, screenH);
  const viewH = (L.visibleRows - 1) * (L.rowH + L.rowGap) + L.rowH;
  const contentH = viewH + maxScroll;
  const thumbH = Math.max(24, Math.round(viewH / contentH * clip.h));
  const t = maxScroll > 0 ? Math.min(1, Math.max(0, (scrollY || 0) / maxScroll)) : 0;
  return {
    track: { x: clip.x + clip.w - 2, y: clip.y, w: L.scrollBarW, h: clip.h },
    thumb: { x: clip.x + clip.w - 2, y: clip.y + t * (clip.h - thumbH), w: L.scrollBarW, h: thumbH },
  };
}