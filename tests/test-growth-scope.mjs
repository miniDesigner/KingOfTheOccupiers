// 测试: GROWTH_SCALE 玩家/AI 作用域分离（2026-12-01 生命周期方案 · 前提项）
// 守护：
//   1. 玩家侧 GROWTH_SCALE=0.30，AI 侧 GROWTH_SCALE_AI=0.07，两者必须不同
//   2. getUnitStats 第三参数显式指定时按传入系数计算（AI 侧路径）
//   3. generateAiDeployment 产出的兵种属性确实按 AI 系数（Lv>1 时明显低于玩家同款）
//   4. 玩家 Lv1 不受成长系数影响（结构性不变量：任何系数下 Lv1 相同）
const noop = () => {};
const canvasStub = { width: 400, height: 700, addEventListener: noop, removeEventListener: noop };
global.document = { getElementById: () => canvasStub, addEventListener: noop, removeEventListener: noop, body: { appendChild: noop }, hidden: false };
global.window = { innerWidth: 400, innerHeight: 700, requestAnimationFrame: () => 0, addEventListener: noop, AudioContext: class {} };
global.requestAnimationFrame = () => 0;
global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
global.wx = {};
global.performance = { now: () => Date.now() };
global.alert = noop;
const { readFileSync: rf, existsSync } = await import('node:fs');
const { fileURLToPath: fURL } = await import('node:url');
const ROOT = fURL(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + String(path).replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(rf(file, 'utf-8')) };
};

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.log(`  ❌ ${msg}`); }
}

const { default: ConfigLoader, syncConfigToStatics } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();
const Dep = await import('../src/meta/DeploymentSystem.js');
const Pow = await import('../src/meta/PowerSystem.js');

console.log('=== 测试1: 双系数常量 ===');
{
  assert(Dep.GROWTH_SCALE === 0.30, `玩家侧 GROWTH_SCALE = ${Dep.GROWTH_SCALE}（期望 0.30）`);
  assert(Dep.GROWTH_SCALE_AI === 0.07, `AI 侧 GROWTH_SCALE_AI = ${Dep.GROWTH_SCALE_AI}（期望 0.07）`);
  assert(Dep.GROWTH_SCALE !== Dep.GROWTH_SCALE_AI, '两侧系数必须不同（相同则 bug 复现）');
}

console.log('=== 测试2: getUnitStats 第三参数生效 ===');
{
  const MID_LV = 10;
  const playerStats = Dep.getUnitStats('archdragon', MID_LV);
  const aiStats = Dep.getUnitStats('archdragon', MID_LV, Dep.GROWTH_SCALE_AI);
  assert(playerStats.attackCoeff > aiStats.attackCoeff,
    `Lv${MID_LV} 玩家攻击 ${playerStats.attackCoeff.toFixed(4)} > AI ${aiStats.attackCoeff.toFixed(4)}（系数分离生效）`);
  const explicit = Dep.getUnitStats('archdragon', MID_LV, Dep.GROWTH_SCALE);
  assert(Math.abs(explicit.attackCoeff - playerStats.attackCoeff) < 1e-9, '显式传玩家系数 = 默认系数');
}

console.log('=== 测试3: AI bundle 按 AI 系数 ===');
{
  const ai = Pow.generateAiDeployment('normal', ['swordsman', 'archer', 'knight', 'paladin'], () => 0.5);
  const slots = Object.values(ai.units || {});
  assert(slots.length > 0, `AI bundle 生成 ${slots.length} 个槽位`);
  // hard=基准Lv10 + 槽位偏移，逐槽比对：AI 系数下攻击应低于同等级默认（玩家）系数
  let lower = 0, compared = 0;
  for (const s of slots) {
    const lv = s.level;
    const playerSame = Dep.getUnitStats(s.id, lv);
    if (playerSame.attackCoeff > s.attackCoeff + 1e-9) lower++;
    compared++;
  }
  assert(lower === compared, `${lower}/${compared} 个 AI 槽位攻击低于玩家同款（AI 系数生效）`);
}

console.log('=== 测试4: Lv1 结构性不变量 ===');
{
  for (const scale of [0.07, 0.30, 1.0]) {
    const s = Dep.getUnitStats('swordsman', 1, scale);
    assert(Math.abs(s.attackCoeff - 1.0) < 1e-9, `Lv1 攻击在系数 ${scale} 下仍为 1.0（(level-1)=0 不变量）`);
  }
}

console.log(`\n========== 结果: ${passed} 通过, ${failed} 失败 ==========`);
process.exit(failed > 0 ? 1 : 0);
