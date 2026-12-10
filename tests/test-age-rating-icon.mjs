/**
 * 官方适龄提示图标接入回归（2026-12-04）
 * 1) 项目资产中的 CADPA 8+ 原件已无损落到 assets/ui；
 * 2) ArtManifest 登记 UI-30，加载页走官方贴图；
 * 3) 2026-12-10 起适龄提示确认弹窗已移除，适龄信息只在 Loading 页展示，
 *    合规拦截卡（未成年人保护）不再绘制 8+ 标识。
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

test('适龄标识只在加载页展示，合规拦截卡不再绘制', () => {
  const loading = bodyOf(GAME_SRC, 'renderLoadingScreen(progress) {');
  const overlay = bodyOf(RS_SRC, '_drawComplianceOverlay(gameState) {');
  assert.match(loading, /ArtSystem\.draw\(\s*ctx,\s*AGE_RATING_ART_KEY/, '加载页绘制官方 8+ 标识');
  assert.match(loading, /fit: 'contain'/, '加载页标识等比显示，不改形');
  assert.match(GAME_SRC, /ArtSystem\.preload\(\[LOADING_BG, BOOT_LOADING_BG, AGE_RATING_ART_KEY\]\)/, '加载页首帧前预载官方标识');
  assert.doesNotMatch(overlay, /AGE_RATING_ART_KEY/, '合规拦截卡不再引用 8+ 贴图');
  assert.doesNotMatch(overlay, /适龄提示/, '合规拦截卡不再有适龄提示文案');
  assert.match(overlay, /if \(!c \|\| !c\.blocked\) return/, '合规层仅未成年人拦截时绘制');
  assert.match(overlay, /'#ef4444'/, '未成年人拦截仍用红色感叹号');
  assert.doesNotMatch(RS_SRC, /import \{ AGE_RATING_ART_KEY \}/, 'RenderSystem 不再导入适龄贴图');
});
