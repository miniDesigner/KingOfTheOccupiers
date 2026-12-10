/**
 * 大厅段位进度条视觉守护测试（2026-12-09 更新）
 * 旧程序化兜底绘制已移除，当前实现为 ui/lobby_progress_track + fill + trophy 素材三件套。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const src = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');

const start = src.indexOf('ladderBarWidth(w, h)');
assert(start >= 0, '找不到段位进度条绘制段落');
const end = src.indexOf('const seasonText', start);
assert(end > start, '找不到段位条绘制段结束锚点');
const block = src.slice(start, end);

test('段位条使用素材贴图层（槽 + 填充 + 奖杯）', () => {
  assert(block.includes("art('ui/lobby_progress_track'"), '槽底素材存在');
  assert(block.includes("art('ui/lobby_progress_fill'"), '填充素材存在');
  assert(block.includes("art('ui/lobby_trophy'"), '奖杯素材存在');
});

test('进度填充按 ratio 计算，最小一个可视宽度', () => {
  assert(block.includes('Math.max(px(20), barW * ratio)'),
    '填充宽度按进度算，最小 px(20)');
  assert(block.includes('Math.max(0, Math.min(1, ladderProgress.ratio || 0))'),
    '进度比例钳制在 0~1');
});

test('奖杯按正方形绘制，坐标与尺寸来自 ladderCombo', () => {
  assert(/art\('ui\/lobby_trophy', trophyCx - trophySize \/ 2, trophyCy - trophySize \/ 2,\s*trophySize, trophySize, 1\)/.test(block),
    '奖杯 30×30 以中轴/中线为基准绘制');
  assert(src.includes('const { barX, barY, barH, trophyCx, trophyCy, trophySize } = ladderComboLayout;'),
    '奖杯与进度条几何同源，不各自算');
});

test('进度文字保留深色阴影，圆角由素材提供', () => {
  assert(block.includes("ctx.shadowColor = 'rgba(6,14,30,0.95)'"), '进度文字有深色阴影');
  assert(!block.includes('ctx.clip()'), '旧程序化 clip 绘制已移除');
});
