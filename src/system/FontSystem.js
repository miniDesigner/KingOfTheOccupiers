/**
 * 字体资源层（FontSystem）
 *
 * 职责：加载 assets/fonts/ 下的真实 .ttf 占位字体，供渲染层在标题 / 数值处使用。
 *
 * 三环境行为：
 *  - 微信小游戏：wx.loadFont('fonts/title.ttf') → 返回字体族名
 *  - 浏览器预览：FontFace API 加载 '../fonts/title.ttf'（相对 preview/index.html）
 *  - Node 测试：无 wx / document → 静默降级，families 为空，渲染层字形交由 Canvas 回退默认字体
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

  /** 供 canvas ctx.font 使用：返回思源黑体族名（加载失败由 Canvas 自行回退默认字体） */
  font(size, weight, key) {
    const fam = this.family(key) || FONT_FAMILY;
    const w = weight ? weight + ' ' : '';
    return `${w}${size}px "${fam}"`;
  }

  /**
   * 加载字体族。返回已成功加载的族名映射。
   * @param {{title?:string, number?:string}} paths 相对游戏根的路径
   * @param {{enabled?:boolean}} opts
   */
  load(paths = {}, opts = {}) {
    if (opts.enabled === false || !this.available) return this.families;
    // 2026-12-10 主包瘦身：title.ttf 与 number.ttf 原为同一文件（MD5 相同）、同一族名，
    // 数字并非独立字形字体。删除重复的 number.ttf，两个 key 共用 fonts/title.ttf，省 546KB。
    // 将来若引入真正的等宽/表格数字字体，把独立 ttf 放回主包并改回 number 路径即可。
    const specs = [
      ['title', paths.title || 'fonts/title.ttf', FONT_FAMILY],
      ['number', paths.number || 'fonts/title.ttf', FONT_FAMILY],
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

// 2026-12-08：源码所有 ctx.font 字面量已直接使用 "SourceHanSansSC"，
// 不再需要 Canvas setter 注入层；字体加载失败时由 Canvas 自行回退默认字体。
export default FontSystem;
