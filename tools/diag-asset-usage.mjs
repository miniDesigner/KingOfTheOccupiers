/**
 * 资源使用审计（diag 前缀，不纳入 node --test tests/test-*.mjs 通配）
 *
 * 用途：对比 assets/ 实际文件与「运行时源码引用」，找出疑似未使用资源。
 * 用法：node tools/diag-asset-usage.mjs
 *
 * 判定口径：
 *  1) exact  —— 资源 key/路径以完整 token 出现在 src/、preview/、game.js、config/ 中
 *  2) prefix —— 资源 key 命中 ART_PREFIXES 中某个前缀，且该前缀在运行时被引用
 *  3) support—— 仅出现在清单/工具/测试/文档中（不算运行时使用）
 *  4) unused —— 任何位置都未出现
 *
 * 注意：本脚本只做静态初筛，输出的是「候选」，删除前必须人工复核动态拼接与位图回退。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const rel = (p) => relative(ROOT, p).replace(/\\/g, '/');

function walk(dir, exts = null) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p, exts));
    else if (!exts || exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

function textOf(paths) {
  return paths.map((p) => readFileSync(p, 'utf-8')).join('\n');
}

// assets 文件（排除清单与分包入口桩）
const assetFiles = walk(ASSETS).filter(
  (p) => !p.endsWith('PLACEHOLDER-MANIFEST.csv') && !p.endsWith('game.js')
);

// 运行时文本（真正会决定绘制/播放的代码与配置）
const runtimePaths = [
  // ArtManifest.js 只是清单镜像，列出全部 key 并不代表使用，必须排除
  ...walk(join(ROOT, 'src'), ['.js']).filter((p) => !p.endsWith('ArtManifest.js')),
  ...walk(join(ROOT, 'preview'), ['.js', '.html']),
  join(ROOT, 'game.js'),
  ...walk(join(ROOT, 'config'), ['.json']),
].filter((p) => statSync(p).isFile());
const runtime = textOf(runtimePaths);

// 辅助文本（清单、工具、测试、文档）：只用于判定「是否曾经被登记」
const support = textOf([
  ...walk(join(ROOT, 'tools'), ['.mjs', '.js', '.py']),
  ...walk(join(ROOT, 'tests'), ['.mjs']),
  ...walk(join(ROOT, 'docs'), ['.md', '.html', '.csv']),
  join(ROOT, 'assets/PLACEHOLDER-MANIFEST.csv'),
]);

// 解析 ArtManifest.js 的 ART_PREFIXES（键名 + 前缀值）
const manifestSrc = readFileSync(join(ROOT, 'src/system/ArtManifest.js'), 'utf-8');
function parseManifestObj(name) {
  const block = manifestSrc.match(new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\n\\};`))?.[1] || '';
  return [...block.matchAll(/"(\w+)":\s*"([^"]+)"/g)].map((m) => ({ name: m[1], value: m[2] }));
}
const prefixes = parseManifestObj('ART_PREFIXES');
const hooks = parseManifestObj('ART_HOOKS');
const activePrefixes = prefixes.filter(
  (p) => runtime.includes(`ART_PREFIXES.${p.name}`) || runtime.includes(p.value)
);
const activeHooks = hooks.filter(
  (h) => runtime.includes(`ART_HOOKS.${h.name}`)
);

// 背景常量入口：SCREEN_BG / RESULT_BG / LOADING_BG / LOADING_LOGO
const constKeys = new Set();
for (const name of ['SCREEN_BG', 'RESULT_BG']) {
  const block = manifestSrc.match(new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\n\\};`))?.[1] || '';
  for (const m of block.matchAll(/:\s*"(bg\/[^"]+)"/g)) constKeys.add(m[1]);
}
for (const name of ['LOADING_BG', 'LOADING_LOGO']) {
  const m = manifestSrc.match(new RegExp(`export const ${name} = "(bg\/[^"]+)"`));
  if (m) constKeys.add(m[1]);
}
const constActive = ['SCREEN_BG', 'RESULT_BG', 'LOADING_BG', 'LOADING_LOGO']
  .some((n) => runtime.includes(n));

/** 完整 token 匹配：避免 ui/card 误命中 ui/card_empty */
function hasToken(text, token) {
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_./-])${esc}(?![A-Za-z0-9_./-])`, 'm').test(text);
}

const rows = assetFiles.map((p) => {
  const pathRel = rel(p).replace(/^assets\//, '');
  const key = pathRel.replace(/(\.9)?\.(png|jpg|jpeg|mp3|ttf)$/i, '');
  const full = 'assets/' + pathRel;
  const exact = [key, pathRel, full].some((k) => hasToken(runtime, k));
  const prefixHit = activePrefixes.find((p) => key.startsWith(p.value));
  const hookHit = activeHooks.find((h) => h.value === key);
  const byConst = constActive && constKeys.has(key);
  const supportHit = [key, pathRel, full].some((k) => hasToken(support, k));
  return {
    path: pathRel,
    size: statSync(p).size,
    exact,
    prefix: prefixHit?.name || '',
    hook: hookHit?.name || '',
    constant: byConst,
    support: supportHit,
  };
});

const exact = rows.filter((r) => r.exact);
const prefixOnly = rows.filter((r) => !r.exact && r.prefix);
const hookOnly = rows.filter((r) => !r.exact && !r.prefix && r.hook);
const constOnly = rows.filter((r) => !r.exact && !r.prefix && !r.hook && r.constant);
const supportOnly = rows.filter((r) => !r.exact && !r.prefix && !r.hook && !r.constant && r.support);
const unused = rows.filter((r) => !r.exact && !r.prefix && !r.hook && !r.constant && !r.support);

const kb = (n) => (n / 1024).toFixed(0) + 'KB';
console.log(`[asset-usage] 文件 ${rows.length} | exact ${exact.length} | prefixOnly ${prefixOnly.length} | hookOnly ${hookOnly.length} | constOnly ${constOnly.length} | supportOnly ${supportOnly.length} | unused ${unused.length}`);
console.log(`  活跃前缀(${activePrefixes.length}/${prefixes.length}): ${activePrefixes.map((p) => `${p.name}=${p.value}`).join(', ')}`);
console.log(`  活跃钩子(${activeHooks.length}/${hooks.length}): ${activeHooks.map((h) => `${h.name}=${h.value}`).join(', ')}`);
for (const [title, list] of [['HOOK-ONLY（仅钩子引用，需确认分支是否可达）', hookOnly], ['SUPPORT-ONLY（仅清单/工具/测试/文档）', supportOnly], ['UNUSED（全无引用）', unused]]) {
  console.log(`\n=== ${title} (${list.length}) ===`);
  for (const r of list.sort((a, b) => a.path.localeCompare(b.path))) console.log(`  ${kb(r.size).padStart(8)}  ${r.path}`);
}
console.log(`\n=== PREFIX-ONLY（仅前缀可达，需确认序号是否齐全）(${prefixOnly.length}) ===`);
for (const r of prefixOnly.sort((a, b) => a.path.localeCompare(b.path))) console.log(`  ${r.prefix.padEnd(14)} ${r.path}`);
