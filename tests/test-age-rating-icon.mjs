/**
 * 官方适龄提示图标接入回归（2026-12-04）
 * 1) 项目资产中的 CADPA 8+ 原件已无损落到 assets/ui；
 * 2) ArtManifest 登记 UI-30，且加载页与首次确认弹窗都走官方贴图；
 * 3) 贴图失败时合规弹窗仍保留程序化兜底，加载页静默降级不自绘仿制。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PNG_PATH = ROOT + 'assets/ui/age_rating_8plus.png';
const RS_SRC = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');
const GAME_SRC = readFileSync(ROOT + 'src/game/Game.js', 'utf-8');

function bodyOf(src, signature) {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, `找不到 ${signature}`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`未闭合: ${signature}`);
}

test('官方 8+ 原件已落入 assets/ui 且尺寸未被改动', () => {
  assert(existsSync(PNG_PATH), 'assets/ui/age_rating_8plus.png 存在');
  const buf = readFileSync(PNG_PATH);
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', '文件为 PNG');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 864, '宽度与项目资产原件一致');
  assert.equal(height, 1070, '高度与项目资产原件一致');
});

test('ArtManifest 与合规常量登记 UI-30 官方标识', async () => {
  const { ART_INDEX } = await import('../src/system/ArtManifest.js');
  const { AGE_RATING_ART_KEY } = await import('../src/system/ComplianceSystem.js');
  assert.equal(AGE_RATING_ART_KEY, 'ui/age_rating_8plus');
  assert.equal(ART_INDEX[AGE_RATING_ART_KEY]?.code, 'UI-30');
  assert.equal(ART_INDEX[AGE_RATING_ART_KEY]?.path, 'ui/age_rating_8plus.png');
});

test('加载页与首次确认弹窗均使用官方贴图，弹窗保留兜底', () => {
  const loading = bodyOf(GAME_SRC, 'renderLoadingScreen(progress) {');
  const overlay = bodyOf(RS_SRC, '_drawComplianceOverlay(gameState) {');
  assert.match(loading, /ArtSystem\.draw\(\s*ctx,\s*AGE_RATING_ART_KEY/, '加载页绘制官方 8+ 标识');
  assert.match(loading, /fit: 'contain'/, '加载页标识等比显示，不改形');
  assert.match(GAME_SRC, /ArtSystem\.preload\(\[LOADING_BG, BOOT_LOADING_BG, AGE_RATING_ART_KEY\]\)/, '加载页首帧前预载官方标识');
  assert.match(overlay, /ArtSystem\.draw\(\s*ctx,\s*AGE_RATING_ART_KEY/, '合规弹窗绘制官方 8+ 标识');
  assert.match(overlay, /if \(!iconDrawn\)/, '贴图未就绪时回退程序化徽章');
  assert.match(overlay, /blocked \? '#ef4444'/, '未成年人拦截仍用红色感叹号');
});
