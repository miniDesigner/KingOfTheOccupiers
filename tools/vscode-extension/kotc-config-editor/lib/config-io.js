'use strict';

/**
 * 配置读写核心（纯 Node，无 vscode 依赖，可独立测试）
 * 保存流程：备份原 JSON → 写回 JSON → 执行 tools/build-config-js.mjs 重建 config/*.js
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const SAFE_NAME = /^[A-Za-z0-9_-]+\.json$/;

function assertName(name) {
  if (typeof name !== 'string' || !SAFE_NAME.test(name)) {
    throw new Error(`非法配置文件名: ${String(name)}（只允许 名称.json，禁止路径分隔符）`);
  }
}

function configDir(root) {
  const dir = path.join(root, 'config');
  if (!fs.existsSync(dir)) throw new Error(`找不到配置目录: ${dir}`);
  return dir;
}

function listConfigs(root) {
  const dir = configDir(root);
  return fs.readdirSync(dir)
    .filter((n) => n.endsWith('.json') && SAFE_NAME.test(n))
    .map((name) => {
      const st = fs.statSync(path.join(dir, name));
      return { name, size: st.size, mtime: st.mtimeMs };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readConfig(root, name) {
  assertName(name);
  const full = path.join(configDir(root), name);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error(`配置不存在: ${name}`);
  return fs.readFileSync(full, 'utf8');
}

function parseConfig(text, name) {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('顶层必须是对象');
    }
    return data;
  } catch (e) {
    throw new Error(`${name} 解析失败: ${e.message}`);
  }
}

/**
 * 保存配置并重建 .js
 * @returns {Promise<{ok:true, backup:string, buildOk:boolean, buildOutput:string}>}
 */
async function saveConfig(root, name, text, options = {}) {
  assertName(name);
  const data = parseConfig(text, name);
  const dir = configDir(root);
  const full = path.join(dir, name);
  if (!fs.existsSync(full)) throw new Error(`配置不存在: ${name}`);

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const backupDir = path.join(root, '.workbuddy', 'backups', `config-editor-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, name);
  fs.copyFileSync(full, backup);

  fs.writeFileSync(full, JSON.stringify(data, null, 2) + '\n', 'utf8');

  if (options.build === false) {
    return { ok: true, backup, buildOk: true, buildOutput: '（跳过构建）' };
  }

  const script = path.join(root, 'tools', 'build-config-js.mjs');
  if (!fs.existsSync(script)) {
    return { ok: true, backup, buildOk: false, buildOutput: `找不到构建脚本: ${script}` };
  }
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script], {
      cwd: root,
      maxBuffer: 4 * 1024 * 1024,
      timeout: 60000,
    });
    return { ok: true, backup, buildOk: true, buildOutput: (stdout + stderr).trim() };
  } catch (e) {
    const out = ((e.stdout || '') + (e.stderr || '') + (e.message || '')).trim();
    return { ok: true, backup, buildOk: false, buildOutput: out };
  }
}

module.exports = { assertName, listConfigs, readConfig, parseConfig, saveConfig };
