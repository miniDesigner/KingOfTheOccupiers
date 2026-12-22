// tools/ardot-sync/record-screens.mjs
// 真实执行 src/ 下每个界面的绘制代码，录制全部绘制调用。
// 输出 tools/ardot-sync/out/code-draw.json
//
// 用法：
//   node tools/ardot-sync/record-screens.mjs
import fs from 'node:fs';
import path from 'node:path';
import { installGlobals, makeRecordingCtx, loadModules, ROOT } from './harness.mjs';

const W = 430, H = 932;          // 逻辑分辨率（代码基准）
const DPR = 3;                   // Ardot 画布倍率
const OUT_DIR = path.join(ROOT, 'tools', 'ardot-sync', 'out');

const { canvasStub } = installGlobals({ width: W, height: H });
const M = await loadModules();
const { RenderSystem, ArtSystem, DeploymentSystem, SynergySystem } = M;

// 素材绘制拦截：记录 key + 目标矩形 + 选项，模拟图片已就绪
let artSink = null;
ArtSystem._env = 'browser';
ArtSystem.draw = (c, key, x, y, w, h, opts = {}) => {
  if (artSink) {
    artSink.push({
      key,
      x: round(x), y: round(y), w: round(w), h: round(h),
      alpha: opts.alpha === undefined ? null : round(opts.alpha),
      fit: opts.fit || null,
      crop: opts.crop || null,
    });
  }
  return true;
};

function round(v) { return Math.round((Number(v) || 0) * 100) / 100; }

// ---------- 真实数据夹具（全部来自 config/ 与业务系统） ----------
const D = DeploymentSystem;
// 用真实 ProfileManager 的档案对象（drawTechPanel 等会调用 profile.getTechNodeLevel）
const ProfileManager = (await import('../../src/meta/ProfileManager.js')).default;
const LeaderboardSystem = (await import('../../src/meta/LeaderboardSystem.js')).default;
const profile = ProfileManager.get();
profile.gold = 500; profile.diamond = 20; profile.stardust = 200;
profile.trophies = 120;

const unitCards = D.getAllUnitCardList();
const deploymentSummary = D.getDeploymentSummary();
const collectedUnits = D.getCollectedUnitList();
const gachaInfo = D.getGachaInfo();
const bundle = D.generateBundle();
const autoSynergies = SynergySystem.getAutoSynergyPanelData(bundle);

const cfg = M.ConfigLoader;
const quests = cfg.getSafe('quests') || {};
const shop = cfg.getSafe('shop') || {};
const bp = cfg.getSafe('battle-pass') || {};
const tech = cfg.getSafe('tech-tree') || {};
const features = cfg.getSafe('game')?.features || {};

const mkQuest = (q, i) => ({
  id: q.id, desc: q.desc, type: q.type, target: q.target,
  progress: Math.min(i, q.target), complete: i >= q.target, claimed: false,
  reward: q.reward || {},
});
const dailyQuests = (quests.dailyQuests || []).map(mkQuest);
const weeklyQuests = (quests.weeklyQuests || []).map(mkQuest);
const seasonQuests = (quests.seasonQuests || []).map(mkQuest);
const achievements = (quests.achievements || []).map(mkQuest);

const shopItems = (shop.categories || [])
  // 与 ShopSystem.getShopItems() 保持一致：钻石充值分页默认隐藏，battlePass 关闭时隐藏高级通行证商品
  .filter((c) => !(c.id === 'diamond' && features.shopDiamondTab !== true))
  .map((c) => ({
    id: c.id,
    name: c.name,
    categoryId: c.id,
    categoryName: c.name,
    items: (c.items || [])
      .filter((it) => !(it.id === 'battle_pass_premium' && features.battlePass === false))
      .map((it) => ({
        ...it, sold: false, claimedCount: 0,
      })),
  }));

const battlePassRewards = [
  ...(bp.freeRewards || []).map((r) => ({ ...r, premium: false })),
  ...(bp.premiumRewards || []).map((r) => ({ ...r, premium: true })),
];
const battlePassStatus = {
  level: 3, exp: 40, expPerLevel: bp.expPerLevel || 100,
  maxLevel: bp.maxLevel || 50, premium: false,
  seasonName: bp.seasonName || 'S1',
};

const leaderboardBoards = LeaderboardSystem.BOARDS;
const leaderboardData = LeaderboardSystem.getLeaderboard(leaderboardBoards[0].key);

const mails = Array.from({ length: 6 }, (_, i) => ({
  id: `m${i}`, title: `邮件标题 ${i + 1}`, body: `邮件正文内容 ${i + 1}`,
  read: i > 2, claimed: i > 4, time: '12-15',
  reward: { gold: 100 * (i + 1) },
}));

const announcements = [
  { id: 'a1', title: 'v1.8 天梯段位赛季上线', date: '2026-12-10', body: '新增赛季段位与奖励。' },
  { id: 'a2', title: 'v1.7 设置窗口上线', date: '2026-12-01', body: '设置窗口支持音效与震动开关。' },
  { id: 'a3', title: 'v1.6 布阵界面改版', date: '2026-11-20', body: '布阵界面改为四列图鉴。' },
];

const accountInfo = { nickname: '领主', uid: '123456', wxAuthorized: false };
const ladderTier = { name: '青铜', tier: 1, icon: 'icons/rank_01' };
const ladderProgress = { current: 120, target: 200 };
const powerInfo = { total: 1280, reference: 1000 };
const compliance = { blocked: false, reason: '' };

function baseState(screenState) {
  return {
    screenState,
    gameStatus: 'playing',
    map: null, players: [], marchGroups: [],
    elapsedTime: 0, layoutName: '', layoutId: 'plains', layoutLanes: 0,
    enemyName: '对手', enemyRace: 'human', enemyAiLevel: 1,
    paused: false, localPlayerId: 0,
    profile,
    bonusBundle: null, lastRewards: null, newlyUnlockedRace: null,
    recruitSummary: null,
    metaScrollY: 0,
    selectedTechBranch: 'military',
    shopTab: 0,
    toastText: null, toastTimer: 0,
    dailyQuests: null, weeklyQuests: null, seasonQuests: null,
    achievements: null,
    battlePassStatus: null, battlePassRewards: null,
    shopItems: null,
    deploymentSummary: null, collectedUnits: null, unitCards: null,
    autoSynergies: null,
    synergyDetailId: null, synergyDetailData: null,
    replacePickerUnitId: null,
    unitDetailId: null, unitDetailData: null,
    buildingDetailType: null, buildingDetailData: null,
    gachaInfo: null, gachaResults: null, gachaRevealIdx: 0,
    leaderboardTab: 0, leaderboardBoards: null, leaderboardData: null,
    shareRewardClaimed: false,
    ladderTier, ladderProgress, seasonDaysLeft: 7,
    powerInfo,
    lobbyBadges: { deploy: 2, tech: 1 },
    accountInfo,
    accountOpen: false,
    tutorialStep: 4, tutorial: null,
    settingsOpen: false, announceOpen: false, mailOpen: false,
    audioSfxEnabled: true, audioBgmEnabled: true, audioHapticEnabled: true,
    press: null,
    announcements: null,
    mails: null, mailScroll: 0, mailUnread: 2, mailClaimable: 1,
    compliance,
  };
}

// 战斗界面不是独立 drawXxx()，而是 renderScreen 的地图 + 行军 + HUD 统一流程。
// 这里用真实 Game.initBattle() 建局，再注入一个可复现的中盘快照，最后录真实画布调用。
async function recordPlaying() {
  const [{ Game }, { Building }, { MarchGroup }] = await Promise.all([
    import('../../src/game/Game.js'),
    import('../../src/entity/Building.js'),
    import('../../src/entity/MarchGroup.js'),
  ]);

  const ctx = makeRecordingCtx({ width: W, height: H });
  const game = new Game(canvasStub, ctx, W, H);
  const seed = 20261217;
  game.initBattle(seed);

  const cfg = game.currentBattleConfig || {};
  const me = game.players.find((p) => p.id === game.localPlayerId);
  const foe = game.players.find((p) => p.id !== game.localPlayerId);
  if (!me || !foe || !me.base || !foe.base) {
    throw new Error('playing fixture: missing players or base tiles');
  }

  // 固定展示数据，避免 ProfileManager 随机昵称/配置漂移影响 Ardot 稿
  me.name = '领主';
  me.gold = 120;
  foe.gold = 80;

  const ring = (base) => {
    const out = [];
    const seen = new Set();
    let frontier = [base];
    for (let d = 0; d < 2; d++) {
      const next = [];
      for (const t of frontier) {
        for (const n of game.map.getNeighbors(t.q, t.r)) {
          const k = n.q + ',' + n.r;
          if (seen.has(k)) continue;
          seen.add(k);
          if (!n.isObstacle) out.push(n);
          next.push(n);
        }
      }
      frontier = next;
    }
    return out;
  };

  const mineTiles = ring(me.base);
  const foeTiles = ring(foe.base);
  const placed = [];
  const place = (owner, player, types, tiles) => {
    types.forEach((type, i) => {
      const tile = tiles[i];
      if (!tile) return;
      tile.owner = owner;
      tile.isFlipped = true;
      const race = owner === me.id ? 'custom' : (player.race || 'human');
      const bundle = owner === me.id ? game.deploymentBundle : (player.deploymentBundle || null);
      const b = new Building(type, 1, race, owner, bundle);
      if (type === 'barracks') {
        const u = unitCards[i % Math.max(1, unitCards.length)];
        if (u) {
          b.unitData = { ...u, unitId: i + 1, artIndex: i + 1 };
          b.unitType = u.name || b.unitType;
        }
      }
      tile.building = b;
      player.addTile(tile);
      placed.push({ owner, tile, building: b });
    });
  };

  place(me.id, me, ['barracks', 'arrow_tower', 'gold_mine'], mineTiles);
  place(foe.id, foe, ['barracks', 'arrow_tower', 'gold_mine'], foeTiles);

  const spawn = (owner, source, tiles, count, artIds) => {
    const target = owner === me.id ? foe.base : me.base;
    for (let i = 0; i < count; i++) {
      const b = source[i % Math.max(1, source.length)]?.building;
      const tile = tiles[tiles.length - 1 - i] || tiles[0];
      if (!b || !tile) continue;
      const g = new MarchGroup(owner, 40 + placed.length + i, b, tile);
      let path = null;
      try { path = game.pathfindingSystem.findPath(tile, target, game.map, owner); } catch (_) { /* 兜底邻格 */ }
      if (!path || path.length < 2) {
        const alt = game.map.getNeighbors(tile.q, tile.r).find((t) => !t.isObstacle) || tile;
        path = [tile, alt];
      }
      g.setPath(path, game.map);
      g._unitId = artIds[i % artIds.length];
      g.warriors = 8 + i;
      game.marchGroups.push(g);
    }
  };

  const myBarracks = placed.filter((x) => x.owner === me.id && x.building.type === 'barracks');
  const foeBarracks = placed.filter((x) => x.owner === foe.id && x.building.type === 'barracks');
  spawn(me.id, myBarracks, mineTiles, 3, [1, 9, 17]);
  spawn(foe.id, foeBarracks, foeTiles, 2, [10, 26]);

  const gs = baseState('playing');
  Object.assign(gs, {
    map: game.map,
    players: game.players,
    marchGroups: game.marchGroups,
    localPlayerId: game.localPlayerId,
    elapsedTime: 64,
    layoutId: cfg.id || 'plains',
    layoutName: cfg.name || '开阔平原',
    enemyName: foe.name,
  });

  const rs = game.renderSystem;
  rs._artEnabled = true;
  rs._artLayerEnabled = false;   // 装饰层是氛围叠加，不纳入界面结构
  rs._curScreen = 'playing';
  rs._curGameStatus = 'playing';
  rs._layoutId = gs.layoutId;
  // 行军立绘首帧出生动画 alpha=0；静态 Ardot 稿取稳定态，避免录到透明队伍。
  const bornAt = Date.now() - 1200;
  for (const g of game.marchGroups) {
    rs._unitActors.set(g.id, { bornAt, stateAt: bornAt, state: g.state, shot: null });
  }

  const arts = [];
  artSink = arts;
  ctx.__reset();
  const errors = [];
  try {
    rs.renderScreen(gs, game.inputSystem, 0.016);
  } catch (e) {
    errors.push(String(e && e.message || e));
    if (process.env.ARDOT_DEBUG) console.error(e && e.stack || e);
  }
  artSink = null;

  const ops = serializeOps(ctx);
  return {
    key: 'playing',
    name: '11 战斗 playing',
    kind: 'screen',
    host: null,
    state: 'playing',
    logical: { w: W, h: H },
    dpr: DPR,
    canvas: { w: W * DPR, h: H * DPR },
    errors,
    ops,
    arts,
    meta: { seed, layoutId: gs.layoutId, layoutName: gs.layoutName, enemyName: gs.enemyName },
    stats: {
      ops: ops.length,
      rects: ops.filter((o) => o.op === 'fillRect' || o.op === 'pathFill' || o.op === 'strokeRect' || o.op === 'pathStroke').length,
      texts: ops.filter((o) => o.op === 'fillText' || o.op === 'strokeText').length,
      arts: arts.length,
      artKeys: new Set(arts.map((a) => a.key)).size,
    },
  };
}

// ---------- 界面清单 ----------
const SCREENS = [
  { key: 'lobby', name: '01 大厅 lobby', state: 'lobby', run: (rs, gs) => rs.drawLobby(gs) },
  { key: 'deploy_select', name: '02 布阵 deploy_select', state: 'deploy_select',
    prep: (gs) => { gs.deploymentSummary = deploymentSummary; gs.collectedUnits = collectedUnits; gs.unitCards = unitCards; gs.autoSynergies = autoSynergies; },
    run: (rs, gs) => rs.drawDeploySelect(gs) },
  { key: 'tech_panel', name: '03 科技 tech_panel', state: 'tech_panel', run: (rs, gs) => rs.drawTechPanel(gs) },
  { key: 'shop', name: '04 商店 shop', state: 'shop',
    prep: (gs) => { gs.shopItems = shopItems; },
    run: (rs, gs) => rs.drawShop(gs) },
  { key: 'quest', name: '05 任务 quest', state: 'quest',
    prep: (gs) => { gs.dailyQuests = dailyQuests; gs.weeklyQuests = weeklyQuests; gs.seasonQuests = seasonQuests; },
    run: (rs, gs) => rs.drawQuest(gs) },
  { key: 'achievement', name: '06 成就 achievement', state: 'achievement',
    prep: (gs) => { gs.achievements = achievements; },
    run: (rs, gs) => rs.drawAchievement(gs) },
  { key: 'battle_pass', name: '07 通行证 battle_pass', state: 'battle_pass',
    prep: (gs) => { gs.battlePassStatus = battlePassStatus; gs.battlePassRewards = battlePassRewards; },
    run: (rs, gs) => rs.drawBattlePass(gs) },
  { key: 'gacha', name: '08 招募 gacha', state: 'gacha',
    prep: (gs) => { gs.gachaInfo = gachaInfo; },
    run: (rs, gs) => rs.drawGacha(gs) },
  { key: 'leaderboard', name: '09 排行榜 leaderboard', state: 'leaderboard',
    prep: (gs) => { gs.leaderboardBoards = leaderboardBoards; gs.leaderboardData = leaderboardData; },
    run: (rs, gs) => rs.drawLeaderboard(gs) },
  { key: 'game_over_win', name: '12 结算胜利 game_over_win', state: 'playing',
    prep: (gs) => {
      gs.gameStatus = 'won';
      gs.lastRewards = { gold: 120, stardust: 6, diamond: 5, trophies: 12 };
      gs.recruitSummary = null;
    },
    run: (rs, gs) => rs.drawGameOver(gs) },
  { key: 'game_over_lose', name: '13 结算失败 game_over_lose', state: 'playing',
    prep: (gs) => {
      gs.gameStatus = 'lost';
      gs.lastRewards = { gold: 20, stardust: 1, diamond: 0, trophies: -8 };
      gs.recruitSummary = null;
    },
    run: (rs, gs) => rs.drawGameOver(gs) },
];

// 弹窗：叠加在所属界面之上
const POPUPS = [
  { key: 'lobby_settings', host: 'lobby', name: '大厅 · 设置',
    prep: (gs) => { gs.settingsOpen = true; gs.announcements = announcements; },
    run: (rs, gs) => rs._drawSettingsOverlay(gs) },
  { key: 'lobby_announce', host: 'lobby', name: '大厅 · 公告',
    prep: (gs) => { gs.announceOpen = true; gs.announcements = announcements; },
    run: (rs, gs) => rs._drawSettingsOverlay(gs) },
  { key: 'lobby_mail', host: 'lobby', name: '大厅 · 邮箱',
    prep: (gs) => { gs.mailOpen = true; gs.mails = mails; },
    run: (rs, gs) => rs._drawMailOverlay(gs) },
  { key: 'lobby_account', host: 'lobby', name: '大厅 · 账号',
    prep: (gs) => { gs.accountOpen = true; gs.accountInfo = accountInfo; },
    run: (rs, gs) => rs._drawAccountOverlay(gs) },
  { key: 'lobby_compliance', host: 'lobby', name: '大厅 · 未成年人拦截',
    prep: (gs) => { gs.compliance = { blocked: true, reason: '当前时段无法游玩' }; },
    run: (rs, gs) => rs._drawComplianceOverlay(gs) },
  { key: 'deploy_unit_detail', host: 'deploy_select', name: '布阵 · 兵种详情',
    prep: (gs) => { gs.unitDetailId = unitCards[0].id; gs.unitDetailData = unitCards[0]; },
    run: (rs, gs) => rs._drawUnitDetailPanel(gs) },
  { key: 'deploy_synergy_detail', host: 'deploy_select', name: '布阵 · 羁绊详情',
    prep: (gs) => {
      const sid = autoSynergies[0] ? (autoSynergies[0].id || autoSynergies[0].style) : 'melee';
      gs.synergyDetailId = sid;
      gs.synergyDetailData = SynergySystem.getSynergyDetail(sid, bundle);
    },
    run: (rs, gs) => rs._drawSynergyDetailPanel(gs) },
  { key: 'deploy_building_detail', host: 'deploy_select', name: '布阵 · 建筑详情',
    prep: (gs) => {
      gs.buildingDetailType = 'arrow_tower';
      gs.buildingDetailData = deploymentSummary.buildings.arrow_tower;
    },
    run: (rs, gs) => rs._drawBuildingDetailPanel(gs) },
  { key: 'deploy_replace_picker', host: 'deploy_select', name: '布阵 · 替换目标窗口',
    prep: (gs) => {
      gs.replacePickerUnitId = unitCards[1].id;
      gs.deploymentSummary = deploymentSummary;
      gs.unitCards = unitCards;
    },
    run: (rs, gs) => rs._drawReplacePicker(gs) },
  { key: 'lobby_matchmaking', host: 'lobby', name: '大厅 · 匹配中',
    run: (rs) => rs.drawMatchOverlay() },
  { key: 'lobby_toast', host: 'lobby', name: '大厅 · Toast 提示',
    prep: (gs) => { gs.toastText = '金币不足，无法升级'; gs.toastTimer = 2; gs.toastType = 'warn'; },
    run: (rs, gs) => rs.drawToast(gs) },
  { key: 'lobby_tutorial', host: 'lobby', name: '大厅 · 新手引导',
    // 与 Game._buildTutorialState 的 step 0 同源：引导点击底部导航的「布阵」
    prep: (gs) => {
      const L = M.Layout;
      const navCount = 5;
      const idx = Math.max(0, ['shop', 'gacha', 'lobby', 'deploy_select', 'tech_panel'].indexOf('deploy_select'));
      gs.tutorial = {
        step: 0,
        text: '欢迎来到占地之王！点击「⚔ 布阵」配置出战兵种',
        target: L.lobbyNavItemRect(idx, W, H, navCount),
      };
    },
    run: (rs, gs) => rs._drawTutorialOverlay(gs, null) },
  { key: 'gacha_result', host: 'gacha', name: '招募 · 结果展示',
    // 用真实抽卡产出，避免手写假数据与代码字段漂移（放在最后录制，避免污染前面的界面数据）
    prep: (gs) => {
      const r = D.gachaDraw();
      gs.gachaResults = r && r.success ? r.results : [];
      gs.gachaRevealIdx = 0;
    },
    run: (rs, gs) => rs._drawGachaResult(gs, gs.gachaResults, gs.gachaRevealIdx) },
];

// 统一序列化画布指令，避免标准界面与战斗界面录制口径漂移
function serializeOps(ctx) {
  return ctx.__ops.map((o) => ({
    op: o.op,
    x: round(o.x), y: round(o.y),
    w: o.w === undefined ? null : round(o.w),
    h: o.h === undefined ? null : round(o.h),
    text: o.text || null,
    src: o.src || null,
    fill: typeof o.style.fillStyle === 'string' ? o.style.fillStyle : (o.style.fillStyle && o.style.fillStyle.__grad) || null,
    stroke: typeof o.style.strokeStyle === 'string' ? o.style.strokeStyle : null,
    font: o.style.font || null,
    align: o.style.textAlign || null,
    baseline: o.style.textBaseline || null,
    alpha: round(o.style.globalAlpha),
    lineWidth: round(o.style.lineWidth),
  }));
}

// ---------- 录制 ----------
function record(def, isPopup) {
  const ctx = makeRecordingCtx({ width: W, height: H });
  const arts = [];
  artSink = arts;
  const rs = new RenderSystem(ctx, W, H);
  rs._artEnabled = true;
  // 与 config/game.json 的 artEffectDecor=true 对齐；否则 ui/* 玩家信息卡会被水印闸门拦掉。
  rs._artEffectDecor = true;
  rs._artLayerEnabled = false;   // 装饰层是占位叠加，不纳入界面结构
  rs._curScreen = def.state || (def.host || 'lobby');

  const gs = baseState(def.state || def.host);
  if (def.prep) def.prep(gs);

  const errors = [];
  try {
    def.run(rs, gs);
  } catch (e) {
    errors.push(String(e && e.message || e));
  }
  artSink = null;
  const ops = serializeOps(ctx);

  return {
    key: def.key,
    name: def.name,
    kind: isPopup ? 'popup' : 'screen',
    host: def.host || null,
    state: def.state || def.host,
    logical: { w: W, h: H },
    dpr: DPR,
    canvas: { w: W * DPR, h: H * DPR },
    errors,
    ops,
    arts,
    stats: {
      ops: ops.length,
      rects: ops.filter((o) => o.op === 'fillRect' || o.op === 'pathFill' || o.op === 'strokeRect' || o.op === 'pathStroke').length,
      texts: ops.filter((o) => o.op === 'fillText' || o.op === 'strokeText').length,
      arts: arts.length,
      artKeys: new Set(arts.map((a) => a.key)).size,
    },
  };
}

const result = {
  generatedAt: new Date().toISOString(),
  logical: { w: W, h: H },
  dpr: DPR,
  canvas: { w: W * DPR, h: H * DPR },
  screens: {},
  popups: {},
};

// 加载页在 Game 层（renderLoadingScreen），用真实 Game 实例录制，避免复制代码造成漂移
{
  const ctx = makeRecordingCtx({ width: W, height: H });
  const arts = [];
  artSink = arts;
  const errors = [];
  let ops = [];
  try {
    const { Game } = await import('../../src/game/Game.js');
    const game = new Game(canvasStub, ctx, W, H);
    game.renderLoadingScreen(0.6);
    ops = serializeOps(ctx);
  } catch (e) {
    errors.push(String(e && e.message || e));
  }
  artSink = null;
  result.screens.loading = {
    key: 'loading', name: '10 加载 loading', kind: 'screen', host: null, state: 'boot/loading',
    logical: { w: W, h: H }, dpr: DPR, canvas: { w: W * DPR, h: H * DPR },
    errors, ops, arts,
    stats: {
      ops: ops.length,
      rects: ops.filter((o) => o.op === 'fillRect' || o.op === 'pathFill' || o.op === 'strokeRect' || o.op === 'pathStroke').length,
      texts: ops.filter((o) => o.op === 'fillText' || o.op === 'strokeText').length,
      arts: arts.length,
      artKeys: new Set(arts.map((a) => a.key)).size,
    },
  };
}

for (const def of SCREENS) result.screens[def.key] = record(def, false);
for (const def of POPUPS) result.popups[def.key] = record(def, true);
result.screens.playing = await recordPlaying();

// 布局函数直出：把代码里的几何真相单独落一份，便于与 Ardot 逐项比对
const R = RenderSystem;
const L = M.Layout;
result.layoutFns = {
  deployLayout: R.deployLayout(W, H),
  shopLayout: R.shopLayout(W, shopItems.length, H),
  gachaLayout: R.gachaLayout(W, H),
  gameOverLayout: R.gameOverLayout(W, H),
  matchOverlayLayout: R.matchOverlayLayout(W, H),
  claimAllButtonLayout: R.claimAllButtonLayout(W, H),
  unitDetailPanelLayout: R.unitDetailPanelLayout(W, H),
  unitDetailActionLayout: R.unitDetailActionLayout(W, H),
  replacePickerLayout: R.replacePickerLayout(W, H),
  synergyDetailPanelLayout: R.synergyDetailPanelLayout(W, H),
  buildingDetailPanelLayout: R.buildingDetailPanelLayout(W, H),
  autoSynergyCardLayout: R.autoSynergyCardLayout(W, 205),
  questLayout: R.questLayout(dailyQuests, weeklyQuests, seasonQuests, 0, W, H),
  achievementLayout: R.achievementLayout(achievements, 0, W, H),
  scrollClipBottom: R.scrollClipBottom(H),
  lobbyFit: L.lobbyFit(W, H),
  lobbyTopY: L.lobbyTopY(W, H),
  lobbyPlayerCardRect: L.lobbyPlayerCardRect(W, H),
  lobbyDeployPanelW: L.lobbyDeployPanelW(W, H),
  lobbyDeployPanelH: L.lobbyDeployPanelH(W, H),
  lobbyDeployPanelTop: L.lobbyDeployPanelTop(W, H),
  lobbyDeployCardW: L.lobbyDeployCardW(W, H),
  lobbyDeployCardH: L.lobbyDeployCardH(W, H),
  lobbyDeployCardY: L.lobbyDeployCardY(W, H),
  lobbyDeploySlotGap: L.lobbyDeploySlotGap(W, H),
  lobbyBattleBtnW: L.lobbyBattleBtnW(W, H),
  lobbyBattleBtnH: L.lobbyBattleBtnH(W, H),
  lobbyBattleY: L.lobbyBattleY(W, H),
  lobbyNavBgTop: L.lobbyNavBgTop(H, W),
  lobbyNavMetrics: L.lobbyNavMetrics(W, H, 5),
  lobbyNavItemRect: [0, 1, 2, 3, 4].map((i) => L.lobbyNavItemRect(i, W, H, 5)),
  lobbyFuncBtnRect: [0, 1, 2, 3].map((i) => L.lobbyFuncBtnRect(i, W, H, 4)),
  lobbySeasonCombo: L.lobbySeasonCombo(W, H, 4),
  ladderCombo: L.ladderCombo(W, H),
  ladderBarWidth: L.ladderBarWidth(W, H),
  resourceBarLayout: L.resourceBarLayout([500, 20, 200], W),
  mailPanelLayout: L.mailPanelLayout(W, H),
  mailCloseLayout: L.mailCloseLayout(W, H),
  mailClipLayout: L.mailClipLayout(W, H),
  mailClaimAllLayout: L.mailClaimAllLayout(W, H),
  mailDeleteReadLayout: L.mailDeleteReadLayout(W, H),
  mailRowLayout: [0, 1, 2].map((i) => L.mailRowLayout(i, 0, W, H)),
  mailClaimLayout: [0, 1, 2].map((i) => L.mailClaimLayout(i, 0, W, H)),
  announcePanelLayout: L.announcePanelLayout(announcements, W, H),
  announceCloseLayout: L.announceCloseLayout(announcements, W, H),
  techNodeWidth: L.techNodeWidth(W),
  techTabWidth: L.techTabWidth(W),
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const outFile = path.join(OUT_DIR, 'code-draw.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 1), 'utf-8');

console.log('写入', outFile);
console.log('\n界面：');
for (const [k, v] of Object.entries(result.screens)) {
  console.log(`  ${k.padEnd(16)} ops=${String(v.stats.ops).padStart(4)} rects=${String(v.stats.rects).padStart(4)} texts=${String(v.stats.texts).padStart(4)} arts=${String(v.stats.arts).padStart(3)} keys=${String(v.stats.artKeys).padStart(3)}${v.errors.length ? '  ERR: ' + v.errors[0] : ''}`);
}
console.log('\n弹窗：');
for (const [k, v] of Object.entries(result.popups)) {
  console.log(`  ${k.padEnd(24)} ops=${String(v.stats.ops).padStart(4)} rects=${String(v.stats.rects).padStart(4)} texts=${String(v.stats.texts).padStart(4)} arts=${String(v.stats.arts).padStart(3)}${v.errors.length ? '  ERR: ' + v.errors[0] : ''}`);
}
