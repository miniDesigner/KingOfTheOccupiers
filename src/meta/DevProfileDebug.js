/**
 * DevProfileDebug — 微信开发者工具（IDE）专用账号数据调试入口
 *
 * 背景：IDE Console 的 require('./src/meta/ProfileManager.js') 相对路径与模块作用域
 * 不等于主包根目录，且多账号模型下存档 key 为 territory_king_profile_<账号id>，
 * 直接改固定 key 不会生效。本模块由 game.js 在入口尽早安装到 globalThis.__TK_DEBUG，
 * 并在 Game 实例创建后幂等绑定，让测试人员无需写 require、无需知道账号 id，
 * 即可直接读写「当前账号」存档。
 *
 * 安全：真机（ios / android / ohos 等）与浏览器预览（wx.__tkBrowser === true）不暴露；
 * IDE 下 platform 通常是 'devtools'，但部分基础库/版本会返回 'windows' / 'mac' / 空值，
 * 故以「非真机且非浏览器」为准。任何修改都会暂停本会话云同步，防止测试数据推云端覆盖正式存档。
 */

import ProfileManager from './ProfileManager.js';
import { Building } from '../entity/Building.js';
import { MarchGroup } from '../entity/MarchGroup.js';

const DEFAULT_6 = ['swordsman', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'];
const REAL_DEVICE_PLATFORMS = /^(ios|android|ohos|harmonyos|winphone|windows phone)$/i;

// 微信小游戏主域全局对象是 GameGlobal（官方文档），而 IDE Console 的 globalThis 可能
// 指向另一个 VM 上下文：只写 globalThis 会导致 Console 读不到 __TK_DEBUG。
// 这里统一双写，保证 IDE Console、游戏主域、Node 测试都能访问同一个调试对象。
const hasGameGlobal = () => typeof GameGlobal !== 'undefined' && !!GameGlobal;
function setDebugGlobal(key, value) {
  if (hasGameGlobal()) GameGlobal[key] = value;
  if (typeof globalThis !== 'undefined' && globalThis) globalThis[key] = value;
  // IDE 调试控制台的求值上下文与游戏主域可能不是同一个 VM（实测 console 里 typeof __TK_DEBUG 为 undefined，
  // 但主域确实已安装）。两端共享 wx 适配器与 Storage，这里顺手挂到 wx 上作为备用入口：
  // 控制台可先试 wx.__TK_DEBUG，不行就用 Storage 命令信箱。
  try {
    if (typeof wx !== 'undefined' && wx) wx[key] = value;
  } catch (_) {}
}
function getDebugGlobal(key) {
  if (hasGameGlobal() && GameGlobal[key]) return GameGlobal[key];
  return typeof globalThis !== 'undefined' && globalThis ? globalThis[key] : undefined;
}

function detectPlatform() {
  if (typeof wx === 'undefined' || !wx) return { ok: false, platform: 'no-wx', reason: '无 wx 全局' };
  if (wx.__tkBrowser === true) return { ok: false, platform: 'browser', reason: '浏览器预览' };
  try {
    const platform = typeof wx.getSystemInfoSync === 'function'
      ? (wx.getSystemInfoSync().platform || '') : '';
    if (REAL_DEVICE_PLATFORMS.test(platform)) {
      return { ok: false, platform, reason: '真机平台' };
    }
    return { ok: true, platform: platform || '(empty)' };
  } catch (e) {
    // IDE 启动早期 jsbridge 未就绪时 getSystemInfoSync 可能抛错，仍按 IDE 安装以便排错
    return { ok: true, platform: 'unknown', reason: e && e.message ? e.message : String(e) };
  }
}

/**
 * 存档读档（PlayerProfile.fromJSON）会因「重复兵种」重置整个上阵为默认 6 兵种。
 * 调试写入必须保持 6 槽不重复且均已收集，否则改完当时看着对、重启即失效。
 */
function normalizeDeployment(p) {
  if (!p.deployment || !Array.isArray(p.deployment.units)) return;
  const units = p.deployment.units;
  const cleaned = [];
  const seen = new Set();
  let fixed = false;
  for (const u of units) {
    if (!u || seen.has(u) || !p.collectedUnits || !p.collectedUnits[u]) { fixed = true; continue; }
    seen.add(u);
    cleaned.push(u);
  }
  if (cleaned.length !== 6) {
    fixed = true;
    for (const u of DEFAULT_6) {
      if (cleaned.length >= 6) break;
      if (seen.has(u)) continue;
      seen.add(u);
      cleaned.push(u);
      if (!p.collectedUnits[u]) p.collectedUnits[u] = { level: 1, recruitCount: 0 };
    }
  }
  if (fixed) console.log('[TK_DEBUG] 上阵 6 槽须不重复且已收集，已自动规整为:', cleaned.join(', '));
  p.deployment.units = cleaned;
}

function merge(target, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out;
}

/**
 * @param {object|null} game Game 实例；入口阶段可先传 null，bootstrap 后再调用一次完成绑定
 * @param {{force?:boolean}} [options] force 仅供自动化测试模拟 IDE 平台
 */
export function installDevProfileDebug(game, options = {}) {
  const env = detectPlatform();
  if (!env.ok && !options.force) return null;

  // 幂等：入口已安装过则只更新 Game 引用，避免重复挂载/重复日志
  const existing = getDebugGlobal('__TK_DEBUG');
  if (existing && existing.__tkDebugTag === 'DevProfileDebug') {
    if (game) {
      existing.__attachGame(game);
      console.log('[TK_DEBUG] 已绑定 Game 实例');
    }
    return existing;
  }

  let currentGame = game || null;
  const applyCache = () => {
    if (currentGame && typeof currentGame._invalidateDeploymentBundle === 'function') {
      currentGame._invalidateDeploymentBundle();
    }
    if (currentGame && typeof currentGame.syncProfile === 'function') currentGame.syncProfile();
  };
  const protectCloud = () => {
    if (ProfileManager.isCloudEnabled()) {
      ProfileManager.disableCloud();
      console.log('[TK_DEBUG] 已暂停本次会话云同步，避免测试数据推云端覆盖正式存档');
    }
  };

  const debug = {
    __tkDebugTag: 'DevProfileDebug',
    __attachGame(g) { currentGame = g; },
    status() {
      const info = {
        installed: true,
        platform: env.platform,
        gameReady: !!currentGame,
        bootStage: getDebugGlobal('__TK_BOOT_STAGE') || '(unknown)',
        storageKey: ProfileManager.storageKey(),
        cloudEnabled: ProfileManager.isCloudEnabled(),
      };
      console.log('[TK_DEBUG] 状态:', info);
      return info;
    },
    help() {
      console.log([
        '[TK_DEBUG] IDE 当前账号数据调试（修改时自动暂停云同步）',
        '  __TK_DEBUG.status()               查看安装状态 / 启动阶段 / 存档 key',
        '  __TK_DEBUG.storageKey()           查看当前账号存档 key（Storage 面板对应项）',
        '  __TK_DEBUG.get()                  获取当前账号存档对象（可直接改字段后 save()）',
        '  __TK_DEBUG.patch({...})           合并字段并立即落盘 + 清上阵缓存',
        '  __TK_DEBUG.save()                 把内存存档写入当前账号 key',
        '  __TK_DEBUG.reload()               读取 Storage 面板手改后的 JSON 并即时生效',
        '  __TK_DEBUG.battle(seed)           清缓存并按固定种子重开一局（默认 20261230）',
        '  __TK_DEBUG.useDragonling(seed)    一键解锁幼龙 + 1 号槽幼龙（合法不重复）+ 开战',
        '  __TK_DEBUG.spawnDragonling()      当前战斗直接生成 8 方向幼龙队伍，立刻目检帧动画',
        '  __TK_DEBUG.cloud(true|false)      如需测试云同步可手动重新开启',
        '若控制台提示 __TK_DEBUG is not defined（IDE 控制台与游戏主域不在同一 VM），改用 Storage 命令信箱：',
        '  wx.setStorageSync(\'territory_king_debug_cmd\', { op: \'useDragonling\', id: Date.now() })',
        '  wx.setStorageSync(\'territory_king_debug_cmd\', { op: \'spawnDragonling\', id: Date.now() })',
        '  支持 op：patch / useDragonling / spawnDragonling / battle / reload / status，约 0.4s 内由主域执行，结果见 territory_king_debug_ack',
      ].join('\n'));
    },
    storageKey() {
      const key = ProfileManager.storageKey();
      console.log('[TK_DEBUG] 当前账号存档 key:', key);
      return key;
    },
    get() {
      return ProfileManager.get();
    },
    patch(obj) {
      protectCloud();
      const p = ProfileManager.get();
      if (!p) return console.warn('[TK_DEBUG] 存档尚未加载，请等待加载完成');
      Object.assign(p, merge(p, obj));
      normalizeDeployment(p);
      ProfileManager.save();
      applyCache();
      console.log('[TK_DEBUG] 已写入当前账号存档:', ProfileManager.storageKey());
      return p;
    },
    save() {
      protectCloud();
      ProfileManager.save();
      applyCache();
      console.log('[TK_DEBUG] 已保存:', ProfileManager.storageKey());
      return ProfileManager.get();
    },
    reload() {
      protectCloud();
      const key = ProfileManager.storageKey();
      let raw;
      try {
        raw = typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function'
          ? wx.getStorageSync(key)
          : JSON.parse(localStorage.getItem(key));
      } catch (e) {
        console.warn('[TK_DEBUG] 读取 Storage 失败:', e && e.message ? e.message : String(e));
        return null;
      }
      if (!raw) {
        console.warn('[TK_DEBUG] Storage 中未找到:', key);
        return null;
      }
      ProfileManager.replace(raw);
      applyCache();
      console.log('[TK_DEBUG] 已从 Storage 重载当前账号存档:', key);
      return ProfileManager.get();
    },
    battle(seed = 20261230) {
      applyCache();
      if (currentGame && typeof currentGame.initBattle === 'function') currentGame.initBattle(seed);
      console.log('[TK_DEBUG] 已按种子重开战斗:', seed);
    },
    useDragonling(seed = 20261230) {
      this.patch({
        gold: 999999,
        diamond: 999999,
        stardust: 999999,
        collectedUnits: { dragonling: { level: 1, recruitCount: 0 } },
        // 6 槽不重复且均已收集，重启读档不会被 fromJSON 重置为默认
        deployment: { units: ['dragonling', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] },
      });
      if (seed !== null && seed !== undefined) this.battle(seed);
      return ProfileManager.get();
    },
    spawnDragonling() {
      if (!currentGame || !currentGame.map || !currentGame.players || !currentGame.marchGroups) {
        console.warn('[TK_DEBUG] 请先进入战斗（__TK_DEBUG.useDragonling()）');
        return 0;
      }
      const game = currentGame;
      const bundle = game.deploymentBundle || game._ensureDeploymentBundle?.();
      const mine = game.players.find((pl) => pl.id === game.localPlayerId);
      const foe = game.players.find((pl) => pl.id !== game.localPlayerId);
      if (!mine || !foe || !bundle) return 0;
      const ring = (base) => {
        const out = [], seen = new Set();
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
      const tiles = ring(mine.base);
      const placed = [];
      tiles.slice(0, 2).forEach((t, i) => {
        t.owner = mine.id;
        t.isFlipped = true;
        const b = new Building('barracks', 1, 'custom', mine.id, bundle);
        if (b.unitData) b.unitData = { ...b.unitData, unitId: 'dragonling', name: '幼龙', quality: 6, icon: '🐉', combatStyles: ['ranged'] };
        t.building = b;
        placed.push(b);
      });
      const vec = {
        E: [1, 0], SE: [1, 1], S: [0, 1], SW: [-1, 1],
        W: [-1, 0], NW: [-1, -1], N: [0, -1], NE: [1, -1],
      };
      Object.entries(vec).forEach(([dir, v], i) => {
        const tile = tiles[3 + i] || tiles[0];
        const group = new MarchGroup(mine.id, 900 + i + Math.floor(Math.random() * 1000), placed[i % placed.length], tile);
        let path = null;
        try { path = game.pathfindingSystem.findPath(tile, foe.base, game.map, mine.id); } catch (_) {}
        if (!path || path.length < 2) {
          const nb = game.map.getNeighbors(tile.q, tile.r).find((t) => !t.isObstacle) || tile;
          path = [tile, nb];
        }
        group.setPath(path, game.map);
        group.targetPixelX = group.pixelX + v[0] * 100;
        group.targetPixelY = group.pixelY + v[1] * 100;
        group._unitId = 'dragonling';
        group._quality = 6;
        game.marchGroups.push(group);
      });
      console.log('[TK_DEBUG] 已生成 8 方向幼龙队伍:', game.marchGroups.length);
      return game.marchGroups.length;
    },
    cloud(on) {
      if (on) ProfileManager.enableCloud(getDebugGlobal('TK_CLOUD_BASE') || undefined);
      else ProfileManager.disableCloud();
      console.log('[TK_DEBUG] 云同步:', on ? '开启' : '关闭');
    },
  };

  setDebugGlobal('__TK_DEBUG', debug);

  // IDE 扩展命令信箱：自动化通道运行在隔离上下文，只能读写共享 Storage，
  // 无法直接访问游戏主域的 ProfileManager 内存。扩展把 patch 命令写进此 key，
  // 由游戏主域轮询执行 debug.patch()，确保内存与存档同步且不被旧内存覆盖。
  const MAILBOX_KEY = 'territory_king_debug_cmd';
  const ACK_KEY = 'territory_king_debug_ack';
  let mailboxBusy = false;
  const tick = typeof setInterval === 'function'
    ? setInterval
    : (typeof wx !== 'undefined' && wx && typeof wx.setInterval === 'function' ? wx.setInterval.bind(wx) : null);
  if (tick && typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') {
    const timer = tick(() => {
      if (mailboxBusy) return;
      let cmd;
      try { cmd = wx.getStorageSync(MAILBOX_KEY); } catch (_) { return; }
      if (!cmd || typeof cmd !== 'object') return;
      mailboxBusy = true;
      try {
        if (typeof wx.removeStorageSync === 'function') wx.removeStorageSync(MAILBOX_KEY);
        // 同一信箱也供 IDE 控制台直接调用：游戏主域轮询执行（控制台的 globalThis 与主域不是同一 VM）
        const ack = { ok: true, id: cmd.id, op: cmd.op };
        if (cmd.op === 'patch') {
          if (!cmd.profile || typeof cmd.profile !== 'object') throw new Error('patch 需要 profile 对象');
          const after = debug.patch(cmd.profile);
          ack.gold = after && after.gold;
        } else if (cmd.op === 'useDragonling') {
          debug.useDragonling(cmd.seed === undefined ? 20261230 : cmd.seed);
          ack.result = '已解锁幼龙并开战';
        } else if (cmd.op === 'spawnDragonling') {
          ack.result = debug.spawnDragonling();
        } else if (cmd.op === 'battle') {
          debug.battle(cmd.seed === undefined ? 20261230 : cmd.seed);
        } else if (cmd.op === 'reload') {
          debug.reload();
        } else if (cmd.op === 'status') {
          ack.status = debug.status();
        } else {
          throw new Error('unknown op: ' + cmd.op);
        }
        wx.setStorageSync(ACK_KEY, ack);
        console.log('[TK_DEBUG] 控制台命令已执行:', cmd.op, cmd.id);
      } catch (e) {
        wx.setStorageSync(ACK_KEY, {
          ok: false,
          id: cmd.id,
          error: e && e.message ? e.message : String(e),
        });
      } finally {
        mailboxBusy = false;
      }
    }, 400);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  console.log('[TK_DEBUG] IDE 账号调试已就绪 (platform=' + env.platform + ', game='
    + (currentGame ? 'ready' : 'pending') + ')，输入 __TK_DEBUG.help() 查看用法');
  return debug;
}

export default { installDevProfileDebug };
