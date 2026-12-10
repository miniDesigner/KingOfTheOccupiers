// 大厅右上角功能按钮视觉参数守护
// 标注图：思源黑体 bold / 图标 84×84（2026-12-09 用户手调为 110）/ 字号 38 / 描边 4 / 投影 7
// 这些数字均为设计稿像素（1206 宽基准），经 px() 等比换算到逻辑屏
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url);
const rsSrc = readFileSync(new URL('src/system/RenderSystem.js', ROOT), 'utf-8');

console.log('=== 大厅右上角功能按钮视觉参数 ===');

{
  const start = rsSrc.indexOf('const funcArt =');
  const end = rsSrc.indexOf('// === 大段位城堡');
  assert(start > 0 && end > start, '定位到功能按钮绘制块');
  const block = rsSrc.slice(start, end);

  assert(block.includes('const iconS = rect.h - px(20) - px(14)'),
    '图标边长由按钮 rect 派生，不再与 48px 上限打架');
  // 正方形边长线框基准：调试开关 + 与图标同源的框（开关当前值由用户手调，不强求 true/false）
  assert(block.includes('if (this.showFuncIconGuide)'),
    '线框受 showFuncIconGuide 调试开关控制');
  assert(block.includes('ctx.strokeRect(iconX, iconY, iconS, iconS)'),
    '青色实线框与图标共用 iconX/iconY/iconS（正方形边长基准）');
  assert(block.includes('ctx.strokeRect(rect.x, rect.y, rect.w, rect.h)'),
    '黄色虚线框标出 Layout 按钮正方形 rect（w=h）');
  assert(/this\.showFuncIconGuide = (true|false)/.test(rsSrc),
    '线框开关存在且为布尔字面量');
  assert(/outlineText\(funcLbl\[i\][\s\S]*?,\s*38,[\s\S]*?stroke: 4/.test(block),
    '文字字号 38 / 描边 4（用户手调裸值）');
  assert(block.includes('shadowBlur: 7'),
    '文字投影 7（用户手调裸值）');
  console.log('  ✓ 图标随按钮 rect / 线框基准同源 / 字号 38 / 描边 4 / 投影 7');
}

{
  const start = rsSrc.indexOf('const outlineText =');
  const end = rsSrc.indexOf('// === 顶部资源栏');
  assert(start > 0 && end > start, '定位到 outlineText 定义');
  const helper = rsSrc.slice(start, end);
  assert(helper.includes('if (o.shadowBlur)'), 'outlineText 支持显式 shadowBlur 传参');
  assert(helper.includes('ctx.shadowBlur = o.shadowBlur'), '显式投影值写入 ctx.shadowBlur');
  console.log('  ✓ outlineText 支持显式投影，不影响未传该参数的文字');
}

console.log('结果: 全部通过\n');
