// tools/ardot-sync/harness.mjs
// 无头运行环境：让 src/ 下的渲染代码在 Node 里真实执行。
// 只做三件事：注入浏览器全局 stub、初始化配置、导出可录制 ctx 的工厂。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const noop = () => {};

/** 注入浏览器全局 stub（与 tests/ 下既有脚手架同源） */
export function installGlobals({ width = 430, height = 932 } = {}) {
  const canvasStub = {
    width, height, style: {},
    getContext: () => null,
    addEventListener: noop, removeEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  };
  global.document = {
    getElementById: () => canvasStub,
    addEventListener: noop, removeEventListener: noop,
    createElement: () => canvasStub,
    body: { appendChild: noop, removeChild: noop },
    hidden: false,
  };
  global.window = {
    innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    addEventListener: noop, removeEventListener: noop,
    requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
    AudioContext: class {},
    location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
  };
  global.requestAnimationFrame = () => 0;
  global.localStorage = {
    _d: {},
    getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
  };
  Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-ardot-sync' }, configurable: true });
  global.performance = { now: () => Date.now() };
  global.alert = noop;
  global.Audio = class {
    constructor() { this.volume = 1; }
    play() { return Promise.resolve(); }
    pause() {}
    addEventListener() {}
  };
  global.fetch = async (p) => {
    const file = path.join(ROOT, String(p).replace('../', ''));
    if (!fs.existsSync(file)) {
      return { ok: false, status: 404, json: async () => { throw new Error('404 ' + p); } };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, 'utf-8')) };
  };
  return { canvasStub };
}

/**
 * 录制型 ctx：把每一次绘制调用落成结构化记录。
 * 记录项：rect（fillRect/strokeRect/路径包围盒）、text（fillText/strokeText）、
 * image（drawImage）、art（ArtSystem.draw 拦截）、以及当时的样式快照。
 */
export function makeRecordingCtx({ width = 430, height = 932, measure = null } = {}) {
  const ops = [];
  const stack = [];
  let state = {
    fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1,
    globalAlpha: 1, font: '10px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic',
    shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
  };
  let tx = 0, ty = 0, sx = 1, sy = 1;
  let box = null;
  let pathOps = 0;

  const grow = (x, y) => {
    const ax = x * sx + tx, ay = y * sy + ty;
    if (!box) box = { x0: ax, y0: ay, x1: ax, y1: ay };
    else {
      box.x0 = Math.min(box.x0, ax); box.y0 = Math.min(box.y0, ay);
      box.x1 = Math.max(box.x1, ax); box.y1 = Math.max(box.y1, ay);
    }
  };
  const snap = () => ({ ...state });
  const push = (rec) => { ops.push(rec); return rec; };
  const boxRect = () => box && {
    x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0,
  };

  const ctx = {
    canvas: { width, height },
    __ops: ops,
    __state: () => snap(),
    __reset: () => { ops.length = 0; },

    // ---- 状态 ----
    save() { stack.push({ state: { ...state }, tx, ty, sx, sy }); },
    restore() {
      const s = stack.pop();
      if (s) { state = s.state; tx = s.tx; ty = s.ty; sx = s.sx; sy = s.sy; }
    },
    translate(x, y) { tx += x * sx; ty += y * sy; },
    scale(x, y) { sx *= x; sy *= y; },
    rotate() {},
    setTransform() {}, resetTransform() { tx = 0; ty = 0; sx = 1; sy = 1; },
    transform() {},

    // ---- 路径 ----
    beginPath() { box = null; pathOps = 0; },
    closePath() {},
    moveTo(x, y) { grow(x, y); pathOps++; },
    lineTo(x, y) { grow(x, y); pathOps++; },
    quadraticCurveTo(cx, cy, x, y) { grow(cx, cy); grow(x, y); pathOps++; },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { grow(c1x, c1y); grow(c2x, c2y); grow(x, y); pathOps++; },
    arc(cx, cy, r) { grow(cx - r, cy - r); grow(cx + r, cy + r); pathOps++; },
    arcTo(x1, y1, x2, y2) { grow(x1, y1); grow(x2, y2); pathOps++; },
    ellipse(cx, cy, rx, ry) { grow(cx - rx, cy - ry); grow(cx + rx, cy + ry); pathOps++; },
    rect(x, y, w, h) { grow(x, y); grow(x + w, y + h); pathOps++; },
    roundRect(x, y, w, h) { grow(x, y); grow(x + w, y + h); pathOps++; },
    fill() {
      const r = boxRect();
      if (r && pathOps) push({ op: 'pathFill', ...r, style: snap() });
    },
    stroke() {
      const r = boxRect();
      if (r && pathOps) push({ op: 'pathStroke', ...r, style: snap() });
    },
    clip() {},

    // ---- 矩形 ----
    fillRect(x, y, w, h) {
      push({
        op: 'fillRect',
        x: x * sx + tx, y: y * sy + ty, w: w * sx, h: h * sy,
        style: snap(),
      });
    },
    strokeRect(x, y, w, h) {
      push({
        op: 'strokeRect',
        x: x * sx + tx, y: y * sy + ty, w: w * sx, h: h * sy,
        style: snap(),
      });
    },
    clearRect() {},

    // ---- 文字 ----
    fillText(text, x, y) {
      push({ op: 'fillText', text: String(text), x: x * sx + tx, y: y * sy + ty, style: snap() });
    },
    strokeText(text, x, y) {
      push({ op: 'strokeText', text: String(text), x: x * sx + tx, y: y * sy + ty, style: snap() });
    },
    measureText(text) {
      if (measure) return measure(String(text), state.font);
      const m = /(\d+(?:\.\d+)?)px/.exec(state.font || '');
      const size = m ? parseFloat(m[1]) : 10;
      let w = 0;
      for (const ch of String(text)) {
        const c = ch.codePointAt(0);
        // CJK / 全角按 1em，其余按 0.55em 估算
        w += (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef) ? size : size * 0.55;
      }
      return { width: w };
    },

    // ---- 图片 ----
    drawImage(img, ...rest) {
      if (rest.length >= 4) {
        const [x, y, w, h] = rest.slice(-4);
        push({
          op: 'drawImage',
          x: x * sx + tx, y: y * sy + ty, w: w * sx, h: h * sy,
          src: img && img.__key ? img.__key : null,
          style: snap(),
        });
      } else if (rest.length >= 2) {
        const [x, y] = rest.slice(-2);
        push({
          op: 'drawImage',
          x: x * sx + tx, y: y * sy + ty,
          w: img && img.width ? img.width : 0,
          h: img && img.height ? img.height : 0,
          src: img && img.__key ? img.__key : null,
          style: snap(),
        });
      }
    },

    // ---- 渐变 ----
    createLinearGradient() { return { __grad: 'linear', addColorStop() {} }; },
    createRadialGradient() { return { __grad: 'radial', addColorStop() {} }; },
    createPattern() { return { __grad: 'pattern' }; },

    setLineDash() {}, getLineDash: () => [],
    drawFocusIfNeeded() {},
  };

  // 样式属性走 setter，保证快照拿到最新值
  const STYLE_KEYS = new Set([
    'fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'font',
    'textAlign', 'textBaseline', 'shadowColor', 'shadowBlur',
    'shadowOffsetX', 'shadowOffsetY', 'lineCap', 'lineJoin', 'miterLimit',
    'globalCompositeOperation', 'imageSmoothingEnabled', 'filter',
  ]);
  return new Proxy(ctx, {
    get(t, p) {
      if (p in t) return t[p];
      if (STYLE_KEYS.has(p)) return state[p];
      return undefined;
    },
    set(t, p, v) {
      if (STYLE_KEYS.has(p)) { state[p] = v; return true; }
      t[p] = v;
      return true;
    },
  });
}

/** 初始化配置并返回渲染所需模块 */
export async function loadModules() {
  const { default: ConfigLoader, syncConfigToStatics } = await import('../../src/config.js');
  await ConfigLoader.init();
  syncConfigToStatics();
  const { RenderSystem } = await import('../../src/system/RenderSystem.js');
  const { ArtSystem } = await import('../../src/system/ArtSystem.js');
  const Layout = await import('../../src/system/Layout.js');
  const ArtManifest = await import('../../src/system/ArtManifest.js');
  const ArtLayer = await import('../../src/system/ArtLayer.js');
  const DeploymentSystem = (await import('../../src/meta/DeploymentSystem.js')).default;
  const { SynergySystem } = await import('../../src/system/SynergySystem.js');
  return {
    ConfigLoader, RenderSystem, ArtSystem, Layout, ArtManifest, ArtLayer,
    DeploymentSystem, SynergySystem,
  };
}
