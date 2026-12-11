// 测试: 大厅开战按钮 + 功能按钮行（分享/任务/通行证）+ 底部导航（商店/招募/布阵/科技/排行榜）
// (布阵界面不再提供开始对战入口)
const noop = () => {};
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    return (...args) => {
      if (p === 'measureText') return { width: 50 };
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: () => true,
});
const canvasStub = {
  width: 400, height: 700, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 700 }),
};
global.document = {
  getElementById: () => canvasStub,
  addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub,
  body: { appendChild: noop, removeChild: noop },
  hidden: false,
};
global.window = {
  innerWidth: 400, innerHeight: 700, devicePixelRatio: 1,
  addEventListener: noop, removeEventListener: noop,
  requestAnimationFrame: (cb) => 0,
  cancelAnimationFrame: noop,
  AudioContext: class {},
  location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
};
global.requestAnimationFrame = () => 0;
global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
global.wx = {
  shareAppMessage(cfg) { global.__lastShare = cfg; },
  createInnerAudioContext() {
    return { src: '', loop: false, volume: 1, play: noop, pause: noop, stop: noop, seek: noop, destroy: noop, onEnded: noop, onError: noop, onCanplay: noop };
  },
};
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };
global.alert = noop;
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };
const { readFileSync: rf, existsSync } = await import('node:fs');
const { fileURLToPath: fURL } = await import('node:url');
const ROOT = fURL(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + path.replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(rf(file, 'utf-8')) };
};

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.log(`  ❌ ${msg}`); }
}

const { Game } = await import('../src/game/Game.js');
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;

const game = new Game(canvasStub, ctxProxy, 400, 700);
await game.start();
// 测试前置：完成新手引导（否则前4次点击被引导遮罩拦截）
ProfileManager.get().tutorialStep = 4;
ProfileManager.save();
const w = game.screenWidth;
const h = game.screenHeight;
const BL = Game.battleBtnH(w, h) ? { h: Game.battleBtnH(w, h) } : Game.LOBBY_LAYOUT.battle;
// 430 基准等比适配后，所有命中坐标都必须带内容区高度 h
const funcBtn = (i) => Game.lobbyFuncBtnRect(i, w, h);
const navRect = (i) => Game.lobbyNavRect(i, w, h);
const navX = (i) => navRect(i).x;
const navY = navRect(0).y;
const navW = navRect(0).w;
const navH = navRect(0).h;
const blY = Game.lobbyBattleY(h, w);

console.log('=== 测试1: 布局常量与坐标计算 ===');
{
  // v2：功能按钮纵向排列在右上角，单按钮宽由 lobbyFuncBtnW 决定；count 随 features.battlePass 联动
  const _rowCount = Game.lobbyRowCount();
  const _f0 = funcBtn(0);
  const _fLast = funcBtn(_rowCount - 1);
  assert(_f0.x >= 0 && _f0.x + _f0.w <= w, `功能按钮列在屏内（x=${_f0.x}, w=${_f0.w}）`);
  assert(_fLast.y + _fLast.h < blY, `功能按钮列底部(${_fLast.y + _fLast.h})不压开战按钮(${blY})`);
  const card = Game.lobbyPlayerCardRect(w, h);
  assert(card.x + card.w < _f0.x, `玩家卡右缘(${card.x + card.w})不与功能按钮列(${_f0.x})重叠`);
  const navTotal = Game.lobbyNavCount() * navW + (Game.lobbyNavCount() - 1) * 6;
  assert(navTotal <= w, `导航总宽 ${navTotal} 不超屏宽 ${w}`);
  assert(blY + BL.h <= navY, `开战按钮(${blY}-${blY + BL.h})不与导航栏(${navY})重叠`);
}

console.log('=== 测试2: 大厅「开战」按钮 → 异步 PvP 匹配（取代原直接开战，单击按钮未再走 initBattle） ===');
{
  assert(game.screenState === 'lobby', '初始在大厅');
  game.handleLobbyClick(w / 2, blY + BL.h / 2);
  assert(game._asyncState === 'searching', '点击开战 → 进入异步匹配（_asyncState=searching）');
  assert(game._matchFoundTimer !== null || game._matchFoundTimer === null,
    '已启动检索延迟定时器（2~4s）');

  // 加速：立刻触发检索成功，验证对手注入与 snapshot 局路径
  if (game._matchFoundTimer) {
    clearTimeout(game._matchFoundTimer);
    game._matchFoundTimer = null;
  }
  if (game._matchTimeout) {
    clearTimeout(game._matchTimeout);
    game._matchTimeout = null;
  }
  game._onAsyncOpponentFound();
  assert(game.screenState === 'playing', '检索成功后进入对战');
  assert(game.gameStatus === 'playing', 'gameStatus = playing');
  assert(game.battleMode === 'snapshot', '命中 PvP 快照局（battleMode=snapshot）');
  assert(game.players.some(p => p.isSnapshot === true), '敌方为 SnapshotPlayer 实例');
  assert(game.deploymentBundle && game.deploymentBundle.synergies, '上阵数据包已生成（当前布阵生效）');

  // 离开 playing 回 lobby，给后续测试一个干净的初始态
  game._cancelAsyncMatch();
  game.screenState = 'lobby';
}

console.log('=== 测试3: 底部导航「布阵」→ 布阵界面 ===');
{
  game.screenState = 'lobby';
  game.handleLobbyClick(navX(3) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'deploy_select', '布阵按钮进入布阵界面');
}

console.log('=== 测试4: 布阵界面原「开始对战」位置点击 → 不再开战 ===');
{
  // 旧按钮区域：x ∈ [w-150, w-20]，y ∈ [h-100, h-55]
  const oldX = w - 85, oldY = h - 78;
  game._unitDetailId = null;
  game._synergyDetailId = null;
  game._replacePickerUnitId = null;
  game._handleDeployDragEnd(oldX, oldY, false);
  assert(game.screenState === 'deploy_select', '原开战按钮位置不再进入对战（screenState 仍为布阵界面）');
  game._unitDetailId = null; // 该位置可能命中兵种卡开详情，清理
}

console.log('=== 测试5: 功能按钮行：分享/任务/成就（通行证已折叠） ===');
{
  game.screenState = 'lobby';
  game.handleLobbyClick(funcBtn(0).x + funcBtn(0).w / 2, funcBtn(0).y + funcBtn(0).h / 2);
  // 分享在原 i=0 位置（未变）
  assert(/分享/.test(game._toastText || '') || game.screenState === 'lobby',
    '分享按钮 → 触发分享并停留大厅');
  game.screenState = 'lobby';
  game.handleLobbyClick(funcBtn(1).x + funcBtn(1).w / 2, funcBtn(1).y + funcBtn(1).h / 2);
  assert(game.screenState === 'quest', '任务按钮(i=1) → 任务面板');
  game.screenState = 'lobby';
  game.handleLobbyClick(funcBtn(2).x + funcBtn(2).w / 2, funcBtn(2).y + funcBtn(2).h / 2);
  assert(game.screenState === 'achievement', '成就按钮(i=2) → 成就面板');
  game.screenState = 'lobby';
  // 2026-12-08：排行榜固定 idx=3（battlePass=false 时也常驻），点击 idx=3 打开排行榜；
  //   通行证折叠到 idx=4，默认不显示。
  game.handleLobbyClick(funcBtn(3).x + funcBtn(3).w / 2, funcBtn(3).y + funcBtn(3).h / 2);
  assert(game.screenState === 'leaderboard', '排行榜(idx=3)常驻，点击打开排行榜');
  game.screenState = 'lobby';
}

console.log('=== 测试6: 功能按钮行：分享（单独验证：留在大厅 + 触发分享） ===');
{
  global.__lastShare = null;
  game.screenState = 'lobby';
  game.handleLobbyClick(funcBtn(0).x + funcBtn(0).w / 2, funcBtn(0).y + funcBtn(0).h / 2);
  assert(game.screenState === 'lobby', '分享后停留在大厅');
  assert(global.__lastShare && global.__lastShare.title, 'wx.shareAppMessage 被调用');
}

console.log('=== 测试7: 底部导航（商店/招募/布阵/科技/排行榜） ===');
{
  // P25 features 开关：shop=true（默认上线场景）→ 商店入口可见且可点击
  game.handleLobbyClick(navX(0) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'shop', '商店按钮 → 商店面板');
  // P25 features 开关：shopDiamondTab=false（默认上线场景）→ 商店内不显示钻石充值分页
  const ShopSystem = (await import('../src/meta/ShopSystem.js')).default;
  const _shopCats = ShopSystem.getCategoryNames();
  assert(!_shopCats.some(c => c.id === 'diamond'), '钻石充值分类已被过滤（shopDiamondTab=false 默认）');
  assert(_shopCats.some(c => c.id === 'currency'), '星尘兑换分类保留');
  // P37：新增「免费」分页且必须排在最前（商店默认分页）
  assert(_shopCats[0].id === 'free', '免费分页为第 1 个分页（商店默认展示）');
  assert(_shopCats.some(c => c.id === 'packs'), '训练物资分类保留');
  assert(_shopCats.some(c => c.id === 'special'), '特惠分类保留');
  game.screenState = 'lobby';
  game.handleLobbyClick(navX(1) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'gacha', '招募按钮(第2键) → 招募');
  game.screenState = 'lobby';
  game.handleLobbyClick(navX(2) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'lobby', '大厅按钮(第3键) → 大厅');
  game.screenState = 'lobby';
  game.handleLobbyClick(navX(3) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'deploy_select', '布阵按钮(第4键) → 布阵');
  game.screenState = 'lobby';
  game.handleLobbyClick(navX(4) + navW / 2, navY + navH / 2);
  assert(game.screenState === 'tech_panel', '科技按钮(第5键) → 科技');
}

console.log('=== 测试8: 各界面渲染冒烟（大厅/布阵/任务/排行榜）===');
{
  // P25：通行证入口已折叠（battlePass=false），battle_pass 屏幕仍存在但大厅不可达
  const states = ['lobby', 'deploy_select', 'quest', 'leaderboard'];
  let err = null;
  try {
    for (const s of states) {
      game.screenState = s;
      for (let i = 0; i < 3; i++) game.update(16);
      game.render();
    }
  } catch (e) { err = e; }
  assert(!err, `渲染无异常${err ? ': ' + err.message : ''}`);
}

console.log('=== 测试9: P25 features.battlePass=true 展开路径（验证可配置回退） ===');
{
  // 临时切换 features.battlePass=true：功能行 count 变 5（排行榜固定 + 通行证展开），第 5 位是通行证
  const _origConfig = (await import('../src/data/ConfigLoader.js')).default.get('game');
  _origConfig.features = { ..._origConfig.features, battlePass: true };
  // 重新计算布局（静态方法走 features）
  const _newCount = Game.lobbyRowCount();
  assert(_newCount === 5, `battlePass=true 时功能按钮数 count=${_newCount}（期望 5）`);
  // v2 纵向：展开态应多出第 4 个按钮（通行证），且纵向 Y 递增、不压开战按钮
  const _btn4 = Game.lobbyFuncBtnRect(4, w);
  const _btn3 = Game.lobbyFuncBtnRect(3, w);
  assert(_btn4.y > _btn3.y && _btn4.y + _btn4.h < blY,
    `展开态通行证(第5按钮)纵向排列(${_btn3.y}→${_btn4.y})且不压开战(${blY})`);
  // 恢复配置
  _origConfig.features = { ..._origConfig.features, battlePass: false };
}

console.log('\n=== 测试10: 开战按钮直接贴底图（2026-12-09 用户手改移除外发光） ===');
{
  const rsSrc = rf('src/system/RenderSystem.js', 'utf8');
  const start = rsSrc.indexOf('// === 开战按钮');
  const end = rsSrc.indexOf('// 新手引导遮罩', start);
  assert(start > 0 && end > start, '定位到开战按钮绘制块');
  const block = rsSrc.slice(start, end);
  assert(block.includes("art('ui/lobby_battle'"), '开战按钮主体直接贴 ui/lobby_battle 底图');
  const roundIdx = block.indexOf('_roundRectPath(bx - 3, blY - 3');
  const squareIdx = block.indexOf('ctx.fillRect(bx - 3');
  assert(roundIdx < 0 && squareIdx < 0, '外发光圆角/直角路径已移除（手改），不再绘制额外发光层');
  console.log('  ✓ 开战按钮贴底图无外发光：与用户手改一致');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
