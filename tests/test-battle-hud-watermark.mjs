// 战斗界面水印占位图拦截的源码级守护（2026-11-24 建立，2026-11-30 更新）
// 原 hud_top/bottom/hp/synergy、tutorial_card 图片已随资源清理删除；
// 这里改为断言它们不再复活到拦截集合与生成脚本，同时保留瞬时特效拦截。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rsSrc = readFileSync(new URL('../src/system/RenderSystem.js', import.meta.url), 'utf-8');
const alSrc = readFileSync(new URL('../src/system/ArtLayer.js', import.meta.url), 'utf-8');
const genSrc = readFileSync(new URL('../tools/gen-art-layer.mjs', import.meta.url), 'utf-8');

const DELETED_WATERMARK_KEYS = [
  'ui/hud_top', 'ui/hud_bottom', 'ui/hud_hp', 'ui/hud_synergy', 'ui/tutorial_card',
];
// 不该常驻在棋盘中央的斜线 X 特效（瞬时事件特效，非氛围装饰）
const TRANSIENT_FX = ['effects/combat_crit', 'effects/combat_hit'];
// 2026-12-04：通用红衣行走帧与 40 兵种立绘非同族，战斗单位脚下只用 unit_small_XX；
// 这三张即使 artEffectDecor=true 也不得被装饰层铺到棋盘上。
const RED_UNIT_FRAMES = [
  'units/unit_walk_start', 'units/unit_walk_loop', 'units/unit_walk_attack',
];

test('RenderSystem 已删水印 key 不再进入精确拦截集合，但保留拦截结构', () => {
  const setStart = rsSrc.indexOf('const UNREPLACED_WATERMARK_KEYS = new Set([');
  assert(setStart > 0, '拦截集合结构保留');
  const setSrc = rsSrc.slice(setStart, rsSrc.indexOf(']);', setStart) + 2);
  for (const key of DELETED_WATERMARK_KEYS) {
    assert(!setSrc.includes(`'${key}'`), `已删资源不再登记：${key}`);
  }
  assert(rsSrc.includes('if (UNREPLACED_WATERMARK_KEYS.has(key) || (this._artEffectDecor !== true && isWatermarkArtKey(key))) return false;'),
    '_art() 仍保留精确集合拦截入口');
});

test('ArtLayer 装饰层不再登记已删水印 key', () => {
  const dropStart = alSrc.indexOf('const ALWAYS_DROP = new Set([');
  assert(dropStart > 0, 'drawArtLayer 存在 ALWAYS_DROP 集合');
  const dropSrc = alSrc.slice(dropStart, alSrc.indexOf(']);', dropStart) + 2);
  for (const key of DELETED_WATERMARK_KEYS) {
    assert(!dropSrc.includes(`'${key}'`), `已删资源不再拦截：${key}`);
  }
  for (const key of TRANSIENT_FX) {
    assert(dropSrc.includes(`'${key}'`), `ALWAYS_DROP 含不该常驻的特效 ${key}`);
  }
  for (const key of RED_UNIT_FRAMES) {
    assert(dropSrc.includes(`'${key}'`), `ALWAYS_DROP 含通用红衣行走帧 ${key}`);
  }
  assert(alSrc.includes('if ((dropPlaceholderFx || ALWAYS_DROP.has(key)) && isPlaceholder(key)) continue;'),
    'emit 拦截 ALWAYS_DROP key，即使开关打开');
});

test('BIND_PLAYING 不再把引导装饰画在棋盘中央', () => {
  const start = alSrc.indexOf('const BIND_PLAYING = [');
  const end = alSrc.indexOf('];', start);
  const playingSrc = alSrc.slice(start, end);
  for (const key of ['ui/hud_hp', 'ui/hud_synergy', 'ui/tutorial_card', 'ui/tutorial_dots']) {
    assert(!playingSrc.includes(`['${key}'`), `BIND_PLAYING 不含 ${key}`);
  }
  // 行走帧绑定仍留在源表作静态证据，但运行时由 ALWAYS_DROP 拦掉（见上一条测试），
  // 战斗单位脚下只用 unit_small_XX 正式立绘，不再叠通用红衣帧。
  assert(playingSrc.includes("['units/unit_walk_attack', 'grid', 0.2]"), '行走帧绑定作为静态证据保留');
});

test('生成脚本不再复活已删水印 key，同时保留瞬时特效拦截', () => {
  assert(genSrc.includes('const ALWAYS_DROP = new Set(['), '生成脚本含 ALWAYS_DROP');
  for (const key of DELETED_WATERMARK_KEYS) {
    assert(!genSrc.includes(`'${key}'`), `生成脚本不再登记 ${key}`);
  }
  for (const key of TRANSIENT_FX) {
    assert(genSrc.includes(`'${key}',`), `生成脚本同步拦截 ${key}`);
  }
  for (const key of RED_UNIT_FRAMES) {
    assert(genSrc.includes(`'${key}',`), `生成脚本同步拦截红衣帧 ${key}`);
  }
  assert(genSrc.includes('if ((dropPlaceholderFx || ALWAYS_DROP.has(key)) && isPlaceholder(key)) continue;'),
    '生成脚本 emit 含拦截判断');
});
