/**
 * 字体资源层（FontSystem）
 *
 * 职责：加载 assets/fonts/ 下的真实 .ttf 占位字体，供渲染层在标题 / 数值处使用。
 *
 * 三环境行为：
 *  - 微信小游戏：wx.loadFont('fonts/title.ttf') → 返回字体族名
 *  - 浏览器预览：FontFace API 加载 '../fonts/title.ttf'（相对 preview/index.html）
 *  - Node 测试：无 wx / document → 静默降级，families 为空，渲染层继续用 sans-serif
 *
 * 【2026-11-21 分包铁律】字体放在主包根目录 fonts/，绝不能放 assets/ 分包内。
 * 微信小游戏有分包资源隔离：主包代码 wx.loadFont('assets/...') 走主包 HTTP 服务，
 * 分包文件不在该服务上 → 404（实测 GET /assets/fonts/title.ttf net::ERR_ABORTED 404）。
 * 首屏就要用的字体必须在主包，分包只放异步加载的图片/音频。
 *
 * 设计铁律：字体只影响「文字外观」，不改任何 Layout / 命中几何；
 *          加载失败、环境不支持一律静默降级，绝不抛错、绝不改变游戏状态。
 *          正式字体同名覆盖主包 fonts/*.ttf 即可，无需改代码。
 */
const FONT_FAMILY = 'SourceHanSansSC';

class FontSystemClass {
  constructor() {
    /** @type {Object<string,string>} key -> 已成功加载的字体族名 */
    this.families = {};
    /** @type {Object<string,string>} 已尝试加载的字体族名（含失败，避免重复尝试） */
    this._attempted = {};
    this._env = this._detectEnv();
  }

  _detectEnv() {
    const hasWxGlobal = typeof wx !== 'undefined' && !!wx;
    if (hasWxGlobal && wx.__tkBrowser === true) return 'browser';
    if (typeof window !== 'undefined' && typeof document !== 'undefined') return 'browser';
    if (hasWxGlobal && typeof wx.loadFont === 'function') return 'wx';
    return 'node';
  }

  get available() { return this._env !== 'node'; }
  get env() { return this._env; }

  /**
   * 按 key 取字体族名；未加载 / 失败时返回 ''（调用方应回退系统字体）
   * @param {'title'|'number'} key
   */
  family(key) { return this.families[key] || ''; }

  /** 供 canvas ctx.font 使用：返回思源黑体族名，未加载则回退 sans-serif */
  font(size, weight, key) {
    const fam = this.family(key) || FONT_FAMILY;
    const w = weight ? weight + ' ' : '';
    return `${w}${size}px "${fam}", sans-serif`;
  }

  /**
   * 加载字体族。返回已成功加载的族名映射。
   * @param {{title?:string, number?:string}} paths 相对游戏根的路径
   * @param {{enabled?:boolean}} opts
   */
  load(paths = {}, opts = {}) {
    if (opts.enabled === false || !this.available) return this.families;
    const specs = [
      ['title', paths.title || 'fonts/title.ttf', FONT_FAMILY],
      ['number', paths.number || 'fonts/number.ttf', FONT_FAMILY],
    ];
    for (const [key, path, fallbackFamily] of specs) {
      if (this._attempted[key]) continue;
      this._attempted[key] = fallbackFamily;
      try {
        if (this._env === 'wx') {
          // 微信小游戏：loadFont 返回字体族名（通常与文件名或 font-family 一致）
          const fam = wx.loadFont(path);
          if (fam) this.families[key] = String(fam);
        } else if (this._env === 'browser' && typeof FontFace === 'function') {
          const url = '../' + path;   // 相对 preview/index.html
          const ff = new FontFace(fallbackFamily, `url("${url}")`);
          ff.load().then((loaded) => {
            if (typeof document !== 'undefined' && document.fonts) {
              document.fonts.add(loaded);
            }
            this.families[key] = fallbackFamily;
          }).catch(() => { /* 静默降级 */ });
        }
      } catch (e) { /* 静默降级：字体从不影响可玩性 */ }
    }
    return this.families;
  }

  /** 诊断快照 */
  stats() {
    return { env: this._env, available: this.available,
      families: { ...this.families }, attempted: { ...this._attempted } };
  }
}

export const FontSystem = new FontSystemClass();

/**
 * 给真实 Canvas 上下文注入全局字体：源码里统一写 sans-serif，
 * 这里在 setter 层把它替换为思源黑体，失败时浏览器/微信自动回退系统字体。
 * 不改任何源码字面量，因此「守护字号几何」的静态测试断言完全不受影响。
 * Node 测试环境传入的 mock ctx 无原生 font descriptor，安全跳过。
 */
export function installCanvasFont(ctx, family = FONT_FAMILY) {
  if (!ctx) return false;
  let desc = null;
  let proto = ctx;
  while (proto && !desc) {
    desc = Object.getOwnPropertyDescriptor(proto, 'font');
    proto = Object.getPrototypeOf(proto);
  }
  if (!desc || typeof desc.set !== 'function') return false;
  const nativeSet = desc.set;
  const nativeGet = typeof desc.get === 'function' ? desc.get : function () { return this.__font || ''; };
  try {
    Object.defineProperty(ctx, 'font', {
      configurable: true,
      enumerable: true,
      get() { return nativeGet.call(this); },
      set(value) {
        const v = typeof value === 'string'
          ? value.replace(/sans-serif/g, `"${family}", sans-serif`) : value;
        this.__font = v;
        nativeSet.call(this, v);
      },
    });
    return true;
  } catch (e) {
    return false;
  }
}
export default FontSystem;
