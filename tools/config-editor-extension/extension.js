'use strict';

/**
 * 占地之王 · 数值配置编辑器（IDE 扩展入口）
 * 命令面板运行「KOTC: 打开数值配置编辑器」或按 Ctrl+Alt+K 弹出窗口。
 * 窗口内保存 → lib/config-io.js 写回 config/*.json → 自动执行 build-config-js.mjs。
 */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const io = require('./lib/config-io');
const labels = require('./lib/field-labels');

let currentPanel = null;
let queue = Promise.resolve();

function enqueue(task) {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}

function resolveRoot(context) {
  const folders = vscode.workspace && vscode.workspace.workspaceFolders;
  if (folders && folders.length) {
    const p = folders[0].uri.fsPath;
    if (fs.existsSync(path.join(p, 'config'))) return p;
  }
  const legacy = vscode.workspace && vscode.workspace.rootPath;
  if (legacy && fs.existsSync(path.join(legacy, 'config'))) return legacy;
  // 兼容把扩展直接放进项目目录的情况
  let dir = context.extensionPath;
  while (dir && path.dirname(dir) !== dir) {
    if (fs.existsSync(path.join(dir, 'config'))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

function getHtml(context) {
  const file = path.join(context.extensionPath, 'media', 'index.html');
  return fs.readFileSync(file, 'utf8');
}

function activate(context) {
  const open = vscode.commands.registerCommand('kotcConfigEditor.open', () => {
    if (currentPanel) {
      currentPanel.reveal(vscode.ViewColumn.One);
      return;
    }
    const root = resolveRoot(context);
    if (!root) {
      vscode.window.showErrorMessage('未找到项目 config 目录：请在微信开发者工具中打开占地之王项目根目录后重试。');
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'kotcConfigEditor',
      '数值配置编辑器',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    currentPanel = panel;
    panel.webview.html = getHtml(context);
    // 中文字段标签字典：注入给渲染层，参数显示为「中文（key）」并提供悬浮说明兜底
    panel.webview.postMessage({ type: 'labels', labels: labels.LABELS });

    panel.webview.onDidReceiveMessage((msg) => {
      enqueue(async () => {
        switch (msg && msg.type) {
          case 'list': {
            const files = io.listConfigs(root);
            panel.webview.postMessage({ type: 'files', files, root });
            break;
          }
          case 'read': {
            const raw = io.readConfig(root, msg.name);
            panel.webview.postMessage({ type: 'file', name: msg.name, raw });
            break;
          }
          case 'save': {
            const result = await io.saveConfig(root, msg.name, msg.raw);
            panel.webview.postMessage({
              type: 'saved',
              name: msg.name,
              buildOk: result.buildOk,
              buildOutput: result.buildOutput,
              backup: result.backup,
            });
            if (msg.reload !== false) {
              panel.webview.postMessage({
                type: 'file',
                name: msg.name,
                raw: io.readConfig(root, msg.name),
                forceReload: true,
              });
            }
            break;
          }
          case 'openSource': {
            const target = path.join(root, 'config', msg.name);
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
            await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside || vscode.ViewColumn.Two);
            break;
          }
          default:
            break;
        }
      }).catch((e) => {
        panel.webview.postMessage({ type: 'error', message: e && e.message ? e.message : String(e) });
      });
    });

    panel.onDidDispose(() => { currentPanel = null; });
    context.subscriptions.push(panel);
  });
  context.subscriptions.push(open);
}

function deactivate() {}

module.exports = { activate, deactivate, resolveRoot };
