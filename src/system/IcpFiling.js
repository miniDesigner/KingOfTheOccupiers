/**
 * ICP 备案信息 — 标准文案与加载页绘制。
 *
 * 微信小游戏须在显著位置展示 ICP 备案号（工信部备案要求），本模块是
 * 备案号与主办单位文案的单一真相源：加载页绘制与此处的布局函数同源，
 * 测试直接锁定文案与坐标，避免文案散落在 Game.js 硬编码处漂移。
 *
 * 展示口径（PM 2026-12-21 确认）：备案号 + 主办单位两行。
 * 备案号用「服务备案号」（带 -1X 后缀），与工信部备案截图的服务信息一致。
 *
 * 布局位置：进度卡底边下方，健康忠告面板顶边之上（用户确认「进度卡下方」）。
 * 窄屏（如 375×667）两区之间空间不足时自动合并为单行，避免遮挡健康忠告。
 *
 * 纯绘制模块：不读配置、不依赖 wx / document，Node 测试环境同样可用。
 */

import FontSystem from './FontSystem.js';
import { healthAdviceLayout } from './HealthAdvice.js';

/** ICP 服务备案号（带 -1X 后缀，与备案截图「服务信息」一致） */
export const ICP_FILING_NUMBER = '粤ICP备2026211472号-1X';

/** 主办单位名称（与备案截图「主体信息」一致） */
export const ICP_FILING_ENTITY = '摩若游戏（广州）有限公司';

/** 完整两行文案 */
export const ICP_FILING_LINES = [ICP_FILING_NUMBER, ICP_FILING_ENTITY];

/** 单行合并文案（窄屏降级用） */
export const ICP_FILING_INLINE = `${ICP_FILING_NUMBER} · ${ICP_FILING_ENTITY}`;

/**
 * 加载页 ICP 备案布局：进度卡底边下方、健康忠告面板顶边之上。
 * 行数自适应：空间足够两行则双行，否则合并单行并上移贴近忠告顶边。
 *
 * @param {number} w 屏宽
 * @param {number} h 屏高（加载页用物理屏高）
 * @param {number} bottomInset 底部留白（与健康忠告一致，传 safeBottom + 24）
 * @returns {{lines: Array<{text, x, y, size}>, mode: 'two'|'one', cardBottom: number, adviceTop: number}}
 */
export function icpFilingLayout(w, h, bottomInset = 24) {
  const size = 10;
  const lineH = 13;
  const gap = 6;
  // 进度卡底边：Game.renderLoadingScreen 中 cy = h*0.66、cardH = 84
  const cardBottom = h * 0.66 + 84;
  // 健康忠告面板顶边：复用其布局函数，保证 ICP 区不侵入忠告区
  const adviceTop = healthAdviceLayout(w, h, bottomInset).panel.y;
  const avail = adviceTop - cardBottom - gap;

  let mode, texts, firstY;
  if (avail >= lineH * 2) {
    mode = 'two';
    texts = ICP_FILING_LINES;
    firstY = cardBottom + gap + lineH / 2;
  } else {
    mode = 'one';
    texts = [ICP_FILING_INLINE];
    // 单行贴近忠告顶边；极端矮屏时兜底为进度卡底边 +2，至少不遮进度卡
    firstY = Math.max(cardBottom + 2, adviceTop - lineH / 2 - 2);
  }

  return {
    lines: texts.map((text, i) => ({ text, x: w / 2, y: firstY + lineH * i, size })),
    mode,
    cardBottom,
    adviceTop,
  };
}

/**
 * 在已有画布上绘制 ICP 备案信息。
 * 云白半透明小字承托于底部蒙层，不铺底板（区别于健康忠告），
 * 视觉层级低于忠告正文。
 */
export function drawIcpFiling(ctx, w, h, bottomInset) {
  const L = icpFilingLayout(w, h, bottomInset);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(234,248,255,0.82)';
  ctx.font = FontSystem.font(L.lines[0].size, 'normal');
  for (const row of L.lines) {
    ctx.fillText(row.text, row.x, row.y);
  }
  ctx.restore();
}

export default {
  ICP_FILING_NUMBER, ICP_FILING_ENTITY, ICP_FILING_LINES, ICP_FILING_INLINE,
  icpFilingLayout, drawIcpFiling,
};
