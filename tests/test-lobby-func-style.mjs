// 大厅右上角功能按钮视觉参数守护
// 标注图：思源黑体 bold / 图标 84×84 / 字号 38 / 描边 4 / 投影 7
// 这些数字均为设计稿像素（1206 宽基准），经 px() 等比换算到逻辑屏
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url);
const rsSrc = readFileSync(new URL('src/system/RenderSystem.js', ROOT), 'utf-8');

console.log('=== 大厅右上角功能按钮视觉参数 ===');

{
  const start = rsSrc.indexOf('const funcArt =');
  const end = rsSrc.indexOf('// === 主城');
  assert(start > 0 && end > start, '定位到功能按钮绘制块');
  const block = rsSrc.slice(start, end);

  assert(block.includes('const iconS = px(84)'),
    '图标按设计稿 84×84 经 px 换算（非 rect.w 比例放大）');
  assert(/outlineText\(funcLbl\[i\][\s\S]*?,\s*38,[\s\S]*?stroke: Math\.max\(2, px\(4\)\)/.test(block),
    '文字字号 38 / 描边 4（设计稿口径，带最小值保护）');
  assert(block.includes('shadowBlur: Math.max(2, px(7))'),
    '文字投影 7（设计稿口径，带最小值保护）');
  console.log('  ✓ 图标 px(84) / 字号 38 / 描边 max(2,px(4)) / 投影 max(2,px(7))');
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
