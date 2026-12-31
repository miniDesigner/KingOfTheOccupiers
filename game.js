/**
 * 占地之王 - 微信小游戏入口
 *
 * 职责（保持精简，游戏逻辑全部在 src/game/Game.js）：
 *  1. 创建 Canvas + 高分屏适配
 *  2. 主包启动：微信环境先下载 assets/ 美术分包，再启动 Game
 *  3. 注册被动分享（右上角菜单「转发」/「分享到朋友圈」）
 *  4. Android 物理返回键 → game.tryBack()
 *
 * 2026-11-21 分包改造：assets/ 整目录（37MB）配置为微信分包，
 * 主包只留代码 + config + boot/loading.jpg。分包下载前用主包图绘制进度页，
 * 下载完成后才 new Game()，避免游戏第一时间去读还不存在的分包资源。
 * 浏览器预览 / Node 测试不具 wx.loadSubpackage，走同步启动分支，行为不变。
 */

// 控制台守卫必须第一个 import：保证在其余模块求值前完成全局安装（无副作用模块，纯函数导出）
import { installConsoleGuard, guardCallback } from './src/system/ConsoleGuard.js';
import { Game, BOOT_LOADING_BG } from './src/game/Game.js';
import { ArtSystem } from './src/system/ArtSystem.js';
import ShareSystem from './src/meta/ShareSystem.js';
import { installDevProfileDebug } from './src/meta/DevProfileDebug.js';
import { normalizeSafeAreaUnit } from './src/system/SafeArea.js';
import { renderDprOf } from './src/system/RenderDpr.js';
import { FontSystem } from './src/system/FontSystem.js';
import tracker from './src/net/PlatformTracker.js';
import { CloudClient } from './src/net/CloudClient.js';

// 微信小游戏主域全局对象是 GameGlobal，IDE Console 的 globalThis 可能指向另一个 VM 上下文。
// 调试/诊断全局变量统一双写，保证 Console 可访问；游戏主域读 globalThis 不受影响。
function _setBootGlobal(key, value) {
  if (typeof GameGlobal !== 'undefined' && GameGlobal) GameGlobal[key] = value;
  if (typeof globalThis !== 'undefined' && globalThis) globalThis[key] = value;
}
// 模块顶层一旦开始执行即打标，便于 IDE Console 区分「旧编译缓存」与「启动中断」
_setBootGlobal('__TK_BOOT_STAGE', 'entry');
console.log('[TK_BOOT] game.js entry loaded');

// ============ 0. 控制台参数净化（最先安装） ============
// 开发者工具注入的 console 钩子对 Error / 循环引用对象递归序列化会爆栈
// （`reporter error: Maximum call stack size exceeded`，真实错误被吞掉只剩这一条）。
// 安装后任何 console.* 的非原始值参数先压平成短字符串再交给原 console，
// WAGame 内部 errorReport(err) 也不再触发钩子递归；真实错误信息照常可见。
installConsoleGuard();

// ============ 1. Canvas + 屏幕信息 ============
const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');

// 全局脚本错误兜底记录：只保存/打印 message 字符串（普通 console.log，不走 console.error，
// 避免开发者工具 console 钩子对错误对象递归序列化爆栈；真实错误仍能第一时间看到）。
if (typeof wx !== 'undefined' && typeof wx.onError === 'function') {
  try {
    wx.onError(guardCallback('wx.onError', (res) => {
      const msg = res && res.message ? res.message : String(res);
      _setBootGlobal('__lastScriptError', msg);
      console.log('[global error]', String(msg).slice(0, 300));
    }));
  } catch (e) { /* 老基础库不支持时忽略 */ }
}
// 未处理的 Promise 拒绝：注册即接管默认上报（同样避免错误对象进 errorReport → console.error 爆栈），
// 只记录 message 到全局变量 + 普通日志，便于排查（例如云函数轮询在长时间空闲后的异常）。
if (typeof wx !== 'undefined' && typeof wx.onUnhandledRejection === 'function') {
  try {
    wx.onUnhandledRejection(guardCallback('wx.onUnhandledRejection', (res) => {
      const reason = res && res.reason;
      const msg = reason && reason.message ? reason.message : String(reason);
      _setBootGlobal('__lastUnhandledRejection', msg);
      console.log('[unhandled rejection]', String(msg).slice(0, 300));
    }));
  } catch (e) { /* 老基础库不支持时忽略 */ }
}
// 全局字体：源码所有 ctx.font 直接使用 "SourceHanSansSC"（主包 fonts/ 思源黑体子集），加载失败自动回退。
// 2026-12-19：装族名别名层——微信 PC 端 wx.loadFont 返回 "CustomFont1"（≠规范名），
// 若不替换，243 处硬编码族名在 PC 端 Canvas 找不到 → 回退系统字体。真机返回规范名零回归。
FontSystem.installFontAlias(ctx);

/**
 * 屏幕信息（新基础库优先拆分 API，旧库降级 getSystemInfoSync）
 * 注：getSystemInfoSync 已被官方标记废弃，尽量拆用 getWindowInfo。
 *
 * 时序坑：微信开发者工具模拟器启动早期，jsbridge 尚未就绪时调用
 * getWindowInfo/getSystemInfo 会抛「jsbridge not ready」告警并返回兜底值。
 * 这里用 try/catch 兜底：先 getWindowInfo，失败降级 getSystemInfoSync，
 * 仍失败返回安全默认值，避免同步阶段把 jsbridge 告警刷到控制台。
 */
const _DISPLAY_FALLBACK = { screenWidth: 375, screenHeight: 667, pixelRatio: 2, safeArea: null };

function _displayInfo() {
  if (typeof wx.getWindowInfo === 'function') {
    try {
      const win = wx.getWindowInfo();
      if (win && win.screenWidth && win.screenHeight) {
        return {
          screenWidth: win.screenWidth,
          screenHeight: win.screenHeight,
          pixelRatio: win.pixelRatio || 2,
          // 灵动岛 / 状态栏 / home indicator 安全区（逻辑像素，个别 ROM 返回物理像素由归一化兜底）
          safeArea: win.safeArea || null,
        };
      }
    } catch (e) {
      // jsbridge not ready → 降级 getSystemInfoSync
    }
  }
  if (typeof wx.getSystemInfoSync === 'function') {
    try {
      const si = wx.getSystemInfoSync();
      if (si && si.screenWidth && si.screenHeight) {
        return {
          screenWidth: si.screenWidth,
          screenHeight: si.screenHeight,
          pixelRatio: si.pixelRatio || 2,
          safeArea: si.safeArea || null,
        };
      }
    } catch (e) {
      // jsbridge not ready → 使用默认值，后续由 SafeArea/RenderSystem 校准
    }
  }
  return _DISPLAY_FALLBACK;
}

const { screenWidth, screenHeight, pixelRatio, safeArea: rawSafeArea } = _displayInfo();
// 2026-11-21：接通安全区全链路 —— 此前整套机制（归一化/钳制/渲染映射/点击反推）
// 都写好了，唯独入口没取值也没传给 Game，导致真机上 safeArea 恒为 0，
// 顶部资源栏与标题被灵动岛（居中药丸）压住。归一化后再交给 Game/RenderSystem。
const safeArea = normalizeSafeAreaUnit(rawSafeArea, screenWidth, screenHeight, pixelRatio);

// 高分辨率渲染（2026-12-19 PC 工具模糊修复）：
// 设备 DPR 仅用于 safeArea 归一化（判断物理/逻辑像素）；渲染 DPR 单独取下限 3，
// 与设计稿 3x 基准对齐。PC 开发者工具常报告 pixelRatio=1~2，若按设备值设 buffer，
// 3x 卡面素材会被降采样再放大显示→模糊；真机 DPR=3 时两者相等，零回归。
// 逻辑坐标不变（ctx.scale 同步换算），命中/布局/滚动不受影响。
const renderDpr = renderDprOf(pixelRatio);
canvas.width = screenWidth * renderDpr;
canvas.height = screenHeight * renderDpr;
ctx.scale(renderDpr, renderDpr);

// ============ 1.5 云开发初始化（2026-12-02 起：微信环境开启） ============
// 游戏存档云环境 cloud1-d2gaze6uy943b06ab（微信开发者工具云开发控制台创建，自带文档库）。
// 实际 wx.cloud.init 由 CloudClient._ensureCloudInit() 懒执行（env 见 src/net/CloudClient.js:21），
// 这里只负责开关：真微信环境开启云同步，浏览器预览 / Node 测试保持关闭（保持本地存档 + 测试契约）。
// 历史环境 ID（原占城先锋项目，勿复用，避免数据混淆）：minigame-prod-d5g02fq8e40658692
const _isWxBoot = typeof wx !== 'undefined' && typeof wx.cloud === 'object'
  && typeof wx.cloud.callFunction === 'function' && typeof wx.cloud.init === 'function';
_setBootGlobal('TK_CLOUD_ENABLED', _isWxBoot);

// IDE 账号调试入口尽早安装：不依赖 art 分包下载与 bootstrap 成功，
// 即使分包加载失败或启动报错，Console 仍可读写当前账号存档并查看 __TK_DEBUG.status() 排错。
// 放在 _displayInfo 之后，避开启动早期 jsbridge 未就绪的告警；
// bootstrap() 创建 Game 后会再调用一次幂等绑定 Game 实例；真机/浏览器预览不会安装。
installDevProfileDebug(null);

// ============ 1.6 调试开关（提审前必须确认 AUTO_DEBUG = false） ============
// AUTO_DEBUG = true  → 预览版(develop)/体验版(trial)自动开 vConsole；正式版(release)始终关闭。
//                      日常调试用（看 [Cloud]/[WxUserProfile] 日志，不必每次在手机右上角手动开）。
// AUTO_DEBUG = false → 所有版本彻底关闭调试：左上角 FPS 面板、右下角 vConsole 按钮均不出现。
//                      提审/上传用（微信审核会拒绝带调试模式的版本）。
// 切换后必须重新上传代码包才生效；只改本地不重新上传无效。
// 临时需要看日志时，可在手机微信右上角「... → 打开调试」手动开启，不必切回 true。
const AUTO_DEBUG = false;

if (typeof wx !== 'undefined' && typeof wx.setEnableDebug === 'function') {
  try {
    const acct = typeof wx.getAccountInfoSync === 'function' ? wx.getAccountInfoSync() : null;
    const envVersion = acct && acct.miniProgram && acct.miniProgram.envVersion;
    const enableDebug = AUTO_DEBUG && (envVersion === 'develop' || envVersion === 'trial');
    wx.setEnableDebug({ enableDebug });
  } catch (e) {
    // 老基础库不支持 getAccountInfoSync / setEnableDebug 时静默跳过，不阻断启动
  }
}

// ============ 2. 分包下载进度页（只用主包资源） ============
// boot/loading.jpg 是 assets/bg/loading_art.jpg 的同图副本，尺寸 <350KB 留在主包。
// 注册进 ArtSystem 的独立路径根，这样加载页与正式加载页共用同一套 cover 绘制。
ArtSystem.registerBoot('boot/loading', 'loading.jpg');

function drawBootProgress(p) {
  try {
    ctx.fillStyle = '#5BB8E8';
    ctx.fillRect(0, 0, screenWidth, screenHeight);
    ArtSystem.draw(ctx, BOOT_LOADING_BG, 0, 0, screenWidth, screenHeight, { fit: 'cover', alpha: 1 });
    ctx.fillStyle = 'rgba(14,26,46,0.45)';
    ctx.fillRect(0, screenHeight * 0.72, screenWidth, screenHeight * 0.28);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#EAF8FF';
    ctx.font = '14px "SourceHanSansSC"';
    ctx.fillText(`资源加载中 ${Math.round(p * 100)}%`, screenWidth / 2, screenHeight * 0.84);
  } catch (e) {
    // 进度页绘制失败不应阻断启动（真机 canvas 状态异常时由 Game 自己的加载页兜底）
  }
}

// ============ 3. 启动游戏 ============
/**
 * 安全启动：wx.loadSubpackage 的 success/fail 属于原生回调（WAGame afterCallback 分发），
 * 若 bootstrap() 在这里同步抛错，异常会逃逸进 WAGame errorReport → 调 console.error →
 * 开发者工具注入的 console 钩子递归序列化爆栈（控制台只剩
 * "reporter error: Maximum call stack size exceeded"，真实错误被吞掉且游戏卡在进度页）。
 * 这里把启动异常兜住：只输出 message 字符串（普通日志，避免再次触发 errorReport），
 * 同时在画布画可见错误（真机/IDE 黑屏排查第一现场）。
 */
function safeBootstrap(tag) {
  try {
    bootstrap();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    // 普通 console.log：不触发 WAGame errorReport，避免在原生回调里再次递归
    console.log(`[boot] 启动失败(${tag}): ${msg}`);
    try {
      _setBootGlobal('__bootError', msg);
      _setBootGlobal('__TK_BOOT_STAGE', 'boot_error');
      ctx.fillStyle = '#1a202c';
      ctx.fillRect(0, 0, screenWidth, screenHeight);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 16px "SourceHanSansSC"';
      ctx.fillText('游戏启动失败，请退出后重试', screenWidth / 2, screenHeight / 2 - 14);
      ctx.fillStyle = '#9ca3af';
      ctx.font = '12px "SourceHanSansSC"';
      ctx.fillText(msg.slice(0, 60), screenWidth / 2, screenHeight / 2 + 14);
    } catch (_) { /* 兜底绘制失败不再抛出 */ }
  }
}

function bootstrap() {
  _setBootGlobal('__TK_BOOT_STAGE', 'bootstrap');
  // ---- 运营数据埋点（v2.1 标准口径；配置见 src/net/PlatformConfig.js） ----
  // 看板口径：DAU/活跃 = login + app_launch 去重 player_id；新增 = register 去重。
  // 平台已把旧 game_start 兼容进 DAU，但新接入一律用标准事件名。
  // 此处玩家 ID 尚未就绪，事件先入队；Game.start 里账号初始化后绑定 uid 并统一 flush。
  tracker.track('app_launch', { scene: 'boot' });
  tracker.track('login', { scene: 'boot' });
  tracker.registerOnce();

  const game = new Game(canvas, ctx, screenWidth, screenHeight, safeArea);

  // 调试钩子：真机 vConsole / 自动化测试可通过 GameGlobal.__game / globalThis.__game 访问实例
  _setBootGlobal('__game', game);
  // IDE 专用：直接在 Console 修改当前账号存档数据（仅 devtools 平台安装）
  installDevProfileDebug(game);

  game.start().catch((err) => {
    // 只打 message：完整错误对象可能含循环引用，IDE console 钩子序列化时会无限递归
    console.error('[boot] 游戏启动失败:', err && err.message ? err.message : String(err));
    // 画布上绘制可见错误（真机黑屏排查第一现场）
    ctx.fillStyle = '#1a202c';
    ctx.fillRect(0, 0, screenWidth, screenHeight);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 16px "SourceHanSansSC"';
    ctx.fillText('游戏启动失败，请退出后重试', screenWidth / 2, screenHeight / 2 - 14);
    ctx.fillStyle = '#9ca3af';
    ctx.font = '12px "SourceHanSansSC"';
    const msg = String((err && err.message) || err).slice(0, 60);
    ctx.fillText(msg, screenWidth / 2, screenHeight / 2 + 14);
  });

  // ---- 被动分享（右上角菜单） ----
  // 打开「转发」和「分享到朋友圈」菜单开关
  if (typeof wx.showShareMenu === 'function') {
    wx.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
  }
  // 转发给好友：文案由 ShareSystem 按当前存档生成
  if (typeof wx.onShareAppMessage === 'function') {
    wx.onShareAppMessage(() => {
      try {
        tracker.track('share', { scene: 'menu_share' });
        return ShareSystem.getShareConfig({ scene: 'lobby' });
      } catch (e) {
        console.log('[boot] share config failed:', e && e.message ? e.message : String(e));
        return { title: '占地之王' };
      }
    });
  }
  // 分享到朋友圈（需要单独注册，否则菜单项无效）
  if (typeof wx.onShareTimeline === 'function') {
    wx.onShareTimeline(() => {
      try {
        tracker.track('share', { scene: 'timeline' });
        const cfg = ShareSystem.getShareConfig({ scene: 'lobby' });
        return { title: cfg.title, query: '' };
      } catch (e) {
        console.log('[boot] timeline share config failed:', e && e.message ? e.message : String(e));
        return { title: '占地之王', query: '' };
      }
    });
  }

  // ---- Android 物理返回键 ----
  // 语义：返回键先关闭打开的界面/窗口，主大厅再按才退出小游戏
  // (keyCode 27 = ESC；部分机型 Backspace 8)
  if (typeof wx.onKeyDown === 'function') {
    wx.onKeyDown((res) => {
      try {
        if (res.keyCode === 27 || res.keyCode === 8) {
          const r = game.tryBack();
          if (r === 'none') {
            // 主大厅：交还系统默认行为（退出小游戏）
            if (typeof wx.exitMiniProgram === 'function') wx.exitMiniProgram();
          }
        }
      } catch (e) {
        console.log('[boot] onKeyDown failed:', e && e.message ? e.message : String(e));
      }
    });
  }

  // ---- 切后台/锁屏时冲刷待推送的云存档 ----
  // 存档走 800ms 防抖；玩家可能在防抖窗口内直接杀进程或清本地数据。
  // 收到 onHide 立即发一次；仅微信云同步开启时注册，浏览器/Node 不受影响。
  if (globalThis.TK_CLOUD_ENABLED && typeof wx.onHide === 'function') {
    wx.onHide(() => {
      try { CloudClient.flushPush(); } catch (e) {
        console.log('[boot] onHide flushPush failed:', e && e.message ? e.message : String(e));
      }
    });
  }

  // ---- 切后台时销毁微信原生用户资料按钮 ----
  // UserInfoButton 是覆盖在 Canvas 上的原生层，不会随 canvas 一起隐藏；
  // 不在 onHide 清掉会残留到前台，出现「账号面板已关但按钮还在」。
  if (typeof wx.onHide === 'function') {
    wx.onHide(() => {
      try {
        // 3s 合并窗口内的档案字段变化立即补发，避免切后台丢最后一次资源变动
        if (typeof tracker.flushProfile === 'function') tracker.flushProfile();
        if (globalThis.__game && typeof globalThis.__game._destroyWxProfileButton === 'function') {
          globalThis.__game._destroyWxProfileButton();
        }
      } catch (e) {
        console.log('[boot] onHide cleanup failed:', e && e.message ? e.message : String(e));
      }
    });
  }

  return game;
}

// 真实微信才有 loadSubpackage；浏览器预览由 wx-shim 注入 __tkBrowser，
// Node 测试也没有此 API —— 两者都走同步启动，保持原有行为与测试契约。
const hasSubpackage = typeof wx !== 'undefined' && wx && wx.__tkBrowser !== true &&
  typeof wx.loadSubpackage === 'function';

if (hasSubpackage) {
  drawBootProgress(0);
  try {
    wx.loadSubpackage({
      name: 'art',
      progress(res) {
        let p = 0;
        if (res && typeof res.progress === 'number') p = res.progress / 100;
        else if (res && res.totalBytes > 0) p = res.loadedBytes / res.totalBytes;
        drawBootProgress(Math.max(0, Math.min(1, p)));
      },
      success() { safeBootstrap('subpackage:success'); },
      fail(err) {
        // 分包下载失败时仍启动游戏：资源层会静默降级到程序化绘制，不至于黑屏
        console.warn('[boot] art subpackage load failed, fallback to procedural art:', err && err.message ? err.message : String(err));
        safeBootstrap('subpackage:fail');
      },
    });
  } catch (err) {
    console.warn('[boot] wx.loadSubpackage threw, starting without subpackage:', err && err.message ? err.message : String(err));
    safeBootstrap('subpackage:threw');
  }
} else {
  safeBootstrap('sync');
}
