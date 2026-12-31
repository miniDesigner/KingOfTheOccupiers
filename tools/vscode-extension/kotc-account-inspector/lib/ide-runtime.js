'use strict';

/**
 * 通过微信开发者工具官方 MCP 通道，在模拟器运行时执行 JS。
 * 直接写 wx.setStorageSync（或优先 __TK_DEBUG.patch），避免外部改磁盘文件被 IDE 内存缓存覆盖。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const CLI_REL = 'resources/app.asar.unpacked/js/common/cli/skill-index.js';
let unavailableUntil = 0;

function findIdeInstallDir() {
  // 扩展若运行在微信开发者工具内，process.execPath 即安装目录下的 Electron 可执行文件
  if (process.execPath) {
    const dir = path.dirname(process.execPath);
    if (fs.existsSync(path.join(dir, CLI_REL))) return dir;
  }
  const candidates = [
    process.env.WECHAT_DEVTOOLS_INSTALL_DIR,
    'E:/微信web开发者工具',
    'C:/Program Files (x86)/微信web开发者工具',
    'C:/Program Files/微信web开发者工具',
    path.join(os.homedir(), 'AppData/Local/微信开发者工具'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, CLI_REL))) return dir;
  }
  return null;
}

function findElectronExe(ideDir) {
  if (!ideDir || !fs.existsSync(ideDir)) return null;
  const skip = /^(node|node-18|wxfilewatcher|wxfilewatcher_x64|notification_helper|wechatdevtools)\.exe$/i;
  const files = fs.readdirSync(ideDir).filter((f) => /\.exe$/i.test(f) && !skip.test(f));
  for (const f of files) {
    try {
      if (fs.statSync(path.join(ideDir, f)).size > 50000000) return path.join(ideDir, f);
    } catch (_) {}
  }
  return null;
}

function readMcpToken(profileDir) {
  const file = path.join(profileDir, 'Default', 'mcp.json');
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
  const cfg = doc && doc.mcpServers && doc.mcpServers['wechat-devtools'];
  if (!cfg || !Array.isArray(cfg.args)) return null;
  const arg = cfg.args.find((a) => typeof a === 'string' && a.startsWith('--token='));
  return arg ? arg.slice('--token='.length) : null;
}

/**
 * 调用微信开发者工具官方 CLI 工具（与 wechatide.cmd 等效，绕过 .cmd 以兼容 Node 20+）。
 * 走 -c <clientName> 授权通道，首次使用若 IDE 弹授权窗口需点「允许」。
 */
function callTool(options) {
  if (Date.now() < unavailableUntil) {
    return Promise.reject(new Error('IDE 运行时暂不可用（模拟器未启动或未打开本项目）'));
  }
  const ideDir = findIdeInstallDir();
  const electron = findElectronExe(ideDir);
  if (!ideDir || !electron) return Promise.reject(new Error('未找到微信开发者工具安装目录（可设 WECHAT_DEVTOOLS_INSTALL_DIR）'));

  const cli = path.join(ideDir, CLI_REL);
  const bootstrap = 'const e=process.argv[1],a=process.argv.slice(2).filter(function(x){return x!==\'--electron\'});'
    + 'if(!process.env.cwd)process.env.cwd=process.cwd();'
    + 'process.argv=[process.execPath,e,\'--electron\'].concat(a);require(e)';
  const clientName = options.clientName || 'CodeBuddy';
  const args = ['-e', bootstrap, cli, '-c', clientName, options.tool];
  for (const [k, v] of Object.entries(options.arguments || {})) {
    args.push('--' + k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const child = spawn(electron, args, {
    cwd: ideDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ELECTRON: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) {}
      unavailableUntil = Date.now() + 15000;
      reject(new Error('IDE 调用超时（若 IDE 弹出授权窗口，请先点允许）'));
    }, options.timeoutMs || 6000);

    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('exit', () => {
      clearTimeout(timer);
      const start = stdout.indexOf('{');
      const end = stdout.lastIndexOf('}');
      if (start < 0 || end <= start) {
        unavailableUntil = Date.now() + 15000;
        return reject(new Error('IDE 未返回 JSON：' + (stderr || stdout).slice(-300)));
      }
      let doc;
      try { doc = JSON.parse(stdout.slice(start, end + 1)); } catch (e) {
        unavailableUntil = Date.now() + 15000;
        return reject(new Error('IDE 输出解析失败：' + e.message));
      }
      const res = doc && doc.result;
      if (!doc.ok && /cant find runtimeid|Failed to connect to WechatIDE|abort/i.test(JSON.stringify(doc))) {
        unavailableUntil = Date.now() + 15000;
      }
      if (res && res.status === 'pending') {
        return reject(new Error('IDE 需要一次性授权：请在微信开发者工具弹出的授权窗口点「允许」，然后重试'));
      }
      if (!doc.ok || !res || !res.success) {
        return reject(new Error('IDE 执行失败：' + JSON.stringify(res || doc).slice(0, 400)));
      }
      resolve(res.result);
    });
  });
}

function callEvaluate(options) {
  return callTool({
    ...options,
    tool: 'automation_evaluate',
    arguments: { project: options.project, 'fn-source': options.fnSource },
  });
}

function refreshSimulator(options) {
  return callTool({
    ...options,
    tool: 'simulator_refresh',
    arguments: { project: options.project },
  });
}

/** 在 IDE 运行时写入当前账号存档：优先通过命令信箱让游戏主域 __TK_DEBUG.patch 执行 */
function writeRuntimeProfile(options) {
  const key = JSON.stringify(options.profileKey);
  const data = JSON.stringify(options.profile);
  const cmdKey = JSON.stringify('territory_king_debug_cmd');
  const ackKey = JSON.stringify('territory_king_debug_ack');
  const id = 'p' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const dispatchFn = 'function(){wx.setStorageSync(' + cmdKey
    + ',{op:\'patch\',id:\'' + id + '\',profile:' + data + '});return true;}';
  const ackFn = 'function(){return wx.getStorageSync(' + ackKey + ')||null;}';
  const fallbackFn = 'function(){wx.setStorageSync(' + key + ',' + data
    + ');var c=wx.getStorageSync(' + key + ')||{};return {ok:true,via:\'wx.setStorageSync\',gold:c.gold};}';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  return callEvaluate({
    project: options.project,
    profileDir: options.profileDir,
    fnSource: dispatchFn,
    timeoutMs: options.timeoutMs,
  }).then(async () => {
    for (let i = 0; i < 3; i++) {
      await sleep(700);
      const ack = await callEvaluate({
        project: options.project,
        profileDir: options.profileDir,
        fnSource: ackFn,
        timeoutMs: options.timeoutMs,
      });
      if (ack && ack.id === id) {
        if (!ack.ok) throw new Error('IDE 主域执行 patch 失败：' + ack.error);
        return { ok: true, via: '__TK_DEBUG.patch', gold: ack.gold };
      }
    }
    // 主域未安装新版调试钩子时退回直写 Storage（需重新编译读档）
    return callEvaluate({
      project: options.project,
      profileDir: options.profileDir,
      fnSource: fallbackFn,
      timeoutMs: options.timeoutMs,
    });
  });
}

/** 读取 IDE 运行时当前账号存档（用于核对内存与磁盘是否一致） */
function readRuntimeProfile(options) {
  const key = JSON.stringify(options.profileKey);
  const fnSource = 'function(){return wx.getStorageSync(' + key + ')||null;}';
  return callEvaluate({
    project: options.project,
    profileDir: options.profileDir,
    fnSource,
    timeoutMs: options.timeoutMs,
  });
}

module.exports = {
  findIdeInstallDir,
  findElectronExe,
  readMcpToken,
  callTool,
  callEvaluate,
  refreshSimulator,
  writeRuntimeProfile,
  readRuntimeProfile,
};
