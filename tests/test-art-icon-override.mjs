// 测试: 羁绊 4 张重绘图标已覆盖到正式 assets/icons/
// 校验 PNG 签名与 132×132 尺寸（与 PLACEHOLDER-MANIFEST.csv 声明一致）
// 2026-12-29 资源整顿：building_up_* 3 张已由 Ardot building_upgrade_btn 贴图替代且无引用，连同文件删除
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const renderSrc = readFileSync(`${ROOT}src/system/RenderSystem.js`, 'utf8');
const FILES = [
  'synergy_melee', 'synergy_ranged', 'synergy_defense', 'synergy_magic',
];

for (const name of FILES) {
  const file = `${ROOT}assets/icons/${name}.png`;
  assert(existsSync(file), `${name}.png 已覆盖到 assets/icons/`);
  const buf = readFileSync(file);
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG', `${name}.png 是有效 PNG`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 132, `${name}.png 宽 132`);
  assert.equal(height, 132, `${name}.png 高 132`);
  assert(buf.length > 8000, `${name}.png 是正式重绘文件（非小占位），${buf.length} bytes`);
}
console.log(`✅ ${FILES.length} 张羁绊重绘图标已覆盖且尺寸为 132×132`);

// 2026-12-04：资源图标已就位，但升级消耗仍有两处走 ✦/◆ 文本符号，未接图标通道。
const unitCostAt = renderSrc.indexOf('// === 升级消耗 ===');
const buildingCostAt = renderSrc.indexOf('// 升级花费（与 DeploymentSystem.upgradeBuilding 同源）');
assert.ok(unitCostAt > 0 && buildingCostAt > 0, '两处升级消耗代码段仍存在');

const unitSection = renderSrc.slice(unitCostAt, unitCostAt + 1400);
// 2026-12-22：对齐 Ardot 92:7/92:413，升级消耗改用导出的 90×90 正式图标 + p.text 数值，
// 不再走通用 _drawCurrencyRun（其 42px 图标居中在数值区，与设计稿不符）
assert.match(unitSection, /p\.art\('modal_icon_stardust', 46, 1642, 90, 90\)/, '兵种升级星尘消耗走 Ardot 正式图标通道');
assert.match(unitSection, /p\.art\('modal_icon_gold', 282\.5, 1642, 90, 90\)/, '兵种升级金币消耗走 Ardot 正式图标通道');
assert.match(unitSection, /p\.text\(scaledStarDust, 119, 1645, 132, 80, 42/, '星尘数值按 Ardot 文本框右对齐');
assert.match(unitSection, /p\.text\(scaledGold, 355\.5, 1645, 132, 80, 42/, '金币数值按 Ardot 文本框右对齐');
assert.doesNotMatch(unitSection, /fillText\(`✦ \$\{scaledStarDust\}`|fillText\(`◆ \$\{scaledGold\}`/,
  '兵种详情不得再直接输出文本符号');

const buildingSection = renderSrc.slice(buildingCostAt, buildingCostAt + 2600);
// 2026-12-28：建筑弹窗改名换回 Ardot 母版坐标后，消耗行改用 90×90 正式货币图标（p.art）+ 77×65 对勾
assert.match(buildingSection, /icon: 'modal_icon_stardust'/, '星尘消耗使用 Ardot 90×90 星尘图标');
assert.match(buildingSection, /icon: 'modal_icon_gold'/, '金币消耗使用 Ardot 90×90 金币图标');
assert.match(buildingSection, /p\.art\(row\.icon, 140, row\.y \+ 6\.5, 90, 90\)/, '货币图标按 Ardot @(140,y+6.5) 90×90 绘制');
assert.match(buildingSection, /p\.art\('building_check', 869, row\.y \+ 19, 77, 65\)/, '满足状态使用 Ardot icon_duigou 77×65 对勾');
assert.doesNotMatch(buildingSection, /fillText\(`✦ 星尘|fillText\(`◆ 金币/,
  '建筑详情不得再直接输出文本符号');

assert.match(renderSrc, /trophies: 'trophy', trophy: 'trophy'/,
  'currency_trophy 正式素材必须映射到资源串渲染入口');
console.log('✅ 兵种/建筑升级消耗均已接入正式资源图标，奖杯图标映射已补齐');
