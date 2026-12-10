/**
 * 段位进度条圆角守护测试（2026-12-09 更新）
 * 圆角现由 ui/lobby_progress_track 素材自带；旧程序化 clip + fillRect 绘制已移除。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const src = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');

test('段位条圆角由素材提供，无程序化直角残留', () => {
  const fnStart = src.indexOf('ladderBarWidth(w, h)');
  assert(fnStart >= 0, '找不到段位进度条绘制段落');
  const end = src.indexOf('const seasonText', fnStart);
  assert(end > fnStart, '找不到段位条绘制段结束锚点');
  const block = src.slice(fnStart, end);

  assert(block.includes("art('ui/lobby_progress_track', barX, barY - px(8), barW + px(48), barH + px(16), 1)"),
    '槽底素材完整覆盖进度条区域并自带圆角（用户手调轨道左端对齐 barX）');
  assert(!block.includes('ctx.clip()'), '程序化 clip 圆角已移除');
  assert(!/ctx\.fillRect\(barX, barY, barFillW/.test(block), '旧直角填充已移除');
  assert(!/this\._roundRectPath\(trackX|const trackR =/.test(block),
    '禁止内部各自画圆角块（弧线与外框不重合）');
});
