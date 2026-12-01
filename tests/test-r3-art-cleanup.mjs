// R3 未上屏 UI 占位图清理守护（2026-12-01 建立）
// 榜单行 3 / 任务条目 3 / 十连 2 / 账号行 2 共 10 张图确认零调用，
// 已从资源清单、资源映射、装饰层配置、生成器规则与文档缩略图中同步移除。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const DELETED = [
  'ui/rank_row_normal', 'ui/rank_row_self', 'ui/rank_empty',
  'ui/quest_item_claimable', 'ui/quest_item_claimed', 'ui/quest_item_progress',
  'ui/gacha_ten_summary', 'ui/gacha_ten',
  'ui/account_row_current', 'ui/account_row_normal',
];

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf-8');
const csvSrc = read('assets/PLACEHOLDER-MANIFEST.csv');
const manifestSrc = read('src/system/ArtManifest.js');
const layerSrc = read('src/system/ArtLayer.js');
const rsSrc = read('src/system/RenderSystem.js');
const genLayerSrc = read('tools/gen-art-layer.mjs');
const docsSrc = read('tools/build-ui-docs-html.py');

test('10 张已删占位图文件与清单条目均不存在', () => {
  for (const key of DELETED) {
    const rel = key + (key === 'ui/rank_empty' ? '.png' : '.9.png');
    assert(!existsSync(new URL('../assets/' + rel, import.meta.url)), `${rel} 文件已删`);
    assert(!csvSrc.includes(rel), `${rel} 已从清单移除`);
    assert(!manifestSrc.includes(`"${key}"`), `${key} 已从资源映射移除`);
  }
});

test('装饰层不再登记已删 key，四个死选择器已移除', () => {
  for (const key of DELETED) {
    assert(!layerSrc.includes(`'${key}'`), `ArtLayer 不再登记 ${key}`);
  }
  for (const fn of ['pick_questItem', 'pick_rankRow', 'pick_accountRow', 'pick_gachaUi']) {
    assert(!layerSrc.includes(`export function ${fn}(`), `${fn} 已移除`);
    assert(!rsSrc.includes(fn), `RenderSystem 不再 import ${fn}`);
    assert(!genLayerSrc.includes(`['${fn.slice(5)}',`), `生成器不再产出 ${fn}`);
  }
});

test('生成器与文档缩略图配置不会复活已删资源', () => {
  assert(!genLayerSrc.includes('ui/rank_'), '生成器无榜单行规则');
  assert(!genLayerSrc.includes('ui/quest_item_'), '生成器无任务条目规则');
  assert(!genLayerSrc.includes('ui/account_row_'), '生成器无账号行规则');
  assert(!genLayerSrc.includes('gacha_ten'), '生成器无十连图规则');
  assert(!docsSrc.includes('quest_item_claimable'), '文档缩略图配置已移除');
  assert(!docsSrc.includes('rank_row_self'), '文档缩略图配置已移除');
  assert(!docsSrc.includes('account_row_current'), '文档缩略图配置已移除');
});
