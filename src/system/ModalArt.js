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

/**
 * 品质 → 兵种详情整套 Ardot 变体素材（C_ModalUnitDetail 新增 Quality 属性，2026-12-22）
 * 每个品质有 4 张专属素材：底图 / 彩带 / 拱形光晕 / 顶部光晕。
 * Ardot Variant7 与 orange 的 4 张素材完全一致（仅多「未拥有」标记，代码按运行时状态画），故不单列。
 */
export const QUALITY_ART = {
  1: { bg: 'unit_bg_gray',   ribbon: 'modal_ribbon_gray',   arc: 'modal_title_bar_gray',   glow: 'modal_top_glow_gray' },
  2: { bg: 'unit_bg_green',  ribbon: 'modal_ribbon_green',  arc: 'modal_title_bar_green',  glow: 'modal_top_glow' },
  3: { bg: 'unit_bg_blue',   ribbon: 'modal_ribbon_blue',   arc: 'modal_title_bar_blue',   glow: 'modal_top_glow_blue' },
  4: { bg: 'unit_bg_purple', ribbon: 'modal_ribbon_purple', arc: 'modal_title_bar_purple', glow: 'modal_top_glow_purple' },
  5: { bg: 'unit_bg_orange', ribbon: 'modal_ribbon_orange', arc: 'modal_title_bar_orange', glow: 'modal_top_glow_orange' },
  6: { bg: 'unit_bg_red',    ribbon: 'modal_ribbon_red',    arc: 'modal_title_bar_red',    glow: 'modal_top_glow_red' },
};

/**
 * 品质 → 强调文字色（2026-12-28 对齐 Ardot C_ModalUnitDetail 各 Quality 变体）
 * 用于等级徽章「Lv.X」与「特殊：…」两处文案，按变体实测取值：
 * gray/green #A1D869、blue #4EC0FC、purple #C496FF、orange #FFA668、red #FF7D73
 */
export const QUALITY_ACCENT = {
  1: '#a1d869', 2: '#a1d869', 3: '#4ec0fc', 4: '#c496ff', 5: '#ffa668', 6: '#ff7d73',
};

/** 兼容旧引用：品质 → 底图 key */
export const QUALITY_BG_KEY = {
  1: QUALITY_ART[1].bg, 2: QUALITY_ART[2].bg, 3: QUALITY_ART[3].bg,
  4: QUALITY_ART[4].bg, 5: QUALITY_ART[5].bg, 6: QUALITY_ART[6].bg,
};

/**
 * 品质 → 替换卡片框图 key（2026-12-29：C_ReplaceCard 组件按 Quality 6 变体拆分，
 * 贴图只含 img:frame 卡框；img:unit 立绘与 txt:unitLevel 等级文字由运行时注入）
 */
export const QUALITY_CARD_KEY = {
  1: 'replace_card_common',
  2: 'replace_card_fine',
  3: 'replace_card_rare',
  4: 'replace_card_epic',
  5: 'replace_card_legend',
  6: 'replace_card_myth',
};
