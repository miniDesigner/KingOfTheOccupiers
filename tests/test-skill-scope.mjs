// 测试: 技能解锁轴 玩家/AI 作用域分离（2026-12-01 生命周期方案二 · 新手胜率回归修复）
// 守护：
//   1. 玩家轴 Lv4/8/12，AI 轴映射 4→6 / 8→12 / 12→18，两侧必须不同
//   2. getUnitSkillList 第四参数显式指定时按传入轴映射（AI 侧路径）
//   3. getUnitStats 第四参数透传到技能列表（与 growthScale 同构）
//   4. 品质≥5 橙色主动自动解锁不受轴映射影响（旧链路兼容）
//   5. generateAiDeployment('easy') 端到端：Lv3~5 槽位不得提前吃到紫1
//   6. 玩家 Lv12 满级可全解锁，AI 同等级仍缺橙主动（轴解耦不削弱玩家成长反馈）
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
const { getUnitStats, GROWTH_SCALE, GROWTH_SCALE_AI, MAX_UNIT_LEVEL } = await import('../src/meta/DeploymentSystem.js');
const { AI_UNLOCK_LEVEL_MAP, generateAiDeployment } = await import('../src/meta/PowerSystem.js');
const { default: SkillSystem } = await import('../src/system/SkillSystem.js');
const cfg = ConfigLoader.getSafe('skills') || {};

console.log('=== 测试1: 双轴常量 ===');
{
  assert(cfg.unlockRules?.unlockLevels?.purple1 === 4, `玩家轴紫1 = ${cfg.unlockRules?.unlockLevels?.purple1}（期望 4）`);
  assert(cfg.unlockRules?.unlockLevels?.purple2 === 8, `玩家轴紫2 = ${cfg.unlockRules?.unlockLevels?.purple2}（期望 8）`);
  assert(cfg.unlockRules?.unlockLevels?.orange === 12, `玩家轴橙 = ${cfg.unlockRules?.unlockLevels?.orange}（期望 12）`);
  assert(MAX_UNIT_LEVEL === 12, `兵种上限 = ${MAX_UNIT_LEVEL}（期望 12）`);
  assert(AI_UNLOCK_LEVEL_MAP?.[4] === 6 && AI_UNLOCK_LEVEL_MAP?.[8] === 12 && AI_UNLOCK_LEVEL_MAP?.[12] === 18,
    `AI 轴映射 = ${JSON.stringify(AI_UNLOCK_LEVEL_MAP)}（期望 4→6 / 8→12 / 12→18）`);
}

console.log('=== 测试2: getUnitSkillList 第四参数生效 ===');
{
  const player = (lv) => SkillSystem.getUnitSkillList('swordsman', lv, 1).length;
  const ai = (lv) => SkillSystem.getUnitSkillList('swordsman', lv, 1, AI_UNLOCK_LEVEL_MAP).length;
  assert(player(3) === 3, '玩家 Lv3 品质1: 仅 3 蓝');
  assert(player(4) === 4, '玩家 Lv4 品质1: +紫1 = 4');
  assert(ai(3) === 3, 'AI Lv3 品质1: 仅 3 蓝（玩家轴会提前解锁，必须隔离）');
  assert(ai(4) === 3, 'AI Lv4 品质1: 仍 3 蓝（旧轴紫1 要 Lv6）');
  assert(ai(5) === 3, 'AI Lv5 品质1: 仍 3 蓝');
  assert(ai(6) === 4, 'AI Lv6 品质1: +紫1 = 4');
  assert(ai(11) === 4, 'AI Lv11 品质1: 紫2 未解锁（旧轴要 Lv12）');
  assert(ai(12) === 5, 'AI Lv12 品质1: +紫2 = 5');
  assert(ai(18) === 6, 'AI Lv18 品质1: +橙主动 = 6');
}

console.log('=== 测试3: 品质≥5 橙主动自动解锁不受轴映射影响 ===');
{
  const p = SkillSystem.getUnitSkillList('swordsman', 1, 5).length;
  const a = SkillSystem.getUnitSkillList('swordsman', 1, 5, AI_UNLOCK_LEVEL_MAP).length;
  assert(p === 4 && a === 4, `品质5 Lv1 两侧均 3蓝+橙 = 4（玩家 ${p} / AI ${a}）`);
  assert(SkillSystem.getUnitSkillList('swordsman', 1, 4, AI_UNLOCK_LEVEL_MAP).length === 3, '品质4 Lv1 AI 侧: 橙不自动解锁 → 3');
}

console.log('=== 测试4: getUnitStats 第四参数透传 ===');
{
  const p = getUnitStats('swordsman', 4, GROWTH_SCALE);
  const a = getUnitStats('swordsman', 4, GROWTH_SCALE_AI, AI_UNLOCK_LEVEL_MAP);
  assert(p.skills.length === 4, `玩家 Lv4 stats.skills = ${p.skills.length}（期望 4）`);
  assert(a.skills.length === 3, `AI Lv4 stats.skills = ${a.skills.length}（期望 3）`);
  assert(getUnitStats('swordsman', 12, GROWTH_SCALE).skills.length === 6, '玩家 Lv12 满级: 6 技能全解锁');
  assert(getUnitStats('swordsman', 12, GROWTH_SCALE_AI, AI_UNLOCK_LEVEL_MAP).skills.length === 5,
    'AI Lv12 品质1: 5 技能（橙主动按旧轴需 Lv18）');
}

console.log('=== 测试5: generateAiDeployment easy 端到端 ===');
{
  const bundle = generateAiDeployment('easy', ['swordsman', 'swordsman', 'swordsman', 'swordsman'], () => 0);
  const units = Object.values(bundle.units);
  assert(units.length === 4, `easy 生成 ${units.length} 个上阵槽（期望 4）`);
  const levels = units.map((u) => u.level);
  assert(levels.every((l) => l < 6), `easy 槽位等级 ${JSON.stringify(levels)} 均 <6（不跨紫1门槛）`);
  assert(units.every((u) => u.skills.length === 3), 'easy 全部槽位仅 3 蓝技能（无紫1提前解锁）');
}

console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
if (failed > 0) process.exit(1);
