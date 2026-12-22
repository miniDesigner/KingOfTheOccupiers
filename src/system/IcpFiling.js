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
 * 布局位置：健康忠告面板底边下方（屏幕最底部），对齐 Ardot 2026-12-22 更新
 *   （Frame 119:2 全局 y=2624/2664 设计px ÷3 ≈ 874.7/888 逻辑）。
 * 安全区钳制：末行底部不越过 h - 8；面板底到屏底空间不足两行时合并单行。
 * 描边：Ardot txt:icpFiling/icpEntity strokeWeight=2 设计px(÷3≈0.67 逻辑)、
 *   OUTSIDE、#192B42 深蓝，保证在明亮插画上仍清晰。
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
 * 加载页 ICP 备案布局：健康忠告面板底边下方（屏幕最底部）。
 * 对齐 Ardot 2026-12-22 更新：设计像素 y=2624/2664 ÷3 ≈ 874.7/888 逻辑，
 * 字号 30÷3=10、行距 40÷3≈13.3、描边 2÷3≈0.67。
 * 行数自适应：面板底到屏底空间够则双行，否则合并单行。
 * 安全区钳制：末行底部不越过 h - bottomGuard，且不侵入健康忠告面板。
 *
 * @param {number} w 屏宽
 * @param {number} h 屏高（加载页用物理屏高）
 * @param {number} bottomInset 底部留白（与健康忠告一致，传 safeBottom + 24）
 * @returns {{lines: Array<{text, x, y, size}>, mode: 'two'|'one', panelBottom: number, stroke: object}}
 */
export function icpFilingLayout(w, h, bottomInset = 24) {
  const size = 10;          // Ardot fontSize 30 设计px ÷3
  const lineH = 13.3;       // Ardot 行距 40 设计px ÷3
  const gap = 1;            // 面板底边到首行文字框顶的间隙（逻辑）
  const bottomGuard = 6;    // 末行文字框底距物理屏底的最小呼吸位
  // 健康忠告面板底边：复用其布局函数，ICP 紧贴其下方
  const advice = healthAdviceLayout(w, h, bottomInset);
  const panelBottom = advice.panel.y + advice.panel.h;
  const avail = h - bottomGuard - panelBottom; // 面板底到安全底可用高度

  let mode, texts;
  if (avail >= lineH * 2 + gap) {
    mode = 'two';
    texts = ICP_FILING_LINES;
  } else {
    mode = 'one';
    texts = [ICP_FILING_INLINE];
  }

  // 理想首行中心：紧贴面板底边下方（Ardot 位置）
  let firstY = panelBottom + gap + lineH / 2;
  // 钳制 1：末行底部不越过 h - bottomGuard
  const lastBottom = firstY + (texts.length - 1) * lineH + lineH / 2;
  if (lastBottom > h - bottomGuard) firstY -= (lastBottom - (h - bottomGuard));
  // 钳制 2：上移后不得侵入面板顶（贴面板底放置）
  if (firstY - lineH / 2 < panelBottom) firstY = panelBottom + lineH / 2;

  return {
    lines: texts.map((text, i) => ({ text, x: w / 2, y: firstY + lineH * i, size })),
    mode,
    panelBottom,
    // Ardot strokeWeight=2 设计px ÷3、OUTSIDE、#192B42
    stroke: { width: 2 / 3, color: '#192B42' },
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
  ctx.font = FontSystem.font(L.lines[0].size, 'bold');
  // Ardot 描边：先 stroke 后 fill，深蓝细描边保证浅色插画上清晰可辨
  ctx.lineWidth = L.stroke.width;
  ctx.strokeStyle = L.stroke.color;
  ctx.lineJoin = 'round';
  for (const row of L.lines) {
    if (typeof ctx.strokeText === 'function') ctx.strokeText(row.text, row.x, row.y);
    ctx.fillText(row.text, row.x, row.y);
  }
  ctx.restore();
}

export default {
  ICP_FILING_NUMBER, ICP_FILING_ENTITY, ICP_FILING_LINES, ICP_FILING_INLINE,
  icpFilingLayout, drawIcpFiling,
};
