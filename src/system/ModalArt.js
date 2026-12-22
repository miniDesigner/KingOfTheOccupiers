/**
 * 弹窗美术绘制辅助（2026-12-22 完整迁移 Ardot 弹窗设计稿）
 *
 * 职责：把 Ardot 母版坐标系（如 1088×1420 设计px）里的素材与文案，
 *      按比例映射到代码的逻辑面板矩形，实现「素材铺陈 + 运行时文案」。
 *
 * 铁律：
 *  - 只负责「画」，不改任何 Layout / 命中几何；panel 矩形由各 *PanelLayout() 提供；
 *  - 素材走 ArtSystem.draw（alpha=1，正式图不叠加水印）；图片未就绪静默降级；
 *  - 所有 TEXT 由调用方传运行时数据，本模块只负责定位与字体样式，不烤死文案；
 *  - 母版坐标 → 逻辑坐标：x = panelX + mx*(panelW/masterW)，y 同理。
 */
import { ArtSystem } from './ArtSystem.js';
import { FontSystem } from './FontSystem.js';

/** 母版坐标系绘制器：绑定一个 panel 逻辑矩形与母版尺寸 */
export class ModalPainter {
  constructor(ctx, panel, masterW, masterH) {
    this.ctx = ctx;
    this.panel = panel;               // {x,y,w,h} 逻辑坐标
    this.mw = masterW;
    this.mh = masterH;
    this.sx = panel.w / masterW;
    this.sy = panel.h / masterH;
  }

  /** 母版坐标 → 逻辑矩形 */
  rect(mx, my, mw, mh) {
    return {
      x: this.panel.x + mx * this.sx,
      y: this.panel.y + my * this.sy,
      w: mw * this.sx,
      h: mh * this.sy,
    };
  }

  /** 铺一张素材（母版坐标）。返回是否真的画了 */
  art(key, mx, my, mw, mh, opts = {}) {
    const r = this.rect(mx, my, mw, mh);
    return ArtSystem.draw(this.ctx, 'modal/' + key, r.x, r.y, r.w, r.h, {
      alpha: 1, fit: 'fill', ...opts,
    });
  }

  /**
   * 运行时文案（母版坐标左上角 + 字号[设计px]）。
   * 对齐：'left'|'center'|'right'，垂直默认居中。
   */
  text(content, mx, my, mw, mh, fontSize, opts = {}) {
    if (content === undefined || content === null) return;
    const r = this.rect(mx, my, mw, mh);
    const ctx = this.ctx;
    const size = Math.max(6, fontSize * this.sx);
    ctx.save();
    ctx.font = FontSystem.font(size, opts.weight || 'bold');
    ctx.fillStyle = opts.color || '#ffffff';
    ctx.textAlign = opts.align || 'center';
    ctx.textBaseline = 'middle';
    if (opts.stroke) {
      ctx.strokeStyle = opts.stroke;
      ctx.lineWidth = opts.strokeWidth || 2;
      ctx.lineJoin = 'round';
      ctx.strokeText(String(content), r.x + r.w * (ctx.textAlign === 'left' ? 0 : ctx.textAlign === 'right' ? 1 : 0.5), r.y + r.h / 2);
    }
    ctx.fillText(String(content),
      r.x + r.w * (ctx.textAlign === 'left' ? 0 : ctx.textAlign === 'right' ? 1 : 0.5),
      r.y + r.h / 2);
    ctx.restore();
  }

  /** 母版坐标的一维长度 → 逻辑 */
  len(m) { return m * this.sx; }
}

/** 品质 → 兵种详情底图 key（Ardot 5 变体 + 灰/红兜底） */
export const QUALITY_BG_KEY = {
  1: 'unit_bg_gray',     // 普通
  2: 'unit_bg_green',    // 精良（Ardot Default）
  3: 'unit_bg_blue',     // 稀有（Ardot Variant2）
  4: 'unit_bg_purple',   // 史诗（Ardot Variant4）
  5: 'unit_bg_orange',   // 传说（Ardot Variant5）
  6: 'unit_bg_orange',   // 神话（复用橙，Ardot 无第6变体）
};

/** 品质 → 替换卡片图 key */
export const QUALITY_CARD_KEY = {
  1: 'replace_card_common',
  2: 'replace_card_fine',
  3: 'replace_card_rare',
  4: 'replace_card_epic',
  5: 'replace_card_legend',
  6: 'replace_card_myth',
};
