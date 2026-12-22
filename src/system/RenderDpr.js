/**
 * 渲染 DPR（drawing buffer 分辨率）工具
 *
 * 背景（2026-12-19，PC 开发者工具模糊修复）：
 *  - 设计稿基准 DPR=3（Ardot 画板 1290×2796 = 430×932 ×3），核心卡面素材
 *    按 3x 制作（如 unit 174×216、卡框 157×242），画布 buffer 需 ≥3x 才能 1:1 呈现。
 *  - 真机 wx.getWindowInfo().pixelRatio 通常返回 3，buffer=430×3=1290，素材 1:1 → 清晰。
 *  - 微信开发者工具（PC）报告的 pixelRatio 常偏低（1 或 2），buffer 只有 430/860 宽，
 *    3x 素材被降采样到低分辨率 buffer 再被工具放大显示 → 整体模糊。
 *    真机清晰、仅 PC 工具模糊，正是该现象。
 *
 * 方案：把「渲染 DPR」与「设备 DPR」解耦——
 *  - 渲染 DPR = max(设备 pixelRatio, 3)，保证 buffer 不低于设计稿基准，
 *    低 DPR 环境（PC 工具）抬高到 3x；高 DPR 真机（>3）保留设备值，不降清晰度。
 *  - 设备 DPR 仍单独用于 safeArea 归一化（判断 safeArea 是物理/逻辑像素），
 *    不能用渲染 DPR 代替，否则安全区换算错误。
 *
 * 影响面：canvas.width/height 与 ctx.scale 用渲染 DPR；所有绘制用逻辑坐标，
 * 逻辑坐标不变 → 命中/布局/滚动全部不受影响。唯一用 canvas.width/height 的
 * 闪光覆盖层画大无害（超出屏幕被裁掉）。
 */

/** 设计稿基准 DPR（与 ArdotSpecRenderer.ARDOT_BASE.DPR / 规范 DPR=3 一致） */
export const DESIGN_DPR = 3;

/**
 * 由设备 pixelRatio 求渲染 DPR。
 * - 合法且 >0 的设备值：取 max(设备值, 3)。
 * - 缺失/NaN/≤0：按基准 3 兜底（PC 工具早期 jsbridge 未就绪拿到兜底值时也不会糊）。
 * @param {number} devicePixelRatio 设备/系统报告的 pixelRatio
 * @returns {number} 渲染 DPR（≥3）
 */
export function renderDprOf(devicePixelRatio) {
  const dpr = Number(devicePixelRatio);
  if (!Number.isFinite(dpr) || dpr <= 0) return DESIGN_DPR;
  return Math.max(dpr, DESIGN_DPR);
}

export default renderDprOf;
