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
 * 大厅段位组合单元布局：大城堡图标 + 段位进度条 + 赛季剩余时间
 *
 * v4（2026-12-09 用户口径）：城堡正方形边长 = 屏幕宽度 2/3（半径 = screenW/3），
 *   且**图标底边中心固定在屏幕纵向一半**（badgeY + badgeR = screenH/2）。
 *   不再受顶部功能按钮列底部 / 上阵区顶部限制，也不再按可用高度缩小。
 *   进度条和赛季文字继续挂在城堡底边下方。
 *
 * @param {number} screenW  屏宽（决定城堡边长）
 * @param {number} screenH  屏高（决定城堡底边中心 Y）
 *   奖杯 + 进度条合并计算：整体宽度 = 城堡边长 - 左右各 25px，整体横向居中；
 *   奖杯 30×30，进度条左端落在奖杯中轴，奖杯与进度条共用同一水平中线。
 *
 * @returns {{badgeR:number, badgeY:number, badgeImgSize:number, comboW:number,
 *            barX:number, barW:number, barY:number, barH:number,
 *            trophySize:number, trophyCx:number, trophyCy:number, seasonY:number}}
 */
export function ladderCombo(screenW = 390, screenH = 800) {
  const badgeR = Math.max(
    LAYOUT_MIN.ladderBadgeR,
    Math.min(Math.round(screenW / 3), LAYOUT_DESIGN_MAX.ladderBadgeR)
  );
  // 底边中心 = 屏幕纵向一半 → 中心 Y = screenH/2 - badgeR
  const badgeY = Math.round(screenH / 2 - badgeR);
  const badgeImgSize = Math.round(badgeR * 2);
  // 奖杯 + 进度条作为一个整体组合，宽度 = 城堡边长左右各减 25，整体横向居中
  const comboW = badgeImgSize - 2 * LADDER_COMBO_INSET;
  const comboLeft = (screenW - comboW) / 2;
  const trophyCx = comboLeft + LADDER_TROPHY_SIZE / 2;
  const barX = trophyCx;                              // 进度条左侧在奖杯中轴
  const barW = comboW - LADDER_TROPHY_SIZE / 2;       // 右端对齐组合右边缘
  const barY = badgeY + badgeR + LADDER_GAP_CASTLE_BAR;
  const barH = LADDER_BAR_H;
  const trophyCy = barY + barH / 2;                   // 奖杯与进度条横向中心对齐（同一水平中线）
  const seasonY = barY + barH + LADDER_SEASON_TEXT_OFFSET;
  return { badgeR, badgeY, badgeImgSize, comboW, comboLeft,
    barX, barW, barY, barH,
    trophySize: LADDER_TROPHY_SIZE, trophyCx, trophyCy, seasonY };
}

/**
 * 大厅段位进度条宽度（与奖杯合并计算后的净宽，= 城堡边长 - 左右各 25 - 奖杯半宽）。
 * 单一真相源在 ladderCombo()；此函数保留给命中/静态断言使用。
 * @param {number} screenW
 * @returns {number}
 */
export function ladderBarWidth(screenW) {
  return ladderCombo(screenW, 0).barW;
}

// ==================== 大厅 v2 布局（渲染 / 命中 / 引导共用单一真相源）====================
// 布局：左上玩家信息卡（账号+战力） / 右上功能按钮纵列 / 中偏上赛季区 / 开战按钮上方上阵兵种 / 底部导航
// 顶部资源栏 0~50：货币簇（左）+ 设置按钮（右），由 _drawResourceBar 独立绘制，不在此列。

const LOBBY_TOP_Y = 54;          // 资源栏（0~50）下方起始
const FUNC_BTN_H = 48;           // 功能按钮纵列：正方形边长基准（390 宽屏满值）
const FUNC_BTN_MIN_H = 38;       // 窄屏下限：320 屏缩小以免挤压赛季区
const FUNC_BTN_GAP = 6;          // 功能按钮纵列：间距
const PLAYER_CARD_H = 82;        // 左上玩家信息卡高
/** 上阵兵种槽高（布阵与大厅共用同一真相源，2026-11-24 统一为 100px） */
export const DEPLOY_UNIT_SLOT_H = 100;
// 2026-12-09 以 panel 1114×385 / 开战按钮 660×178 为基准重校（1206×2622 设计稿）：
//   panel 实测 x56~1143(宽1088≈1114)、y1793~2077(填充高285，含边框约385)
//   开战按钮 660×178 设计像素 → 430 屏约 235×63
//   卡片 152×238 设计像素、卡顶距 panel 顶 110、卡间隙 20、标题距 panel 顶 20（均 1206×2622 比例）
//   2026-12-09 锚点改为**以屏幕底端为基准、自下而上**：
//     lobby_nav_bg 顶(= screenH-76) →(BATTLE_NAV_GAP 38)→ 按钮底 →(按钮高 178)→ 按钮顶
//     →(BATTLE_PANEL_GAP 35)→ panel底 →(385)→ panel顶
//   段位进度条仍锚屏幕中线独立表现，不再作为 panel 的定位基准。
export const LOBBY_PANEL_BAR_GAP_DESIGN = 125; // 【已弃用】旧锚点：panel 顶距进度条底 125px（现 panel 以屏幕底端为基准）
export const LOBBY_BATTLE_NAV_GAP_DESIGN = 38; // 开战按钮底 → lobby_nav_bg 顶：设计稿 38 像素（1206×2622 比例）
export const LOBBY_BATTLE_BOTTOM = 185; // 430 屏参考值（旧锚点残留在 LAYOUT 常量中；实际按钮 Y 走 lobbyBattleY(w,h)）
export const LOBBY_BATTLE_H = 63;       // 开战按钮高 430 屏基准参考值：178/1206×430≈63（实际渲染/命中走 lobbyBattleBtnH(w)）

/** 开战按钮宽：设计稿 660/1206（430 屏约 235px） */
export function lobbyBattleBtnW(screenW) {
  return Math.round(screenW * 660 / 1206);
}

/** 开战按钮高：设计稿 178/1206（430 屏约 63px） */
export function lobbyBattleBtnH(screenW) {
  return Math.round(screenW * 178 / 1206);
}

/**
 * 底部导航背景（lobby_nav_bg）顶 Y —— 屏幕底端适配基准。
 * 与 Game.lobbyNavY(screenH)=screenH-72 及 RenderSystem 绘制 art('ui/lobby_nav_bg',0,navY-4,...) 同源：
 *   navY-4 = screenH-72-4 = screenH-76。
 * 注意：这里不直接 import Game（避免循环依赖），-76 与 Game.lobbyNavY 的 -72 需保持同步。
 */
export function lobbyNavBgTop(screenH) {
  return screenH - 76;
}

/** 开战按钮底 → lobby_nav_bg 顶间距：设计稿 38/1206（430 屏约 14px） */
export function lobbyBattleNavGap(screenW) {
  return Math.round(screenW * LOBBY_BATTLE_NAV_GAP_DESIGN / 1206);
}

/** 上阵 panel 底 → 开战按钮顶间距：设计稿 35/1206（430 屏约 12px，用户 2026-12-09 手调） */
export function lobbyBattlePanelGap(screenW) {
  return Math.round(screenW * 35 / 1206);
}

/** 右上角功能按钮正方形边长（390 基准 48，窄屏线性缩到 38，避免 4 个按钮挤爆赛季区） */
export function lobbyFuncBtnW(screenW) {
  return Math.max(FUNC_BTN_MIN_H, Math.min(FUNC_BTN_H, Math.round(screenW * FUNC_BTN_H / 390)));
}

/** 右上角功能按钮纵列：第 i 个按钮 rect（分享/任务/成就/通行证），正方形 w=h */
export function lobbyFuncBtnRect(i, screenW, funcCount = 3) {
  const s = lobbyFuncBtnW(screenW);
  return {
    x: screenW - 8 - s,
    y: LOBBY_TOP_Y + i * (s + FUNC_BTN_GAP),
    w: s,
    h: s,
  };
}

/** 右上角功能按钮纵列底部 Y */
export function lobbyFuncBottom(funcCount = 3, screenW = 390) {
  const s = lobbyFuncBtnW(screenW);
  return LOBBY_TOP_Y + funcCount * s + (funcCount - 1) * FUNC_BTN_GAP;
}

/** 左上角玩家信息卡 rect：设计稿 1206 基准换算（与 drawLobby 的 px(383) 绘制同源） */
export function lobbyPlayerCardRect(screenW) {
  // 2026-12-08：命中宽必须与绘制宽 px(383) 同源；写裸 383 会在 390/400 屏盖住右上角功能按钮列
  return { x: 0, y: LOBBY_TOP_Y, w: Math.round(383 * screenW / 1206), h: PLAYER_CARD_H };
}

const DEPLOY_CARD_H_SMALL = 55;  // 极窄屏兜底：保住段位徽章区

/**
 * 大厅上阵预览卡高度：设计稿 238/1206 等比换算（430 屏约 85px），极窄屏退回 55。
 * 与 panel 高（385/1206）同用 screenW 基准，110+238=348 < 385，任意屏比例都落在 panel 内。
 * 不再与布阵页 100px 槽高共用——标注图大厅卡独立定尺。
 */
export function lobbyDeployCardH(screenW) {
  return Math.max(DEPLOY_CARD_H_SMALL, Math.round(screenW * 238 / 1206));
}

/** 上阵兵种卡宽：设计稿 152/1206（430 屏约 54px），受最小可读宽钳制 */
export function lobbyDeployCardW(screenW) {
  return Math.max(LAYOUT_MIN.lobbySlot, Math.round(screenW * 152 / 1206));
}

/** 上阵兵种卡水平间隙：设计稿 20/1206（430 屏约 7px） */
export function lobbyDeploySlotGap(screenW) {
  return Math.max(2, Math.round(screenW * 20 / 1206));
}

/** 上阵兵种面板宽：设计稿 1114/1206（430 屏约 397px），即 panel 基准宽 */
export function lobbyDeployPanelW(screenW) {
  return Math.min(screenW - 16, Math.round(screenW * 1114 / 1206));
}

/** 上阵兵种面板高：设计稿 385/1206（430 屏约 137px），即 panel 基准高 */
export function lobbyDeployPanelH(screenW) {
  return Math.round(screenW * 385 / 1206);
}

/**
 * 段位进度条底 Y = barY + barH（与 ladderCombo 单一真相源同源）。
 * 段位城堡底边中心锚屏幕纵向一半，进度条挂其下；panel 以进度条底为锚点向下排布。
 */
export function lobbyLadderBarBottom(screenW, screenH) {
  const c = ladderCombo(screenW, screenH);
  return c.barY + c.barH;
}

/**
 * 开战按钮顶 Y —— 以屏幕底端为基准、自下而上的单一真相源。
 * 按钮底 = lobby_nav_bg 顶 − 38/1206；按钮顶 = 按钮底 − 按钮高。
 * 渲染 / 命中 / 引导高亮 / panel 定位全部由此派生，保证「看到的=点到的」。
 * 430×932：nav_bg 顶 856 − 14 − 63 = 779。
 */
export function lobbyBattleY(screenW, screenH) {
  return lobbyNavBgTop(screenH) - lobbyBattleNavGap(screenW) - lobbyBattleBtnH(screenW);
}

/**
 * 上阵兵种面板底 Y = 按钮顶 − 设计稿间距（35/1206，430 屏约 12px）。
 * 由按钮反推，保证 panel 与按钮相对间距恒定。
 */
export function lobbyDeployPanelBottom(screenW, screenH) {
  return lobbyBattleY(screenW, screenH) - lobbyBattlePanelGap(screenW);
}

/**
 * 上阵兵种面板顶 Y = 面板底 − panel 基准高（385/1206，430 屏约 137px）。
 * 以屏幕底端为基准，不再锚段位进度条；段位区锚屏幕中线独立表现。
 */
export function lobbyDeployPanelTop(screenW, screenH) {
  return lobbyDeployPanelBottom(screenW, screenH) - lobbyDeployPanelH(screenW);
}

/** 上阵兵种卡片顶 Y：面板顶 + 设计稿 110/1206（430 屏约 39px），卡片随面板走 */
export function lobbyDeployCardY(screenW, screenH) {
  return Math.round(lobbyDeployPanelTop(screenW, screenH) + screenW * 110 / 1206);
}

/** 上阵兵种标签中心 Y：面板顶 + 设计稿 20/1206（430 屏约 7px），在卡片上方，不再被卡片遮挡 */
export function lobbyDeployLabelY(screenW, screenH) {
  return Math.round(lobbyDeployPanelTop(screenW, screenH) + screenW * 20 / 1206);
}

/** 赛季区顶部 Y（顶部玩家卡/功能按钮列下方的可用区起点） */
export function lobbySeasonTop(screenW, funcCount = 3) {
  const card = lobbyPlayerCardRect(screenW);
  return Math.max(card.y + card.h, lobbyFuncBottom(funcCount, screenW)) + 8;
}

/** 赛季区 combo：城堡底边中心锚屏幕纵向一半、边长 2/3 屏宽（funcCount 保留兼容，不再参与定位） */
export function lobbySeasonCombo(screenW, screenH, funcCount = 3) {
  return ladderCombo(screenW, screenH);
}

export const LOBBY_V2 = { LOBBY_TOP_Y, FUNC_BTN_H, FUNC_BTN_GAP, PLAYER_CARD_H, DEPLOY_CARD_H: DEPLOY_UNIT_SLOT_H, DEPLOY_CARD_H_SMALL, battlePanelGap: lobbyBattlePanelGap };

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