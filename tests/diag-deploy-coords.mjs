// 诊断：真实驱动 Game 渲染布阵页，dump 关键元素的实际绘制坐标
// 对比 Ardot spec 设计坐标 /3，判断安全区映射是否正确
const noop = () => {};
const REC = [];
let curTransform = { tx: 0, ty: 0 };
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    if (p === 'measureText') return () => ({ width: 50 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    if (p === 'getImageData') return () => ({ data: [] });
    if (p === 'createPattern') return () => ({});
    if (p === 'save') return () => { REC.push({ op: 'save', ty: curTransform.ty }); };
    if (p === 'restore') return () => { REC.push({ op: 'restore', ty: curTransform.ty }); };
    if (p === 'translate') return (x, y) => { curTransform.ty += y; REC.push({ op: 'translate', x, y, ty: curTransform.ty }); };
    if (p === 'setTransform') return (a,b,c,d,e,f) => { curTransform = { tx: e, ty: f }; };
    if (p === 'getTransform') return () => ({ a:1,b:0,c:0,d:1,e:curTransform.tx,f:curTransform.ty });
    if (p === 'fillText' || p === 'strokeText') return (txt, x, y) => REC.push({ op: 'text', txt: String(txt).slice(0,10), y: +(y + curTransform.ty).toFixed(1), raw: y });
    return () => undefined;
  },
  set: () => true,
});
const canvasStub = {
  width: 430, height: 932, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 430, height: 932 }),
};
global.document = {
  getElementById: () => canvasStub, addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub, body: { appendChild: noop, removeChild: noop }, hidden: false,
};
const W = 430, H_PHYS = 932;
const SAFE_TOP = Number(process.argv[2] || 0);
global.window = {
  innerWidth: W, innerHeight: H_PHYS, devicePixelRatio: 1,
  addEventListener: noop, removeEventListener: noop,
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
  cancelAnimationFrame: clearTimeout,
  AudioContext: class {}, location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
};
global.requestAnimationFrame = window.requestAnimationFrame;
global.localStorage = { _d:{}, getItem(k){return this._d[k]??null}, setItem(k,v){this._d[k]=String(v)}, removeItem(k){delete this._d[k]} };
Object.defineProperty(global, 'navigator', { value: { userAgent:'node-test' }, configurable:true });
global.performance = { now: () => Date.now() };
global.alert = noop;
global.Audio = class { play(){} pause(){} };
global.wx = {
  createCanvas: () => canvasStub,
  getWindowInfo: () => ({ screenWidth: W, screenHeight: H_PHYS, pixelRatio: 1, safeArea: { top: SAFE_TOP, bottom: 0, left:0,right:0, width:W, height:H_PHYS-SAFE_TOP } }),
  getSystemInfoSync: () => ({ screenWidth: W, screenHeight: H_PHYS, pixelRatio: 1, platform: 'devtools' }),
  setStorageSync:(k,v)=>global.localStorage.setItem(k,JSON.stringify(v)),
  getStorageSync:(k)=>{const d=global.localStorage.getItem(k);return d?JSON.parse(d):null},
  vibrateShort:noop,vibrateLong:noop,showToast:noop,shareAppMessage:noop,onShareAppMessage:noop,showShareMenu:noop,
  createInnerAudioContext:()=>({play:noop,pause:noop,stop:noop,destroy:noop,seek:noop,onPlay:noop,onPause:noop,onStop:noop,onEnded:noop,onError:noop,src:'',volume:1}),
};
global.fetch = async () => ({ ok:true, status:200, json: async () => ({}) });
global.require = (await import('node:module')).createRequire(new URL('../src/data/ConfigLoader.js', import.meta.url));

const { Game } = await import('../src/game/Game.js');
const { reset, get, save } = await import('../src/meta/ProfileManager.js');
reset(); const prof = get(); prof.totalGames = 5; prof.tutorialStep = -1; save();

const game = new Game(canvasStub, ctxProxy, W, H_PHYS);
await game.start();
game.applySafeArea({ top: SAFE_TOP, bottom: 0, left:0,right:0 }, H_PHYS);
game.screenState = 'deploy_select';
REC.length = 0; curTransform = { tx:0, ty:0 };
game.render(0.016);

console.log(`\n=== SAFE_TOP=${SAFE_TOP}  screenHeight=${game.screenHeight}  safeAreaTop=${game.safeAreaTop} ===`);
const want = ['兵种图鉴','已拥有','商店','招募','大厅','布阵','科技'];
for (const w of want) {
  const hits = REC.filter(r => r.op === 'text' && r.txt.includes(w));
  if (!hits.length) { console.log(`  "${w}" 未绘制`); continue; }
  console.log(`  "${w}" y=${hits[0].y} (raw=${hits[0].raw.toFixed(1)}, ty累计=${(hits[0].y-hits[0].raw).toFixed(1)})`);
}
const transl = REC.filter(r=>r.op==='translate');
console.log('  translate 调用:', transl.slice(0,5).map(t=>`(${t.x},${t.y})`).join(' '));
process.exit(0);
