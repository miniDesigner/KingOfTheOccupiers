// Toast 三态正式底图与语义边框守护（2026-11-30 建立）
// 三态已从占位说明卡替换为程序化九宫格正式底图（深底 + 语义色描边），
// 程序化固定红框同步改为按提示类型取色，贴图作为主视觉、边框兜底仍保留。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const rsSrc = readFileSync(new URL('../src/system/RenderSystem.js', import.meta.url), 'utf-8');
const manifestSrc = readFileSync(new URL('../src/system/ArtManifest.js', import.meta.url), 'utf-8');

const TOAST_FILES = [
  'assets/ui/toast_info.9.png',
  'assets/ui/toast_success.9.png',
  'assets/ui/toast_warn.9.png',
];

test('Toast 三态正式底图存在且尺寸为 900×120 PNG', () => {
  for (const rel of TOAST_FILES) {
    const p = new URL('../' + rel, import.meta.url);
    assert(existsSync(p), `${rel} 存在`);
    const buf = readFileSync(p);
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${rel} 为 PNG`);
    assert.equal(buf.readUInt32BE(16), 900, `${rel} 宽度 900`);
    assert.equal(buf.readUInt32BE(20), 120, `${rel} 高度 120`);
  }
});

test('RenderSystem 使用语义色边框且固定红框已移除', () => {
  assert(rsSrc.includes("const TOAST_BORDER = { info: '#5BB8E8', success: '#22C55E', warn: '#FF8C42' };"),
    '三态语义边框色存在');
  assert(!rsSrc.includes("ctx.strokeStyle = '#ef4444';"), '固定红框已移除');
  assert(rsSrc.includes('ctx.strokeStyle = TOAST_BORDER[_toastKind] || TOAST_BORDER.warn;'),
    '边框按 toastKind 取色，未知类型回退 warn');
  assert(rsSrc.includes("this._art(map[kind] || map.warn, x, y, w, h, { alpha: 0.95 });"),
    '正式底图以高不透明覆盖绘制');
});

test('Toast 语义判断先于边框绘制，三态钩子仍登记', () => {
  const kindAt = rsSrc.indexOf('const _toastKind =');
  const fillAt = rsSrc.indexOf("ctx.fillStyle = 'rgba(15, 23, 42, 0.92)'", kindAt);
  assert(kindAt > 0 && fillAt > kindAt, '语义判断在背景与边框绘制之前，兜底色可取到');
  for (const k of ['toastInfo', 'toastSuccess', 'toastWarn']) {
    assert(manifestSrc.includes(`"${k}": "ui/toast_`), `钩子 ${k} 仍登记`);
  }
});
