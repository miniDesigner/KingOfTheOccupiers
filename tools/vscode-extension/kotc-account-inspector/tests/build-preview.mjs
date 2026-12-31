// 生成脱敏的面板 UI 预览页（不依赖 VSCode Webview 运行时）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.dirname(dir);
const projectRoot = path.resolve(extDir, '../../..');
const nonce = 'previewnonce123456';
const Q = String.fromCharCode(39);

let html = fs.readFileSync(path.join(extDir, 'media', 'index.html'), 'utf8').replace(/__NONCE__/g, nonce);

const mockSnapshot = {
  snapshot: {
    userDataDir: 'C:/Users/.../AppData/Local/微信开发者工具/User Data',
    profileDir: 'C:/Users/.../AppData/Local/微信开发者工具/User Data/ed8461...',
    ideLogin: {
      nickName: '测试领主（脱敏预览）',
      openid: 'o6zAJs-*********************',
      headUrl: '',
      sex: 'male',
      province: 'Guangdong',
      city: 'Guangzhou',
      loginStatus: 'SUCCESS',
      isTourist: false,
    },
    archive: {
      file: 'C:/Users/.../WeappSimulator/WeappStorage/storage_1829280690_****.json',
      name: 'storage_1829280690_****.json',
    },
    profile: {
      file: 'storage_1829280690_****.json',
      accountId: 'acc_default',
      profileKey: 'territory_king_profile_acc_default',
      profile: {
        gold: 21,
        diamond: 2300,
        stardust: 53,
        collectedUnits: {
          apprentice: {}, knight: {}, archer: {}, berserker: {}, crossbowman: {}, paladin: {},
        },
        deployment: {
          units: ['apprentice', 'knight', 'berserker', 'pirate', 'crossbowman', 'paladin'],
        },
        totalGames: 3,
        totalWins: 0,
      },
    },
    project: {
      appid: 'wxd68a1ef6432527b3',
      projectname: 'kingoftheoccupiers',
      libVersion: '3.18.3',
      compileType: 'game',
    },
    projectFile: path.join(projectRoot, 'project.config.json').replace(/\\/g, '/'),
  },
  loginApi: { ok: true, port: 44044 },
  backupRoot: path.join(projectRoot, '.backup', 'ide-storage').replace(/\\/g, '/'),
};

const inject = `<script nonce="${nonce}">window.acquireVsCodeApi=()=>({postMessage:()=>{}});window.__mockSnapshot=${JSON.stringify(mockSnapshot)};</script>`;
html = html.replace('<body>', `<body>\n${inject}`);
const refreshCall = `post({ type: ${Q}refresh${Q} });`;
if (!html.includes(refreshCall)) throw new Error('未找到 refresh 调用');
const idx = html.lastIndexOf(refreshCall);
if (idx < 0) throw new Error('未找到初始化 refresh 调用');
html = html.slice(0, idx) +
  `window.dispatchEvent(new MessageEvent(${Q}message${Q},{data:{type:${Q}snapshot${Q},...window.__mockSnapshot}}));` +
  html.slice(idx + refreshCall.length);

const out = path.join(projectRoot, 'preview', 'kotc-account-inspector.html');
fs.writeFileSync(out, html, 'utf8');
console.log('preview written:', out, html.length);
