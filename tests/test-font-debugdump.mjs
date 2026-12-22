// 字体调试打印守护（2026-12-19）
// 验证 FontSystem.debugDump() 双通道：
//   通道 1 console.log 完整 JSON（IDE / 真机远程调试 / 浏览器 DevTools）
//   通道 2 wx.showModal 弹窗（微信 PC 客户端无 console，只能看弹窗）
// debugDump 默认不自动调用，由 Game.js FONT_DEBUG 常量控制；本测试直接调用方法验证行为。
import assert from 'node:assert/strict';
import { FontSystem } from '../src/system/FontSystem.js';

console.log('=== 字体调试打印守护 ===');

// 保存单例原状态，测试后恢复（避免污染其它测试）
const saved = {
  env: FontSystem._env,
  diagnostics: JSON.parse(JSON.stringify(FontSystem._diagnostics)),
  families: { ...FontSystem.families },
};

function restore() {
  FontSystem._env = saved.env;
  FontSystem._diagnostics = JSON.parse(JSON.stringify(saved.diagnostics));
  FontSystem.families = { ...saved.families };
  delete global.wx;
}

// 构造一份典型诊断数据（模拟 wx.loadFont 成功）
FontSystem._env = 'wx';
FontSystem._diagnostics = {
  title: { env: 'wx', path: 'fonts/title.ttf', family: 'SourceHanSansSC', ok: true, note: '' },
  number: { env: 'wx', path: 'fonts/title.ttf', family: 'SourceHanSansSC', ok: true, note: '' },
};
FontSystem.families = { title: 'SourceHanSansSC', number: 'SourceHanSansSC' };

// 1. 无 wx 环境：只走 console.log，不抛错，返回 stats 快照
{
  const origLog = console.log;
  const logs = [];
  console.log = (...args) => logs.push(args);
  let ret;
  try {
    ret = FontSystem.debugDump();
  } finally {
    console.log = origLog;
  }
  assert.equal(logs.length, 1, '无 wx 环境只打印一次控制台');
  assert.equal(logs[0][0], '[FontSystem DIAG]', '控制台日志带可检索前缀');
  const parsed = JSON.parse(logs[0][1]);
  assert.equal(parsed.env, 'wx', '快照含 env');
  assert.equal(parsed.families.title, 'SourceHanSansSC', '快照含 families');
  assert.equal(parsed.diagnostics.title.ok, true, '快照含 diagnostics');
  assert.equal(ret.env, 'wx', 'debugDump 返回快照');
  console.log('  ✓ 无 wx 环境：console.log 完整 JSON，返回快照');
}

// 2. 有 wx.showModal：控制台 + 弹窗双通道，弹窗内容含关键字段
{
  let modal = null;
  global.wx = { showModal: (o) => { modal = o; } };
  const origLog = console.log;
  const logs = [];
  console.log = (...args) => logs.push(args);
  try {
    FontSystem.debugDump();
  } finally {
    console.log = origLog;
    delete global.wx;
  }
  assert.equal(logs.length, 1, '有 wx 时控制台仍打印一次');
  assert.ok(modal, 'wx.showModal 被调用');
  assert.match(modal.title, /env=wx/, '弹窗标题含 env');
  assert.match(modal.content, /title: OK family=SourceHanSansSC/, '弹窗含 title 加载结果');
  assert.match(modal.content, /number: OK family=SourceHanSansSC/, '弹窗含 number 加载结果');
  assert.equal(modal.showCancel, false, '弹窗为单按钮（避免误操作）');
  console.log('  ✓ 有 wx.showModal：控制台 + 弹窗双通道，内容含 env/family/ok');
}

// 3. 加载失败场景：family 显示 (空)，note 透传
{
  FontSystem._diagnostics = {
    title: { env: 'wx', path: 'fonts/title.ttf', family: '', ok: false, note: 'wx.loadFont 返回空（字体加载失败，回退系统字体）' },
  };
  let modal = null;
  global.wx = { showModal: (o) => { modal = o; } };
  const origLog = console.log;
  console.log = () => {};
  try {
    FontSystem.debugDump();
  } finally {
    console.log = origLog;
    delete global.wx;
  }
  assert.match(modal.content, /title: FAIL family=\(空\)/, '失败场景显示 FAIL 与空族名');
  assert.match(modal.content, /wx\.loadFont 返回空/, '失败场景透传 note');
  assert.match(modal.content, /未尝试加载/, '缺失的 number 显示未尝试加载');
  console.log('  ✓ 失败场景：FAIL / 空族名 / note 透传 / 未尝试加载');
}

// 4. wx.showModal 抛异常时静默降级，不中断游戏
{
  global.wx = { showModal: () => { throw new Error('modal fail'); } };
  const origLog = console.log;
  console.log = () => {};
  let threw = false;
  try {
    FontSystem.debugDump();
  } catch (e) {
    threw = true;
  } finally {
    console.log = origLog;
    delete global.wx;
  }
  assert.equal(threw, false, '弹窗异常被吞掉，不抛出');
  console.log('  ✓ wx.showModal 抛异常时静默降级');
}

restore();
console.log('全部字体调试打印断言通过');
