/**
 * 字体资源层（FontSystem）
 *
 * 职责：加载主包 fonts/title.ttf（族名 SourceHanSansSC，思源黑体项目字符子集），
 *       供渲染层全部文字使用；title / number 两个 key 共用这同一份 .ttf 文件。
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

/**
 * 把 ctx.font 字符串里的规范族名替换为「实际加载成功的族名」。
 * 纯函数，便于跨端字体排查测试。
 *   - 真机 / IDE：wx.loadFont 返回 SourceHanSansSC（=规范名）→ 原样返回，零回归。
 *   - 微信 PC 客户端：wx.loadFont 返回 CustomFont1（≠规范名）→ 替换，避免回退系统字体。
 *   - 未加载（realFamily 为空）：原样返回，加载前的 loading 页用系统字体不受影响。
 * @param {string} fontStr ctx.font 值，如 'bold 12px "SourceHanSansSC"'
 * @param {string} realFamily wx.loadFont 实际返回的族名
 * @param {string} canonical 规范族名（源码字面量用的名字）
 */
export function resolveFontAlias(fontStr, realFamily, canonical = FONT_FAMILY) {
  if (typeof fontStr !== 'string') return fontStr;
  if (!realFamily || realFamily === canonical) return fontStr;
  return fontStr.split(canonical).join(realFamily);
}

class FontSystemClass {
  constructor() {
    /** @type {Object<string,string>} key -> 已成功加载的字体族名 */
    this.families = {};
    /** @type {Object<string,string>} 已尝试加载的字体族名（含失败，避免重复尝试） */
    this._attempted = {};
    /** @type {Object<string,object>} 加载诊断：key -> {env, path, family, ok, note}（跨环境排查字体问题用） */
    this._diagnostics = {};
    this._env = this._detectEnv();
  }

  _detectEnv() {
    const hasWxGlobal = typeof wx !== 'undefined' && !!wx;
    // 浏览器预览 shim：wx-shim.js 注入 wx.__tkBrowser=true，字体走 FontFace（相对 preview/index.html）。
    if (hasWxGlobal && wx.__tkBrowser === true) return 'browser';
    // 微信环境（真机 + PC 开发者工具）：有 wx 且有 loadFont 即视为 wx，字体走 wx.loadFont('fonts/title.ttf')。
    // 【2026-12-19 修复】PC 微信开发者工具模拟器里 wx 与 window/document 并存，
    //   旧逻辑把 window/document 判断放在前面 → PC 工具被误判为 browser →
    //   走 FontFace 加载 '../fonts/title.ttf'（相对 preview/index.html，工具里 404）→
    //   静默回退系统字体 → PC 端字体与真机不一致。真机无 window，一直走 wx 分支故正常。
    //   必须把 wx.loadFont 判断提前到 window/document 之前。
    if (hasWxGlobal && typeof wx.loadFont === 'function') return 'wx';
    if (typeof window !== 'undefined' && typeof document !== 'undefined') return 'browser';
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
          const ok = !!fam;
          if (ok) this.families[key] = String(fam);
          // 【2026-12-19】记录各平台 wx.loadFont 实际返回族名，便于排查跨端字体不一致：
          //   不同平台可能读取字体不同 nameID（nameID 1/4/6），返回带空格/连字符的族名，
          //   导致渲染层硬编码的 "SourceHanSansSC" 命中不了。fonts/title.ttf 已统一所有族名为
          //   单一单词 SourceHanSansSC，此处诊断用于验证各端返回值是否一致。
          this._diagnostics[key] = { env: 'wx', path, family: ok ? String(fam) : '', ok,
            note: ok ? '' : 'wx.loadFont 返回空（字体加载失败，回退系统字体）' };
        } else if (this._env === 'browser' && typeof FontFace === 'function') {
          const url = '../' + path;   // 相对 preview/index.html
          const ff = new FontFace(fallbackFamily, `url("${url}")`);
          ff.load().then((loaded) => {
            if (typeof document !== 'undefined' && document.fonts) {
              document.fonts.add(loaded);
            }
            this.families[key] = fallbackFamily;
            this._diagnostics[key] = { env: 'browser', path: url, family: fallbackFamily, ok: true, note: '' };
          }).catch((e) => {
            this._diagnostics[key] = { env: 'browser', path: url, family: '', ok: false,
              note: 'FontFace 加载失败：' + String(e && e.message || e) };
          });
        }
      } catch (e) {
        // 静默降级：字体从不影响可玩性；但记录诊断便于排查
        this._diagnostics[key] = { env: this._env, path, family: '', ok: false,
          note: '抛异常：' + String(e && e.message || e) };
      }
    }
    return this.families;
  }

  /** 诊断快照（含各平台加载结果，跨端字体排查用） */
  stats() {
    return { env: this._env, available: this.available,
      families: { ...this.families }, attempted: { ...this._attempted },
      diagnostics: JSON.parse(JSON.stringify(this._diagnostics)) };
  }

  /**
   * 【临时调试】打印字体诊断快照，供跨端排查（真机 / IDE / 微信 PC 客户端）。
   *   - 所有环境：console.log 完整 JSON（IDE 调试器 / 真机远程调试可见）
   *   - 微信环境：额外 wx.showModal 弹窗（微信 PC 客户端无 console，只能看弹窗）
   * 默认不自动调用；由 Game.js 的 FONT_DEBUG 常量控制。排查完把常量改回 false 即可。
   * 返回 stats 快照，便于在调试器里手动 `FontSystem.debugDump()` 查看。
   */
  debugDump() {
    const s = this.stats();
    // 通道 1：控制台（IDE / 真机远程调试 / 浏览器 DevTools）
    if (typeof console !== 'undefined' && typeof console.log === 'function') {
      console.log('[FontSystem DIAG]', JSON.stringify(s));
    }
    // 通道 2：微信弹窗（微信 PC 客户端无 console，必须弹窗才可见）
    if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
      const d = s.diagnostics || {};
      const brief = (k) => {
        const v = d[k];
        if (!v) return `${k}: 未尝试加载`;
        return `${k}: ${v.ok ? 'OK' : 'FAIL'} family=${v.family || '(空)'}${v.note ? ' | ' + v.note : ''}`;
      };
      try {
        wx.showModal({
          title: `字体诊断 env=${s.env} available=${s.available}`,
          content: `${brief('title')}\n${brief('number')}`,
          showCancel: false,
          confirmText: '知道了',
        });
      } catch (e) { /* 弹窗失败不影响游戏 */ }
    }
    return s;
  }

  /**
   * 【2026-12-19 微信 PC 端字体修复】给 ctx 的 font 属性装一层族名别名。
   *
   * 背景：源码 243 处 ctx.font 字面量硬编码 "SourceHanSansSC"，但微信 PC 客户端
   *   wx.loadFont 返回族名 "CustomFont1"（≠规范名）→ Canvas 找不到 "SourceHanSansSC"
   *   → 回退系统字体。真机 / IDE 返回的恰好是规范名，故此前未暴露。
   * 做法：拦截 ctx.font 写入，把字面量里的规范族名替换为当前实际加载族名
   *   （实时读 families，加载前为空则原样写）。一处接入，所有硬编码自动生效。
   *
   * 防御：沿原型链找 font 的原始 descriptor 并代理其 setter；找不到 setter、
   *   或 defineProperty 抛错时静默放弃（真机本就返回规范名，不装别名也无影响）。
   * @param {CanvasRenderingContext2D} ctx
   * @returns {boolean} 是否成功安装别名层
   */
  installFontAlias(ctx) {
    if (!ctx || typeof Object.defineProperty !== 'function') return false;
    // 沿原型链找 font 的原始 descriptor（微信小游戏原生 canvas 的 font 多在原型上）
    let desc = null;
    let proto = ctx;
    while (proto) {
      desc = Object.getOwnPropertyDescriptor(proto, 'font');
      if (desc) break;
      proto = Object.getPrototypeOf(proto);
    }
    if (!desc || typeof desc.set !== 'function') return false;
    const originSet = desc.set;
    const originGet = typeof desc.get === 'function' ? desc.get : null;
    const self = this;
    try {
      Object.defineProperty(ctx, 'font', {
        configurable: true,
        enumerable: desc.enumerable,
        get() { return originGet ? originGet.call(this) : ''; },
        set(v) {
          const real = self.family('title') || self.family('number') || '';
          originSet.call(this, resolveFontAlias(v, real, FONT_FAMILY));
        },
      });
      this._aliasInstalled = true;
      return true;
    } catch (e) {
      // 原生 ctx 不允许重定义时静默降级：真机返回规范名，不装别名也正常
      return false;
    }
  }
}

export const FontSystem = new FontSystemClass();

// 2026-12-08：源码所有 ctx.font 字面量统一使用规范族名 "SourceHanSansSC"。
// 2026-12-19：微信 PC 端 wx.loadFont 返回 "CustomFont1"（≠规范名）导致回退系统字体，
//   恢复轻量别名层 installFontAlias(ctx)（见方法注释），由入口在 ctx 创建后接入。
//   字体加载失败时仍由 Canvas 自行回退默认字体，不影响可玩性。
export default FontSystem;
