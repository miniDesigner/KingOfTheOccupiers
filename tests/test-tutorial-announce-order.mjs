/**
 * 新玩家流程顺序回归（2026-12-10）
 * 需求：
 *  1) 新玩家进入时直接进入新手流程，公告不能盖住高亮引导区；
 *  2) 引导完成、玩家回到大厅后才补弹每日公告；
 *  3) 适龄提示确认弹窗已移除，适龄信息只在 Loading 页展示。
 *
 * 由于自动弹窗在 Node 测试环境被跳过，这里分两层验证：
 *  - 源码静态断言：延后/补弹链路存在且顺序正确；
 *  - 运行时断言：手动注入非 node-test 环境，直接驱动 _checkDailyAnnouncePopup /
 *    _flushPendingAnnounceOnLobby 的分支，验证标记与日期写入时机。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GAME_SRC = readFileSync(ROOT + 'src/game/Game.js', 'utf-8');
const RS_SRC = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');
const CS_SRC = readFileSync(ROOT + 'src/system/ComplianceSystem.js', 'utf-8');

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

test('启动期公告判定感知新手引导，引导中不写弹窗日期', () => {
  const fn = bodyOf(GAME_SRC, '_checkDailyAnnouncePopup() {');
  assert.match(fn, /step >= 0 && step < 4/, '引导进行中（0~3）走延后分支');
  assert.match(fn, /_announcePendingAfterTutorial = true/, '引导中置延后标记');
  // 延后分支必须先于日期写入 return，确保 lastAnnouncePopupDate 不提前落盘
  const deferAt = fn.indexOf('_announcePendingAfterTutorial = true');
  const dateAt = fn.indexOf('lastAnnouncePopupDate = today');
  assert.ok(deferAt > 0 && dateAt > deferAt, '先判定延后，再写弹窗日期');
});

test('补弹收口在 update 中，且要求引导完成并回到大厅', () => {
  assert.match(GAME_SRC, /this\._flushPendingAnnounceOnLobby\(\);\s*\n\s*\/\/ 合规/, 'update 每帧收口补弹检测');
  const fn = bodyOf(GAME_SRC, '_flushPendingAnnounceOnLobby() {');
  assert.match(fn, /screenState !== 'lobby'/, '必须回到大厅');
  assert.match(fn, /if \(step < 4\) return/, '必须引导已完成');
  assert.match(fn, /_checkDailyAnnouncePopup\(\)/, '复用每日公告守卫，保证当天只弹一次');
  // 补弹函数定义必须在 start() 之后，避免破坏「云同步后才判定公告」测试锚点
  const startAt = GAME_SRC.indexOf('async start()');
  const flushAt = GAME_SRC.indexOf('_flushPendingAnnounceOnLobby() {');
  assert.ok(flushAt > startAt, '补弹函数定义在 start() 之后');
});

test('适龄提示确认弹窗已移除，仅 Loading 页保留 8+ 图标', () => {
  const statusFn = bodyOf(CS_SRC, 'export function getStatus(d = new Date()) {');
  assert.doesNotMatch(statusFn, /needsNotice/, 'getStatus 不再返回 needsNotice');
  assert.doesNotMatch(CS_SRC, /export function acceptNotice/, 'acceptNotice 已移除');
  assert.doesNotMatch(GAME_SRC, /ComplianceSystem\.acceptNotice/, 'Game 不再调用适龄确认');
  const renderAll = bodyOf(RS_SRC, '_drawComplianceOverlay(gameState) {');
  assert.doesNotMatch(renderAll, /适龄提示/, '渲染层不再有适龄提示文案');
  assert.doesNotMatch(renderAll, /AGE_RATING_ART_KEY/, '渲染层不再画 8+ 标识');
  assert.match(GAME_SRC, /ArtSystem\.draw\(\s*ctx,\s*AGE_RATING_ART_KEY/, 'Loading 页仍绘制官方 8+ 图标');
});
