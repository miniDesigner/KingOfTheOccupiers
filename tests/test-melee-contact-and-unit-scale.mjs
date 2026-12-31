/**
 * 近战接触距离与战斗单位可读性测试（2026-12-31）
 * 1) 近战（attackRange=1）接敌停步距离 = 0.62 × 格心距（≈56px），不再隔一整格（90px）空挥；
 * 2) 远程（attackRange=2）接敌距离不变（2 × 格心距）；
 * 3) 兵种渲染尺寸放大到 64（≈0.71 格心距），且贴图以脚底为原点（换尺寸不改变落点）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MarchSystem } from '../src/system/MarchSystem.js';
import { hexToPixel } from '../src/world/HexMath.js';

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const rsSrc = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');
const msSrc = readFileSync(ROOT + 'src/system/MarchSystem.js', 'utf-8');

const SIZE = 52;
const TILE_PX = Math.sqrt(3) * SIZE;
const Q = 0, R = 0;
const C = hexToPixel(Q, R, SIZE);

function makeGroup(opts = {}) {
  const owner = opts.owner ?? 1;
  const p = opts.pos || { x: C.x, y: C.y };
  return {
    id: opts.id ?? 1,
    owner,
    state: 'marching',
    pixelX: p.x,
    pixelY: p.y,
    waypoints: opts.waypoints || [{ x: C.x, y: C.y }],
    waypointIndex: 0,
    path: [],
    getAttackRange: () => (opts.attackRange ?? 1),
    getEffectiveSpeed: () => 0,
    isAlive: () => true,
    updateSlow: null,
    combatTimer: 0,
  };
}
const map = { size: SIZE };

test('近战攻城：距建筑中心 1 格心距内但未贴身时不接敌，进入 0.62 格心距才接敌', () => {
  const enemy = { id: 2, tiles: [{ q: Q, r: R, building: { type: 'barracks' } }] };
  // 70px：旧逻辑（<90）会停步开打，新逻辑应继续行军
  const g1 = makeGroup({ id: 1, pos: { x: C.x - 70, y: C.y }, waypoints: [{ x: C.x - 70, y: C.y }] });
  MarchSystem.updateMarching(g1, 0.016, map, [], null, [enemy]);
  assert.equal(g1.state, 'marching', `70px（0.78 格）应仍在行军，实际 ${g1.state}`);

  // 50px：进入近战接触距离（0.62×90≈55.8）→ 接敌
  const g2 = makeGroup({ id: 2, pos: { x: C.x - 50, y: C.y } });
  MarchSystem.updateMarching(g2, 0.016, map, [], null, [enemy]);
  assert.equal(g2.state, 'fighting_building', '50px（0.56 格）应贴身接敌');
});

test('近战接触距离几何：停步点 ≈ 0.62×格心距，贴图间隙 ≤ 0（视觉接触不空挥）', () => {
  assert.ok(msSrc.includes('const MELEE_CONTACT_RATIO = 0.62'), '近战接触系数已定义');
  const stop = TILE_PX * 0.62;
  const unitSize = 64;
  // 两个近战 64px 贴图相向停步：中心距 56 < 64，贴图边缘相触/轻微叠压（旧 90px 时留 44px 空气）
  assert.ok(stop < unitSize, `停步中心距 ${stop.toFixed(1)} 应小于单位尺寸 ${unitSize}（边缘接触）`);
  assert.ok(stop > TILE_PX * 0.5, '仍停在相邻格边界附近，不越到目标格中心');
});

test('远程接敌距离保持不变：2 格心距内接敌', () => {
  const enemy = { id: 2, tiles: [{ q: Q, r: R, building: { type: 'barracks' } }] };
  const far = makeGroup({ id: 3, attackRange: 2, pos: { x: C.x - 150, y: C.y } });
  MarchSystem.updateMarching(far, 0.016, map, [], null, [enemy]);
  assert.equal(far.state, 'fighting_building', '远程 150px（1.67 格）应接敌');
  const out = makeGroup({ id: 4, attackRange: 2, pos: { x: C.x - 200, y: C.y } });
  MarchSystem.updateMarching(out, 0.016, map, [], null, [enemy]);
  assert.equal(out.state, 'marching', '远程 200px（2.2 格）不应接敌');
});

test('队伍遭遇：近战 70px 不相遇、50px 相遇；远程 150px 即可开战', () => {
  const a = makeGroup({ id: 10, owner: 1, pos: { x: C.x, y: C.y }, waypoints: [{ x: C.x, y: C.y }] });
  const b1 = makeGroup({ id: 11, owner: 2, pos: { x: C.x + 70, y: C.y }, waypoints: [{ x: C.x + 70, y: C.y }] });
  MarchSystem.updateMarching(a, 0.016, map, [a, b1], null, []);
  assert.equal(a.state, 'marching', '近战相隔 70px 不应开战');

  const a2 = makeGroup({ id: 12, owner: 1, pos: { x: C.x, y: C.y } });
  const b2 = makeGroup({ id: 13, owner: 2, pos: { x: C.x + 50, y: C.y } });
  MarchSystem.updateMarching(a2, 0.016, map, [a2, b2], null, []);
  assert.equal(a2.state, 'fighting_warrior', '近战相隔 50px 应贴身开战');
  assert.equal(b2.state, 'fighting_warrior', '双方射程均覆盖 → 互锁对打');

  const a3 = makeGroup({ id: 14, owner: 1, pos: { x: C.x, y: C.y } });
  const b3 = makeGroup({ id: 15, owner: 2, attackRange: 2, pos: { x: C.x + 150, y: C.y }, waypoints: [{ x: C.x + 150, y: C.y }] });
  MarchSystem.update(0.016, [a3, b3], map, null, []);
  assert.equal(a3.state, 'marching', '近战 150px 仍够不到远程');
  assert.equal(b3.state, 'fighting_warrior', '远程射程覆盖近战 → 远程先行开战');
});

test('渲染：角色贴图 64 且以脚底为原点，血条/光晕按可见内容顶边定位', () => {
  assert.ok(rsSrc.includes('const UNIT_ACTOR_SIZE = 64'), 'UNIT_ACTOR_SIZE=64');
  assert.ok(rsSrc.includes('const UNIT_FOOT_Y = 14'), '脚底落点常量存在');
  assert.ok(rsSrc.includes('const UNIT_FOOT_ANCHOR = 60 / 64'), '脚底基线 = 图集 groundContactY 60/64');
  assert.ok(rsSrc.includes('const top = -s * UNIT_FOOT_ANCHOR'), '贴图以脚底为原点绘制');
  assert.ok(rsSrc.includes('y + oy + UNIT_FOOT_Y'), '绘制前平移到脚底落点');
  assert.ok(rsSrc.includes('unitTopY - 7'), '血条按可见内容顶边定位');
  // 尺寸与格心距约束：64 ≤ 0.75×90、且大于旧值 46
  const s = 64, pitch = Math.sqrt(3) * 52;
  assert.ok(s < pitch * 0.75, `单位尺寸 ${s} 不超格心距 0.75（${(pitch * 0.75).toFixed(1)}）`);
});
