'use strict';

/**
 * IDE 账号数据面板 · 数据源与读写核心
 *
 * 数据来源（全部为本机微信开发者工具文件，只读登录态、不篡改登录身份）：
 *  1. IDE 登录微信账号：<User Data>/<hash>/WeappLocalData/localstorage_<hash>.json
 *     键名由同目录 hash_key_map_2.json 映射，取 reduxPersist:user。
 *  2. IDE 登录态服务：http://127.0.0.1:<port>/v2/islogin（官方只读接口）。
 *  3. 小游戏模拟器存档：<User Data>/<hash>/WeappSimulator/WeappStorage/
 *     storage_<appidHash>_<openid>.json，内部为 { "0": { key: { data, dataType } }, "2": {} }。
 *  4. 项目配置：<workspace>/project.config.json。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const ACCOUNTS_KEY = 'territory_king_accounts';
const PROFILE_PREFIX = 'territory_king_profile_';
const REDUX_USER_KEY = 'reduxPersist:user';
const REDUX_USER_FALLBACK_HASH = 'bb1f1c31590074019fb12d13fe40f221';
const DEFAULT_IDE_PORT = 44044;

const PROJECT_EDITABLE = ['appid', 'projectname', 'libVersion', 'compileType'];

function safeStat(file) {
  try {
    return fs.statSync(file);
  } catch (_) {
    return null;
  }
}

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

function parseJsonText(text) {
  try {
    return typeof text === 'string' ? JSON.parse(text) : null;
  } catch (_) {
    return null;
  }
}

function getUserDataDir(opts) {
  if (opts && opts.userDataDir) return opts.userDataDir;
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, '微信开发者工具', 'User Data'));
  }
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, '微信开发者工具', 'User Data'));
  }
  const home = os.homedir();
  candidates.push(path.join(home, 'AppData', 'Local', '微信开发者工具', 'User Data'));
  candidates.push(path.join(home, 'Library', 'Application Support', '微信开发者工具', 'User Data'));
  for (const dir of candidates) {
    if (safeStat(dir) && safeStat(dir).isDirectory()) return dir;
  }
  return null;
}

/** 列出 IDE 的 User Data 配置目录，按最近活跃排序 */
function listProfiles(userDataDir) {
  if (!userDataDir || !safeStat(userDataDir)) return [];
  const out = [];
  for (const name of fs.readdirSync(userDataDir)) {
    const dir = path.join(userDataDir, name);
    const st = safeStat(dir);
    if (!st || !st.isDirectory()) continue;
    const ideFile = path.join(dir, 'Default', '.ide');
    const localData = path.join(dir, 'WeappLocalData');
    const ideStat = safeStat(ideFile);
    const localStat = safeStat(localData);
    if (!ideStat && !localStat) continue;
    const port = ideStat ? parseInt(fs.readFileSync(ideFile, 'utf8').trim(), 10) : DEFAULT_IDE_PORT;
    const activeAt = Math.max(
      localStat ? localStat.mtimeMs : 0,
      ideStat ? ideStat.mtimeMs : 0
    );
    out.push({
      dir,
      name,
      port: Number.isFinite(port) && port > 0 ? port : DEFAULT_IDE_PORT,
      activeAt,
    });
  }
  return out.sort((a, b) => b.activeAt - a.activeAt);
}

/** 读取 IDE 登录微信账号信息（只读，绝不写回） */
function readIdeLogin(profileDir) {
  const localData = path.join(profileDir, 'WeappLocalData');
  const map = safeReadJson(path.join(localData, 'hash_key_map_2.json')) || {};
  const hash = Object.keys(map).find((k) => map[k] === REDUX_USER_KEY) || REDUX_USER_FALLBACK_HASH;
  const file = path.join(localData, 'localstorage_' + hash + '.json');
  const doc = safeReadJson(file);
  if (!doc) return null;
  const user = doc.currentUser || doc.loginUser || doc;
  return {
    nickName: user.nickName || doc.nickName || '',
    openid: user.openid || doc.openid || '',
    headUrl: user.headUrl || doc.headUrl || '',
    sex: user.sex || '',
    province: user.province || '',
    city: user.city || '',
    country: user.country || '',
    loginStatus: user.loginStatus || doc.loginStatus || '',
    isTourist: Boolean(user.isTourist),
    loginType: user.loginType,
    sourceFile: file,
  };
}

/** 查询 IDE 官方本地登录态接口 /v2/islogin */
function probeLoginApi(port, timeoutMs) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port: port || DEFAULT_IDE_PORT, path: '/v2/islogin', timeout: timeoutMs || 1500 },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          let parsed = null;
          try { parsed = JSON.parse(body); } catch (_) {}
          resolve({ ok: res.statusCode === 200 && Boolean(parsed && parsed.login), port, raw: parsed });
        });
      }
    );
    req.on('error', () => resolve({ ok: false, port, raw: null }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, port, raw: null }); });
  });
}

/**
 * 定位当前项目的小游戏模拟器存档文件。
 * 本项目特征：Storage 内同时存在 territory_king_accounts 与 territory_king_profile_*。
 */
function listArchives(profileDir, openid) {
  const dir = path.join(profileDir, 'WeappSimulator', 'WeappStorage');
  const st = safeStat(dir);
  if (!st || !st.isDirectory()) return [];
  const suffix = openid ? '_' + openid + '.json' : '.json';
  const candidates = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith('storage_') || !name.endsWith(suffix)) continue;
    const file = path.join(dir, name);
    const fst = safeStat(file);
    const doc = safeReadJson(file);
    const inner = doc && doc['0'];
    if (!inner || !Object.prototype.hasOwnProperty.call(inner, ACCOUNTS_KEY)) continue;
    const accounts = parseJsonText(inner[ACCOUNTS_KEY] && inner[ACCOUNTS_KEY].data);
    const accountId = accounts && accounts.current;
    const profileKey = PROFILE_PREFIX + accountId;
    const profileKeys = Object.keys(inner).filter((k) => k.startsWith(PROFILE_PREFIX));
    if (!profileKeys.length || !inner[profileKey] || !inner[profileKey].data) continue;
    candidates.push({ file, name, mtimeMs: fst ? fst.mtimeMs : 0, profileKeys, accountId, profileKey });
  }
  return candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function findArchive(profileDir, openid) {
  return listArchives(profileDir, openid)[0] || null;
}

function makeBackup(file, backupRoot) {
  const root = backupRoot || path.join(os.tmpdir(), 'kotc-ide-storage-backup');
  fs.mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(root, path.basename(file) + '.' + stamp + '.bak');
  fs.copyFileSync(file, target);
  return target;
}

/** 解析当前账号存档（不改动任何文件） */
function readProfileArchive(archiveFile) {
  const doc = safeReadJson(archiveFile);
  const inner = doc && doc['0'];
  if (!inner) throw new Error('存档文件格式异常：缺少 "0" 节点');
  const accRaw = inner[ACCOUNTS_KEY] && inner[ACCOUNTS_KEY].data;
  const accounts = accRaw ? parseJsonText(accRaw) || accRaw : null;
  const accountId = (accounts && accounts.current) || '';
  const profileKey = PROFILE_PREFIX + accountId;
  const profRaw = inner[profileKey] && inner[profileKey].data;
  const profile = profRaw ? parseJsonText(profRaw) || profRaw : null;
  if (!profile) throw new Error('未找到当前账号存档：' + profileKey);
  const accountEntry = accounts && Array.isArray(accounts.list)
    ? accounts.list.find((x) => x.id === accountId)
    : null;
  return {
    file: archiveFile,
    accounts,
    accountId,
    accountEntry,
    profileKey,
    profile,
    dataType: inner[profileKey].dataType || 'String',
  };
}

/**
 * 写回当前账号存档（保留 Storage 结构与其他 key，写入前自动备份）。
 * 注意：IDE 运行中可能在内存持有旧 Storage，写回后需在 IDE 点「编译」重新读档。
 */
function saveProfileArchive(archiveFile, profileKey, profile, backupRoot) {
  if (!profileKey || !profileKey.startsWith(PROFILE_PREFIX)) {
    throw new Error('只允许写入 ' + PROFILE_PREFIX + '* 账号存档');
  }
  const doc = safeReadJson(archiveFile);
  const inner = doc && doc['0'];
  if (!inner || !inner[profileKey]) throw new Error('存档 key 不存在：' + profileKey);
  if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) {
    throw new Error('存档必须是对象');
  }
  const backup = backupRoot === null ? null : makeBackup(archiveFile, backupRoot);
  inner[profileKey].data = JSON.stringify(profile);
  const tmp = archiveFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(doc), 'utf8');
  fs.renameSync(tmp, archiveFile);
  return { backup, file: archiveFile, profileKey };
}

function readProjectConfig(workspaceRoot) {
  const file = path.join(workspaceRoot, 'project.config.json');
  const doc = safeReadJson(file);
  if (!doc) throw new Error('未找到 project.config.json：' + file);
  return {
    file,
    doc,
    view: {
      appid: doc.appid || '',
      projectname: doc.projectname || '',
      libVersion: doc.libVersion || '',
      compileType: doc.compileType || '',
    },
  };
}

/** 白名单写回项目配置，其他字段（含 IDE 自动补齐字段）原样保留 */
function saveProjectConfig(workspaceRoot, changes, backupRoot) {
  const cfg = readProjectConfig(workspaceRoot);
  for (const key of PROJECT_EDITABLE) {
    if (Object.prototype.hasOwnProperty.call(changes, key)) {
      const val = String(changes[key] || '').trim();
      if (!val) throw new Error('字段不能为空：' + key);
      cfg.doc[key] = val;
    }
  }
  const backup = makeBackup(cfg.file, backupRoot);
  const tmp = cfg.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg.doc, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, cfg.file);
  return { backup, file: cfg.file };
}

const DEFAULT_6 = ['swordsman', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'];

/** 测试快捷预设：返回新 profile 对象，不直接落盘 */
function applyPreset(profile, name) {
  const next = JSON.parse(JSON.stringify(profile));
  if (name === 'rich') {
    next.gold = 999999;
    next.diamond = 999999;
    next.stardust = 999999;
    return next;
  }
  if (name === 'dragonling') {
    next.gold = 999999;
    next.diamond = 999999;
    next.stardust = 999999;
    next.collectedUnits = Object.assign({}, next.collectedUnits || {}, {
      dragonling: { level: 1, recruitCount: 0 },
    });
    next.deployment = Object.assign({}, next.deployment || {}, { units: DEFAULT_6.slice() });
    next.deployment.units[0] = 'dragonling';
    return next;
  }
  if (name === 'unlockAllUnits') {
    next.gold = 999999;
    next.diamond = 999999;
    next.stardust = 999999;
    next.collectedUnits = next.collectedUnits || {};
    const ids = [
      'dragonling', 'apprentice', 'swordsman', 'knight', 'berserker', 'archer',
      'crossbowman', 'pirate', 'paladin', 'mage', 'priest', 'goblin', 'orc',
    ];
    for (const id of ids) {
      if (!next.collectedUnits[id]) next.collectedUnits[id] = { level: 1, recruitCount: 0 };
    }
    return next;
  }
  throw new Error('未知预设：' + name);
}

/** 一次收齐面板所需全部数据 */
function collectSnapshot(options) {
  const opts = options || {};
  const userDataDir = getUserDataDir(opts);
  const profiles = listProfiles(userDataDir);
  const profileDir = opts.profileDir || (profiles[0] && profiles[0].dir);
  const ideLogin = profileDir ? readIdeLogin(profileDir) : null;
  const openid = ideLogin && ideLogin.openid;
  const archives = profileDir ? listArchives(profileDir, openid) : [];
  let archive = null;
  let profileData = null;
  for (const candidate of archives) {
    try {
      profileData = readProfileArchive(candidate.file);
      archive = candidate;
      break;
    } catch (_) {
      // 跳过损坏/旧版存档候选，继续找下一个
    }
  }
  const project = opts.workspaceRoot ? readProjectConfig(opts.workspaceRoot) : null;
  return {
    userDataDir,
    profileDir,
    ideProfiles: profiles.map((p) => ({ name: p.name, port: p.port, activeAt: p.activeAt })),
    ideLogin,
    archive: archive ? { file: archive.file, name: archive.name } : null,
    profile: profileData,
    project: project ? project.view : null,
    projectFile: project ? project.file : null,
  };
}

module.exports = {
  ACCOUNTS_KEY,
  PROFILE_PREFIX,
  REDUX_USER_KEY,
  REDUX_USER_FALLBACK_HASH,
  PROJECT_EDITABLE,
  DEFAULT_IDE_PORT,
  getUserDataDir,
  listProfiles,
  readIdeLogin,
  probeLoginApi,
  findArchive,
  listArchives,
  readProfileArchive,
  saveProfileArchive,
  makeBackup,
  readProjectConfig,
  saveProjectConfig,
  applyPreset,
  collectSnapshot,
};
