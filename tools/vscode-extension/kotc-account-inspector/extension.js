'use strict';

/**
 * 占地之王 · IDE 账号数据面板（VSCode / CodeBuddy 扩展入口）
 * 命令面板运行「KOTC: 打开 IDE 账号数据面板」或按 Ctrl+Alt+I。
 * 只读 IDE 登录账号信息；游戏存档与项目配置可编辑，写回前自动备份。
 */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const data = require('./lib/ide-data');
const runtime = require('./lib/ide-runtime');

let currentPanel = null;
let queue = Promise.resolve();

function enqueue(task) {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}

function resolveWorkspace(context) {
  const folders = vscode.workspace && vscode.workspace.workspaceFolders;
  if (folders && folders.length) {
    const p = folders[0].uri.fsPath;
    if (fs.existsSync(path.join(p, 'project.config.json'))) return p;
  }
  const legacy = vscode.workspace && vscode.workspace.rootPath;
  if (legacy && fs.existsSync(path.join(legacy, 'project.config.json'))) return legacy;
  let dir = context.extensionPath;
  while (dir && path.dirname(dir) !== dir) {
    if (fs.existsSync(path.join(dir, 'project.config.json'))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

function getWebviewHtml(context, nonce) {
  const file = path.join(context.extensionPath, 'media', 'index.html');
  return fs.readFileSync(file, 'utf8').replace(/__NONCE__/g, nonce);
}

function makeNonce() {
  let s = '';
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function activate(context) {
  const open = vscode.commands.registerCommand('kotcAccountInspector.open', () => {
    if (currentPanel) {
      currentPanel.reveal(vscode.ViewColumn.One);
      return;
    }
    const root = resolveWorkspace(context);
    const backupRoot = root ? path.join(root, '.backup', 'ide-storage') : null;
    const panel = vscode.window.createWebviewPanel(
      'kotcAccountInspector',
      'IDE 账号数据面板',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    currentPanel = panel;
    panel.webview.html = getWebviewHtml(context, makeNonce());

    async function sendSnapshot() {
      const snapshot = data.collectSnapshot({ workspaceRoot: root });
      const port = snapshot.profileDir
        ? parseInt(fs.readFileSync(path.join(snapshot.profileDir, 'Default', '.ide'), 'utf8').trim(), 10)
        : data.DEFAULT_IDE_PORT;
      const loginApi = await data.probeLoginApi(port);
      // 以 IDE 运行时存档为准（模拟器内存可能与磁盘不同步）
      let runtimeOk = false;
      if (root && snapshot.profileDir && snapshot.profile && snapshot.profile.profileKey) {
        try {
          const live = await runtime.readRuntimeProfile({
            project: root,
            profileDir: snapshot.profileDir,
            profileKey: snapshot.profile.profileKey,
          });
          if (live && typeof live === 'object') {
            snapshot.profile.profile = live;
            runtimeOk = true;
          }
        } catch (_) {
          // IDE 未开模拟器或未授权时退回磁盘快照
        }
      }
      panel.webview.postMessage({
        type: 'snapshot',
        data: snapshot,
        loginApi: { ok: loginApi.ok, port: loginApi.port },
        runtimeOk,
        backupRoot,
      });
    }

    panel.webview.onDidReceiveMessage((msg) => {
      enqueue(async () => {
        switch (msg && msg.type) {
          case 'refresh':
            await sendSnapshot();
            break;
          case 'openConfigEditor': {
            // 一键唤起原「占地之王 · 数值配置编辑器」（Ctrl+Alt+K），避免扩展列表刷新异常时找不到入口
            const all = vscode.commands.getCommands
              ? await vscode.commands.getCommands(true)
              : [];
            if (all && all.indexOf('kotcConfigEditor.open') >= 0) {
              await vscode.commands.executeCommand('kotcConfigEditor.open');
            } else {
              panel.webview.postMessage({
                type: 'notice',
                message: '数值配置编辑器尚未注册，请完全退出微信开发者工具后重新打开项目。',
              });
            }
            break;
          }
          case 'saveProfile':
          case 'preset': {
            if (!root) throw new Error('未定位到项目根目录');
            const snap = data.collectSnapshot({ workspaceRoot: root });
            if (!snap.profile || !snap.profile.profileKey) throw new Error('未找到当前账号存档');
            const next = msg.type === 'preset'
              ? data.applyPreset(snap.profile.profile, msg.name)
              : msg.profile;
            // 先给磁盘存档做备份
            const backup = data.makeBackup(snap.profile.file, backupRoot);
            let res = null;
            let runtimeError = null;
            // 运行时优先：通过 IDE 主域信箱写入，避免模拟器内存缓存覆盖
            try {
              res = await runtime.writeRuntimeProfile({
                project: root,
                profileDir: snap.profileDir,
                profileKey: snap.profile.profileKey,
                profile: next,
              });
            } catch (e) {
              runtimeError = e && e.message ? e.message : String(e);
            }
            // 无论走哪条通道，都把磁盘缓存对齐为同一份（IDE 未启动模拟器时磁盘即唯一存档）
            data.saveProfileArchive(snap.profile.file, snap.profile.profileKey, next, null);
            let refreshed = false;
            let needCompile = !(res && res.via === '__TK_DEBUG.patch');
            // 仅运行时可用但退回直写 Storage 时才尝试刷新模拟器（运行时整体不可用时跳过，避免二次等待）
            if (msg.refresh !== false && res && needCompile) {
              try {
                await runtime.refreshSimulator({ project: root, profileDir: snap.profileDir });
                refreshed = true;
                needCompile = false;
              } catch (_) {
                // 刷新失败不否定写入，由面板提示手动点编译
              }
            }
            panel.webview.postMessage({
              type: 'saved',
              scope: msg.type === 'preset' ? 'preset' : 'profile',
              preset: msg.name,
              backup,
              via: (res && res.via) || 'disk',
              gold: next && next.gold,
              refreshed,
              needCompile,
              runtimeError,
            });
            await sendSnapshot();
            break;
          }
          case 'saveProject': {
            if (!root) throw new Error('未定位到项目根目录');
            const res = data.saveProjectConfig(root, msg.changes || {}, backupRoot);
            panel.webview.postMessage({ type: 'saved', scope: 'project', backup: res.backup });
            await sendSnapshot();
            break;
          }
          case 'openFile': {
            if (!msg.file || !fs.existsSync(msg.file)) throw new Error('文件不存在：' + msg.file);
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(msg.file));
            await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside || vscode.ViewColumn.Two);
            break;
          }
          case 'copyText': {
            await vscode.env.clipboard.writeText(String(msg.text || ''));
            panel.webview.postMessage({ type: 'notice', message: '已复制到剪贴板' });
            break;
          }
          default:
            break;
        }
      }).catch((e) => {
        panel.webview.postMessage({ type: 'error', message: e && e.message ? e.message : String(e) });
      });
    });

    sendSnapshot().catch((e) => {
      panel.webview.postMessage({ type: 'error', message: e && e.message ? e.message : String(e) });
    });

    panel.onDidDispose(() => { currentPanel = null; });
    context.subscriptions.push(panel);
  });
  context.subscriptions.push(open);
}

function deactivate() {}

module.exports = { activate, deactivate, resolveWorkspace };
