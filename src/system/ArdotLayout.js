// src/system/ArdotLayout.js
// Ardot 设计稿 → 代码 的布局覆盖层（双向互通的「回写」方向）
//
// 职责：
//   把 Ardot 中被设计师改动过的元素位置/尺寸，叠加到代码的运行时绘制上。
//   代码侧绘制代码零改动 —— 本模块只在 ctx 层按「元素指纹」拦截并改写几何。
//
// 数据来源：src/system/ArdotLayoutData.js（由 tools/ardot-sync/export-runtime.mjs 生成）
//
// 指纹匹配规则：
//   image  —— 素材 key 精确匹配（ArtSystem.draw 的 key 参数）+ 几何最近邻
//             （同一素材在代码里会被画很多次，必须靠位置区分）
//   text   —— 文本内容精确匹配（ctx.fillText / strokeText 的文本）+ 几何最近邻
//   rect   —— 几何邻近匹配（代码计算矩形 vs 覆盖条目里的 c 字段）
//
// 图标尺寸约定：
//   Ardot 侧统一用素材原始像素（不缩放素材），因此 Ardot 节点尺寸往往大于
//   代码的绘制尺寸。覆盖数据里的 s 字段记录了「Ardot 尺寸 ÷ 代码尺寸」的比例，
//   回写代码时尺寸要除以它还原 —— 否则被放大的图标会遮挡文字。
//
// 设计铁律：
//   1. 未命中覆盖时一律原样透传，绝不改变现有表现。
//   2. 任何异常都静默降级为原样绘制，绝不抛错、绝不改变游戏状态。
//   3. 只改几何（x/y/w/h），不改颜色、字号、层级等其它属性。
import { ARDOT_OVERRIDES, ARDOT_META } from './ArdotLayoutData.js';

/** 几何匹配容差（逻辑像素） */
const GEO_TOL = 1.5;

class ArdotLayoutClass {
  constructor() {
    /** 是否启用覆盖。默认关闭，需显式开启（避免影响线上表现） */
    this.enabled = false;
    /** 当前界面 key（如 'lobby'），由外部在切换界面时设置 */
    this.screen = null;
    this._index = new Map();      // screen -> { byArt, byText, rects }
    this._stats = { hits: 0, misses: 0, skipped: 0 };
    this._build();
  }

  /** 建立按界面的查找索引 */
  _build() {
    this._index.clear();
    for (const [screen, items] of Object.entries(ARDOT_OVERRIDES || {})) {
      const byArt = new Map();     // artKey -> item[]（同一素材可对应多处绘制）
      const byText = new Map();    // text   -> item[]
      const rects = [];            // 几何匹配候选
      for (const it of items) {
        if (it.k === 'image' && it.a) {
          if (!byArt.has(it.a)) byArt.set(it.a, []);
          byArt.get(it.a).push(it);
        } else if (it.k === 'text' && it.t != null) {
          if (!byText.has(it.t)) byText.set(it.t, []);
          byText.get(it.t).push(it);
        } else {
          rects.push(it);
        }
      }
      this._index.set(screen, { byArt, byText, rects });
    }
  }

  /** 元信息（逻辑分辨率、DPR、文字框约定） */
  get meta() { return ARDOT_META; }

  /** 命中统计 */
  stats() { return { enabled: this.enabled, screen: this.screen, ...this._stats }; }

  /** 重置统计 */
  resetStats() { this._stats = { hits: 0, misses: 0, skipped: 0 }; }

  /** 切换当前界面 */
  setScreen(key) { this.screen = key; }

  /** 开关覆盖 */
  setEnabled(on) { this.enabled = !!on; }

  _cur() {
    if (!this.enabled || !this.screen) return null;
    return this._index.get(this.screen) || null;
  }

  /**
   * 查询图片覆盖。
   *
   * 同一素材在代码里常被画很多次（如货币图标在列表里逐行出现），
   * 因此必须按「代码绘制矩形」做几何最近邻，不能只按 artKey 取第一条。
   *
   * 尺寸还原：Ardot 侧统一用素材原始像素，比代码绘制尺寸大。
   * 覆盖数据里的 s = [scaleW, scaleH] 记录了这个比例，
   * 这里把 Ardot 尺寸除以它还原成代码尺寸，避免图标被放大后遮挡文字。
   *
   * @param {string} artKey 素材 key
   * @param {number} [x] 代码绘制的 X（逻辑坐标）
   * @param {number} [y] 代码绘制的 Y（逻辑坐标）
   * @param {number} [w] 代码绘制的宽（逻辑坐标）
   * @param {number} [h] 代码绘制的高（逻辑坐标）
   * @returns {{x:number,y:number,w:number,h:number}|null}
   */
  art(artKey, x, y, w, h) {
    const idx = this._cur();
    if (!idx) return null;
    const list = idx.byArt.get(artKey);
    if (!list || !list.length) { this._stats.misses++; return null; }

    // 只有一个候选时直接命中（无需几何区分）
    let best = list[0];
    if (list.length > 1) {
      const hasGeo = Number.isFinite(x) && Number.isFinite(y);
      if (!hasGeo) { this._stats.misses++; return null; }
      let bestD = Infinity;
      for (const it of list) {
        const c = it.c;
        let d = Math.abs(c[0] - x) + Math.abs(c[1] - y);
        if (c[2] != null && Number.isFinite(w)) d += Math.abs(c[2] - w);
        if (c[3] != null && Number.isFinite(h)) d += Math.abs(c[3] - h);
        if (d < bestD) { best = it; bestD = d; }
      }
      if (bestD > GEO_TOL * 8) { this._stats.misses++; return null; }
    }

    this._stats.hits++;
    const [ax, ay, aw, ah] = best.v;
    // 按同比放大比例还原代码侧尺寸
    const sw = best.s && best.s[0] > 0 ? best.s[0] : 1;
    const sh = best.s && best.s[1] > 0 ? best.s[1] : 1;
    return { x: ax, y: ay, w: aw / sw, h: ah / sh };
  }

  /**
   * 查询文字覆盖。
   * @param {string} text 文本内容
   * @param {number} x 代码绘制的锚点 X（逻辑坐标）
   * @param {number} y 代码绘制的框顶 Y（逻辑坐标，已按 baseline 换算）
   * @returns {{x:number,y:number}|null}
   */
  text(text, x, y) {
    const idx = this._cur();
    if (!idx) return null;
    const list = idx.byText.get(text);
    if (!list || !list.length) { this._stats.misses++; return null; }
    // 多个同文本条目时，取几何最接近的
    let best = null, bestD = Infinity;
    for (const it of list) {
      const d = Math.abs(it.c[0] - x) + Math.abs(it.c[1] - y);
      if (d < bestD) { best = it; bestD = d; }
    }
    if (!best || bestD > GEO_TOL * 4) { this._stats.misses++; return null; }
    this._stats.hits++;
    return { x: best.v[0], y: best.v[1] };
  }

  /**
   * 查询矩形覆盖（按几何邻近）。
   * @returns {{x:number,y:number,w:number,h:number}|null}
   */
  rect(x, y, w, h) {
    const idx = this._cur();
    if (!idx) return null;
    let best = null, bestD = Infinity;
    for (const it of idx.rects) {
      const c = it.c;
      if (c[2] == null || c[3] == null) continue;
      const d = Math.abs(c[0] - x) + Math.abs(c[1] - y) +
                Math.abs(c[2] - w) + Math.abs(c[3] - h);
      if (d < bestD) { best = it; bestD = d; }
    }
    if (!best || bestD > GEO_TOL * 4) { this._stats.misses++; return null; }
    this._stats.hits++;
    const [nx, ny, nw, nh] = best.v;
    return { x: nx, y: ny, w: nw, h: nh };
  }

  /**
   * 包装 ctx，在绘制调用上叠加 Ardot 覆盖。
   * 只拦截 fillRect / strokeRect / fillText / strokeText，其余原样透传。
   *
   * @param {CanvasRenderingContext2D} ctx
   * @returns {CanvasRenderingContext2D} 包装后的 ctx（可直接替换使用）
   */
  wrap(ctx) {
    if (!ctx || !this.enabled) return ctx;
    const self = this;
    return new Proxy(ctx, {
      get(target, prop) {
        const v = target[prop];
        if (typeof v !== 'function') return v;

        if (prop === 'fillRect' || prop === 'strokeRect') {
          return function (x, y, w, h) {
            const o = self.rect(x, y, w, h);
            if (o) return target[prop].call(target, o.x, o.y, o.w, o.h);
            return target[prop].call(target, x, y, w, h);
          };
        }

        if (prop === 'fillText' || prop === 'strokeText') {
          return function (text, x, y) {
            // 文字覆盖存的是「框左上角」，代码传入的是绘制锚点。
            // 这里按当前 ctx.textAlign 换算成框左边缘再查询，命中后反算回锚点。
            const align = target.textAlign || 'left';
            let left = x;
            let tw = 0;
            try { tw = target.measureText(String(text)).width; } catch { tw = 0; }
            if (align === 'center') left = x - tw / 2;
            else if (align === 'right' || align === 'end') left = x - tw;

            const o = self.text(String(text), left, y);
            if (o) {
              let nx = o.x;
              if (align === 'center') nx = o.x + tw / 2;
              else if (align === 'right' || align === 'end') nx = o.x + tw;
              return target[prop].call(target, text, nx, o.y);
            }
            return target[prop].call(target, text, x, y);
          };
        }

        return v.bind(target);
      },
    });
  }
}

export const ArdotLayout = new ArdotLayoutClass();
export default ArdotLayout;
