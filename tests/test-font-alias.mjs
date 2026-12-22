// 微信 PC 端字体别名层守护（2026-12-19）
// 根因：微信 PC 客户端 wx.loadFont 返回族名 "CustomFont1"（≠规范名 "SourceHanSansSC"），
//   源码 243 处 ctx.font 字面量硬编码规范名 → Canvas 找不到 → 回退系统字体。
// 修复：入口 ctx 装族名别名层，写入时把规范名替换为实际加载族名；真机返回规范名零回归。
import assert from 'node:assert/strict';
import { FontSystem, resolveFontAlias } from '../src/system/FontSystem.js';

console.log('=== 微信 PC 端字体别名层守护 ===');

// 1. 纯函数：PC 端族名 CustomFont1 → 替换
assert.equal(
  resolveFontAlias('bold 12px "SourceHanSansSC"', 'CustomFont1'),
  'bold 12px "CustomFont1"',
  'PC 端 CustomFont1 替换规范名'
);

// 2. 纯函数：真机 / IDE 返回规范名 → 原样（零回归）
assert.equal(
  resolveFontAlias('bold 12px "SourceHanSansSC"', 'SourceHanSansSC'),
  'bold 12px "SourceHanSansSC"',
  '规范名原样返回（真机/IDE 零回归）'
);

// 3. 纯函数：未加载（realFamily 空）→ 原样
assert.equal(
  resolveFontAlias('12px "SourceHanSansSC"', ''),
  '12px "SourceHanSansSC"',
  '加载前不替换'
);

// 4. 纯函数：无引号 / 多处出现 / 非字符串
assert.equal(
  resolveFontAlias('12px SourceHanSansSC, sans-serif', 'CustomFont1'),
  '12px CustomFont1, sans-serif',
  '无引号也能替换'
);
assert.equal(
  resolveFontAlias('10px "SourceHanSansSC", 12px "SourceHanSansSC"', 'CustomFont1'),
  '10px "CustomFont1", 12px "CustomFont1"',
  '多处出现全替换'
);
assert.equal(resolveFontAlias(null, 'CustomFont1'), null, '非字符串原样返回');
assert.equal(
  resolveFontAlias('bold 9px "SourceHanSansSC"', 'CustomFont1', 'OtherCanon'),
  'bold 9px "SourceHanSansSC"',
  '自定义 canonical 不匹配时不替换'
);

// 5. installFontAlias：模拟原生 ctx（font 描述符在原型链上），验证写入被替换
{
  const savedFamilies = { ...FontSystem.families };
  FontSystem.families = { title: 'CustomFont1', number: 'CustomFont1' };

  const proto = {};
  let nativeFont = '';
  Object.defineProperty(proto, 'font', {
    configurable: true,
    get() { return nativeFont; },
    set(v) { nativeFont = v; },
  });
  const ctx = Object.create(proto);

  const installed = FontSystem.installFontAlias(ctx);
  assert.equal(installed, true, '模拟 ctx 成功安装别名层');

  ctx.font = 'bold 12px "SourceHanSansSC"';
  assert.equal(nativeFont, 'bold 12px "CustomFont1"', '写入被替换为实际族名');
  assert.equal(ctx.font, 'bold 12px "CustomFont1"', 'getter 透传原生值');

  FontSystem.families = { ...savedFamilies };
  console.log('  ✓ installFontAlias：拦截写入、替换族名、getter 透传');
}

// 6. installFontAlias：加载前（families 空）安装，写入不替换；加载后写入自动替换
{
  const savedFamilies = { ...FontSystem.families };
  FontSystem.families = {};

  let nativeFont = '';
  const ctx = {};
  Object.defineProperty(ctx, 'font', {
    configurable: true,
    get() { return nativeFont; },
    set(v) { nativeFont = v; },
  });
  FontSystem.installFontAlias(ctx);

  ctx.font = '9px "SourceHanSansSC"';
  assert.equal(nativeFont, '9px "SourceHanSansSC"', '加载前不替换');

  FontSystem.families = { title: 'CustomFont1' };
  ctx.font = '9px "SourceHanSansSC"';
  assert.equal(nativeFont, '9px "CustomFont1"', '加载后同实例自动切换为新族名');

  FontSystem.families = { ...savedFamilies };
  console.log('  ✓ 动态读取：加载前不替换、加载后自动切换');
}

// 7. installFontAlias：拿不到 setter / defineProperty 抛错时静默降级（返回 false，不抛异常）
{
  const noSetter = Object.create(Object.prototype);
  Object.defineProperty(noSetter, 'font', { value: 'x', writable: true, configurable: true });
  assert.equal(FontSystem.installFontAlias(noSetter), false, '无 setter 时返回 false');
  assert.equal(FontSystem.installFontAlias(null), false, 'ctx 为 null 时返回 false');

  // defineProperty 抛错的 hostile 对象
  const hostile = {};
  Object.defineProperty(hostile, 'font', {
    configurable: false, // 不可重定义 → 后续 defineProperty 抛错
    get() { return ''; },
    set(v) {},
  });
  // 沿原型链找到的 descriptor 是 hostile 自身不可配置的，defineProperty 到实例会抛错 → 静默 false
  assert.equal(FontSystem.installFontAlias(hostile), false, 'defineProperty 抛错时静默返回 false');
  console.log('  ✓ 异常降级：无 setter / null / 不可重定义均静默 false');
}

console.log('全部字体别名层断言通过');
