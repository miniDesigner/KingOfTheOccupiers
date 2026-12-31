/**
 * 地块/建筑帧动画守护测试（2026-12-31，基准批-v4）
 * 1) 48 张建筑基座图集 + tile_core_v2(14f) + building_fx_v2(16f) 文件存在、尺寸 384²；
 * 2) AnimAtlasSystem 帧索引区间：flip 0-5 / capture 6-9 / idle 10-13；build 0-5 / hit 6-8 / destroy 9-14；
 *    fire 0-7 / produce 8-15（v4.1 各扩到 8f，爆心/锚点=帧中心）；buildingCoreKey 与 ArtManifest 对齐；
 * 3) RenderSystem 接入：build 揭晓、hit/destroy/fire 覆盖、produce 呼吸、capture 扫光、idle 微光；
 *    CombatSystem/TowerSystem 触发点带建筑静态 key。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const rsSrc = readFileSync(ROOT + 'src/system/RenderSystem.js', 'utf-8');
const combatSrc = readFileSync(ROOT + 'src/system/CombatSystem.js', 'utf-8');
const towerSrc = readFileSync(ROOT + 'src/system/TowerSystem.js', 'utf-8');
const manifestSrc = readFileSync(ROOT + 'src/system/ArtManifest.js', 'utf-8');
const economySrc = readFileSync(ROOT + 'src/system/EconomySystem.js', 'utf-8');
const gameSrc = readFileSync(ROOT + 'src/game/Game.js', 'utf-8');

const BUILDING_KEYS = [
  ...['barracks_1', 'barracks_2', 'barracks_3', 'barracks_4'],
  ...Array.from({ length: 40 }, (_, i) => `barracks_unit_${String(i + 1).padStart(2, '0')}`),
  'tower', 'mine', 'hq_ally', 'hq_enemy',
];

function pngSize(path) {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

function bodyOf(src, signature) {
  const start = src.indexOf(signature);
  assert(start >= 0, `找不到 ${signature}`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

test('基准批-v4 图集文件齐全且 384×384', () => {
  for (const rel of ['units/anim/tile_core_v2.png', 'units/anim/building_fx_v2.png']) {
    const p = ROOT + 'assets/' + rel;
    assert(existsSync(p), `缺图集 ${rel}`);
    const { w, h } = pngSize(p);
    assert.equal(w, 384, `${rel} 宽 384`);
    assert.equal(h, 384, `${rel} 高 384`);
  }
  for (const k of BUILDING_KEYS) {
    const p = ROOT + `assets/units/anim/bld_${k}_core_v2.png`;
    assert(existsSync(p), `缺建筑图集 bld_${k}_core_v2.png`);
    const { w, h } = pngSize(p);
    assert.equal(w, 384, `bld_${k} 宽 384`);
    assert.equal(h, 384, `bld_${k} 高 384`);
  }
  assert.equal(BUILDING_KEYS.length, 48);
  assert(!existsSync(ROOT + 'assets/units/anim/barracks_v2.png'), '旧 barracks_v2 已被逐建筑图集替代');
});

test('AnimAtlasSystem 帧区间与 buildingCoreKey 正确', async () => {
  const anim = await import(new URL('../src/system/AnimAtlasSystem.js', import.meta.url).href);
  // 地块
  assert.equal(anim.tileFlipFrame(0).frameIndex, 0);
  assert.equal(anim.tileFlipFrame(0.99).frameIndex, 5, 'flip 仍为 0~5');
  assert.equal(anim.tileCaptureFrame(0).frameIndex, 6);
  assert.equal(anim.tileCaptureFrame(1000).frameIndex, 9, 'capture clamp 到 9');
  assert.equal(anim.tileCaptureFrame(1000).done, true);
  const idleFrames = [0, 84, 168, 252, 336].map(t => anim.tileIdleFrame(t).frameIndex);
  assert.deepEqual(idleFrames, [10, 11, 12, 13, 10], 'idle 10~13 循环');
  // 建筑基座
  for (const k of BUILDING_KEYS) {
    const key = anim.buildingCoreKey('buildings/' + k);
    assert.equal(key, `units/anim/bld_${k}_core_v2`, `buildingCoreKey(${k})`);
    for (let t = 0; t < 6; t++) {
      assert.equal(anim.buildingCoreFrame('buildings/' + k, 'build', t * 84).frameIndex, t, 'build 0~5');
    }
    assert.equal(anim.buildingCoreFrame('buildings/' + k, 'build', 9999).frameIndex, 5, 'build clamp 5');
    assert.equal(anim.buildingCoreFrame('buildings/' + k, 'hit', 0).frameIndex, 6);
    assert.equal(anim.buildingCoreFrame('buildings/' + k, 'hit', 9999).frameIndex, 8, 'hit 6~8');
    assert.equal(anim.buildingCoreFrame('buildings/' + k, 'destroy', 0).frameIndex, 9);
    assert.equal(anim.buildingCoreFrame('buildings/' + k, 'destroy', 9999).frameIndex, 14, 'destroy 9~14');
  }
  // 附属特效
  assert.equal(anim.buildingFxFrame('fire', 0).frameIndex, 0);
  assert.equal(anim.buildingFxFrame('fire', 9999).frameIndex, 7, 'fire 0~7 clamp');
  assert.equal(anim.buildingFxFrame('produce', 0).frameIndex, 8);
  assert.equal(anim.buildingFxFrame('produce', 672).frameIndex, 8, 'produce 8~15 循环（8×84ms）');
  assert.equal(anim.buildingFxFrame('produce', 84).frameIndex, 9);
});

test('ArtManifest 收录新图集 key', () => {
  for (const k of BUILDING_KEYS) {
    assert(manifestSrc.includes(`units/anim/bld_${k}_core_v2`), `ArtManifest 缺 bld_${k}`);
  }
  assert(manifestSrc.includes('units/anim/building_fx_v2'), 'ArtManifest 缺 building_fx_v2');
  assert(!manifestSrc.includes('units/anim/barracks_v2'), '旧 barracks_v2 已从清单移除');
});

test('RenderSystem：建筑四类动画与地块 capture/idle 已接入', () => {
  const flip = bodyOf(rsSrc, 'drawFlippedTile(tile, x, y, map, gameState) {');
  assert(flip.includes('this._tileOwnerAnim.get(tile)'), '易主检测用渲染层弱表');
  assert(flip.includes('tileCaptureFrame(capElapsed)'), '易主播 capture 4 帧');
  assert(flip.includes('this._drawBuildingRevealAnim(tile, _bldKey, x, ART_CY, ART_SIZE)'), '建筑首次出现播 build 6 帧');
  assert(!flip.includes("buildingFxFrame('produce'"), '常驻 produce 微光已移除（v4.2 改金矿产出波触发）');
  assert(!flip.includes("building.type === 'gold_mine' || building.type === 'barracks'"), '不再给所有产金建筑常驻微光');

  const reveal = bodyOf(rsSrc, '_drawBuildingRevealAnim(tile, artKey, x, y, size) {');
  assert(reveal.includes("buildingCoreFrame(artKey, 'build', elapsed)"), 'build 用 buildingCoreFrame');
  assert(reveal.includes('this._animWarmup > 0 ? 0 : Date.now()'), '开局已有建筑不播 build');

  const adj = bodyOf(rsSrc, 'drawAdjacentTile(tile, x, y, map) {');
  assert(adj.includes('tileIdleFrame(Date.now())'), '可翻格待机播 tile_idle');
  assert(/alpha:\s*0?\.1[0-4]/.test(adj), 'idle 叠加 alpha ≤0.14');

  const trigger = bodyOf(rsSrc, 'triggerBuildingAnim(x, y, buildingType, state, artKey) {');
  assert(trigger.includes("state === 'fire'"), 'trigger 支持 fire');
  assert(trigger.includes("state === 'produce'"), 'trigger 支持 produce（金矿产出波）');
  assert(!trigger.includes("buildingType !== 'barracks'"), '不再只限 barracks');
  assert(trigger.includes('artKey'), 'trigger 记录建筑静态 key');

  const drawAnim = bodyOf(rsSrc, '_drawBuildingAnims(now) {');
  assert(drawAnim.includes("buildingFxFrame('fire', elapsed)"), '开火绘 fire 帧');
  assert(drawAnim.includes("buildingFxFrame('produce', elapsed)"), '产出波绘 produce 帧');
  assert(drawAnim.includes('isProduce'), 'produce 走独立分支（播完即散）');
  assert(drawAnim.includes('buildingCoreFrame(a.artKey, a.state, elapsed)'), '受击/摧毁按建筑 key 取图集');
  assert(/globalCompositeOperation = 'lighter'/.test(drawAnim), '开火爆光/产出微光用 lighter 叠加才看得见');
  assert(drawAnim.includes('HEX_SIZE * 1.5'), 'v4.2 开火爆光缩小到 1.5×HEX_SIZE（旧 2.3× 溢到邻格）');
  assert(!drawAnim.includes('HEX_SIZE * 2.3'), '2.3× 开火尺寸已废弃');
  assert(drawAnim.includes('HEX_SIZE * 1.8'), '产出波光池 1.8×HEX_SIZE');
  assert(drawAnim.includes('isFire || isProduce ? 666 : 300'), '开火/产出波 8 帧 666ms 与图集一致');

  // v4.1 起的翻格守护：运行时几何绘制（不再叠 28% 透明图集帧）
  const flipAnim = bodyOf(rsSrc, 'drawFlippingTile(tile, x, y, map, gameState) {');
  assert(flipAnim.includes('Math.cos(theta + alpha)') && flipAnim.includes('Math.sin(theta + alpha)'), 'v4.7 绕水平中轴 -θ 翻转（远边抬起朝镜头翻过来；相机俯角 α 投影）');
  assert(!flipAnim.includes('Math.sin(theta - alpha)'), 'v4.6 的相反旋转方向已移除（用户反馈「翻转方向反了」）');
  assert(!flipAnim.includes('tileFlipFrame'), '翻格不再叠 28% 透明静态图集帧（平面感来源）');

  // v4.4：厚度与静止石砖 hex_bright 的底座轮廓同源（solidBoardMetrics 的贴图实测值）
  assert(rsSrc.includes('const SOLID_BOARD_SIDE_SPRITE_PX = 84'), '侧壁实测 84px（312² 贴图顶面下沿 206→砖底 290）');
  assert(rsSrc.includes('const SOLID_BOARD_BASE_CORNER_PX = 137'), '底座左右下角下移 137px（贴图 (35,244)）');
  assert(rsSrc.includes('const SOLID_BOARD_BASE_TIP_PX = 183'), '底座底尖下移 183px（贴图 (156,290)）');
  assert(/function solidBoardMetrics\(\) \{[\s\S]*?baseCornerY: drawH \* \(SOLID_BOARD_BASE_CORNER_PX \/ SOLID_BOARD_SPRITE_PX\)[\s\S]*?baseTipY: drawH \* \(SOLID_BOARD_BASE_TIP_PX \/ SOLID_BOARD_SPRITE_PX\)/.test(rsSrc),
    '底座下角/底尖按 drawH/312 换算到屏幕（与 solidBoardPlacement 同一 drawH）');
  // ⚠ 回归守护：HEX_SIZE 是 syncConfigToStatics() 运行时赋值，模块顶层用它算常量会得到 NaN（v4.3 厚度带从未画出）
  assert(!/^const \w+ = [^;\n]*HEX_SIZE/m.test(rsSrc), '模块顶层不得用 HEX_SIZE 计算常量（会 NaN，翻格厚度带消失）');
  assert(rsSrc.includes('const board = solidBoardMetrics();'), '翻格底座尺寸在函数内现算');
  assert(!flipAnim.includes('const TH = SOLID_BOARD_SIDE_H'), '平移等厚六边形厚度带已移除');

  // v4.6：真 3D 石板翻转（用户反馈「翻转的角度过小，帧数不够表现翻转的过程」）
  // v4.7：方向反过来（用户反馈「翻转方向反了」）——绕 -θ 转，远/顶边抬起朝镜头翻；
  //  ① 角度：砖面投影系数 = |sin(θ+α)|/sinα（θ=45° 顶面正对镜头满高、θ=135° 侧对镜头并换面）
  assert(flipAnim.includes('const slabH = board.sideH / cosA') || flipAnim.includes('board.sideH / cosA'),
    '石板真实厚度 = 贴图实测侧壁 / cosα（静止投影仍等于静止石砖）');
  assert(flipAnim.includes('const kFace = Math.abs(q) / sinA'), '可见面纵向投影系数 = |sin(θ+α)|/sinα（不再只按 |cosθ| 压扁）');
  assert(flipAnim.includes('const front = q > 0'), 'q=-sin(θ+α)：θ<180°-α 看背面（顶面）、之后看翻开面（底面）——换面由几何决定');
  assert(flipAnim.includes('const q = -Math.sin(theta + alpha)'), 'v4.7 旋转方向取反（q 带负号 = 绕 X 轴转 -θ）');
  assert(flipAnim.includes('convexHull(topCap.concat(botCap))'), '12 顶点凸包 = 石板外轮廓（侧壁），不再手写平移带');
  assert(flipAnim.includes('const world = [];') && flipAnim.includes('proj(v.X, v.Y, slabH)') && flipAnim.includes('proj(v.X, v.Y, 0)'),
    '顶面/底面各 6 顶点按旋转+俯角投影（近大远小透视 m = camD/(camD+depth·sinθ)）');
  assert(flipAnim.includes('const camD = HEX_SIZE * 5'), '透视相机距离 5×HEX（两端 sinθ=0 归 1，与静止六边形无跳变）');
  assert(flipAnim.includes('ctx.scale(1, Math.max(0.03, kFace))'), '砖面内容随投影系数纵向伸缩（内容跟着砖面转）');
  assert(flipAnim.includes('createLinearGradient(-HEX_SIZE, 0, HEX_SIZE, 0)'), '侧壁横向受光渐变');
  assert(flipAnim.includes('createLinearGradient(0, minY, 0, Math.max(minY + 1, maxY))'), '侧壁纵向受光（上亮下沉）');
  assert(flipAnim.includes('rgba(255,244,214'), '棱边高光');
  assert(flipAnim.includes('const lift = liftEnv * HEX_SIZE * 0.5') && flipAnim.includes('const zoom = 1 + liftEnv * 0.12'),
    '翻转中段抬升 0.5×HEX 并放大到 1.12（离开地面、靠近镜头）');
  assert(flipAnim.includes('const edgeAmt = Math.max(0, 1 - kFace)'), '侧立（kFace 小）时压暗');
  assert(flipAnim.includes('const faceOn = Math.max(0, Math.min(1, (kFace - 1) / (1 / sinA - 1)))'), '正对镜头（kFace>1）提亮高光');
  //  ② 帧数：正弦缓动（旧的 cubic 把 0~18° 拖掉 30% 时长）+ 时长 0.5→0.75s（60fps 下 45 帧）
  assert(flipAnim.includes('const p = 0.5 * (1 - Math.cos(Math.PI * progress));'),
    'v4.6 正弦缓动：f(0.5)=0.5 换面/roll 时机不变，中间角度占多数帧');
  assert(!flipAnim.includes('4 * progress * progress * progress'), '旧 cubic 缓动已移除（前期几乎不动、翻转挤在少帧）');
  assert(/const p = 0\.5 \* \(1 - Math\.cos\(Math\.PI \* progress\)\)/.test(flipAnim), '缓动公式可被测试复算');
  // 数值自洽：底座底尖 - 顶面底尖 = 中列厚度 SOLID_BOARD_SIDE_H
  const SIDE_PX = 84;
  const BASE_CORNER_PX = 137;
  const BASE_TIP_PX = 183;
  const baseTipMinusFace = BASE_TIP_PX - 99;   // 贴图顶面底尖 99px（(156,206) 相对中心 (156,107)）
  assert(Math.abs(baseTipMinusFace - SIDE_PX) <= 1, '底座底尖 183 - 顶面底尖 99 = 侧壁 84~86px（与 SIDE_SPRITE_PX 自洽）');
  assert(BASE_CORNER_PX > SIDE_PX, '两侧厚度 137px > 中列 86px（贴图底座比平移带更厚，即用户反馈的薄）');
  // 时间轴：f(0.5)=0.5 且 45 帧里大半在中间角度
  const ease = (t) => 0.5 * (1 - Math.cos(Math.PI * t));
  assert(Math.abs(ease(0.5) - 0.5) < 1e-9, '正弦缓动 f(0.5)=0.5（随机格 roll 时机 isFlipping≥0.5 不变）');
  assert(Math.abs(ease(0) - 0) < 1e-9 && Math.abs(ease(1) - 1) < 1e-9, '缓动两端 0/1');
  const FRAMES = 45;   // 0.75s × 60fps
  let midFrames = 0, oldMidFrames = 0;
  for (let i = 0; i <= FRAMES; i++) {
    const t = i / FRAMES;
    const deg = ease(t) * 180;
    if (deg >= 15 && deg <= 165) midFrames++;
    const q = 2 * t < 1 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const oldDeg = q * 180;
    if (oldDeg >= 15 && oldDeg <= 165) oldMidFrames++;
  }
  assert(midFrames >= 28, `v4.6 中间角度(15°~165°)至少 28 帧，实际 ${midFrames}`);
  assert(midFrames > oldMidFrames, `v4.6 中间角度帧数(${midFrames}) 多于旧 cubic(${oldMidFrames})`);

  // v4.7 方向数值自洽：同一帧内 远（屏幕上方）边抬起、近（屏幕下方）边下沉 → 板面朝镜头翻过来
  const A = Math.PI / 4, sA = Math.sin(A), cA = Math.cos(A);
  const HEX = 52, drawH = (2 * HEX * sA / 0.635) * 1.02, sideH = drawH * 84 / 312, slabH = sideH / cA;
  const projY = (Y, Z, th) => {
    const q = -Math.sin(th + A), c = Math.cos(th + A);
    return -Y * q - (Z - slabH / 2) * c - (slabH / 2) * cA + sideH;
  };
  const th0 = 0.35;   // ≈20°
  const farRest = projY(-HEX, slabH, 0), farNow = projY(-HEX, slabH, th0);
  const nearRest = projY(HEX, slabH, 0), nearNow = projY(HEX, slabH, th0);
  assert(farNow < farRest, `v4.7 远边抬起（屏幕 y ${farRest.toFixed(1)} → ${farNow.toFixed(1)}，应减小）`);
  assert(nearNow > nearRest, `v4.7 近边下沉（屏幕 y ${nearRest.toFixed(1)} → ${nearNow.toFixed(1)}，应增大）`);
  // 终点/起点与静止六边形重合（无跳变）
  assert(Math.abs(projY(0, slabH, 0) - (sideH - slabH * cA + sideH)) < 1e-9 || Math.abs(projY(HEX, slabH, 0) - HEX * sA) < 1e-9,
    'θ=0 顶面落回静止石砖位置（y = Y·sinα）');
  assert(Math.abs(projY(HEX, 0, Math.PI) - (-HEX * sA)) < 1e-9, 'θ=180° 底面落回静止石砖位置（与 drawFlippedTile 无跳变）');
  // 换面时机：θ=135° 侧对镜头（kFace=0），翻开面只在 progress>2/3 出现（晚于 roll 的 progress=0.5，不再需要战前 ? 占位）
  const kAt = (th) => Math.abs(-Math.sin(th + A)) / sA;
  assert(Math.abs(kAt(45 * Math.PI / 180) - 1 / sA) < 1e-9, 'v4.7 θ=45° 顶面正对镜头（1.414×满高）');
  assert(kAt(135 * Math.PI / 180) < 1e-9, 'v4.7 θ=135° 侧对镜头（只剩满厚侧壁）');
  assert(Math.abs(kAt(Math.PI) - 1) < 1e-9, 'v4.7 θ=180° 落平 kFace=1');
  let appearT = null;
  for (let i = 0; i <= 450; i++) { const t = i / 450; if (ease(t) * 180 > 135) { appearT = t; break; } }
  assert(appearT !== null && appearT > 0.6 && appearT < 0.7, `v4.7 翻开面约在 progress=${appearT.toFixed(2)} 露出（晚于 roll=0.5）`);

  const reset = bodyOf(rsSrc, 'resetUnitActors() {');
  assert(reset.includes('this._tileRevealAt = new WeakMap()'), '开局清建筑揭晓缓存');
  assert(reset.includes('this._animWarmup = 30'), '开局 warmup 保护');
  assert(reset.includes('this._tileOwnerAnim = new WeakMap()'), '开局清易主缓存');

  const artKey = bodyOf(rsSrc, 'buildingArtKey(type, level, isEnemy, unitId) {');
  assert(artKey.includes('ART_PREFIXES.barracksUnit'), '兵种专属兵营 key');
  assert(artKey.includes('ART_HOOKS.hqEnemy'), '主城分敌我');
  const artBld = bodyOf(rsSrc, '_artBuilding(type, level, isEnemy, x, y, size, unitId) {');
  assert(artBld.includes('this.buildingArtKey('), '_artBuilding 与 buildingArtKey 同源');
  assert(!rsSrc.includes('barracksAnimFrame'), '旧 barracksAnimFrame 引用已移除');
});

test('CombatSystem 与 TowerSystem 触发点带上建筑静态 key', () => {
  assert(combatSrc.includes("triggerBuildingAnim(pixel.x, pixel.y, building.type, 'destroy',"), '摧毁传 artKey');
  assert(combatSrc.includes("triggerBuildingAnim(pixel.x, pixel.y, building.type, 'hit',"), '受击传 artKey');
  assert(combatSrc.includes('this.renderSystem.buildingArtKey('), 'CombatSystem 用 buildingArtKey');
  assert(towerSrc.includes("triggerBuildingAnim("), 'TowerSystem 触发开火动画');
  assert(towerSrc.includes("'fire'"), '开火 state=fire');
  assert(towerSrc.includes("'buildings/tower'"), '开火指定箭塔图集');
});

test('v4.2 产出微光 = 金矿每产出一波金币触发一次（不再常驻）', async () => {
  // 事件源：EconomySystem 只在金矿 goldBuffer 满 1 时记事件，兵营/大本营不记
  assert(economySrc.includes("building.type === 'gold_mine'"), '仅金矿记产出波事件');
  assert(economySrc.includes('this.goldPulses.push('), '产出波入队');

  // 接线：Game 每帧取走并触发 RenderSystem 的 produce 动画
  assert(gameSrc.includes('EconomySystem.takeGoldPulses()'), 'Game 消费产出波队列');
  assert(gameSrc.includes("'produce'"), "Game 触发 state='produce'");
  assert(gameSrc.includes('EconomySystem.goldPulses = []'), '开局清空上一局队列');
  assert(gameSrc.indexOf('EconomySystem.takeGoldPulses()') > gameSrc.indexOf('EconomySystem.update(dt, this.players'),
    '在 EconomySystem.update 之后取队列');

  // 行为：跑 1.05s（rate=1/s）金矿产 1 波、同速大本营不产事件
  const { EconomySystem } = await import(new URL('../src/system/EconomySystem.js', import.meta.url).href);
  const mk = (type, rate) => ({
    producesGold: () => true, producesWarriors: () => false, goldRate: rate, goldBuffer: 0, type,
  });
  const mine = mk('gold_mine', 1);
  const hq = mk('headquarters', 1);
  const tiles = [{ q: 1, r: 2, building: mine }, { q: 3, r: 1, building: hq }];
  const player = { id: 1, gold: 0, tiles, getGoldRate: () => 2 };
  EconomySystem.goldPulses = [];
  for (let i = 0; i < 70; i++) EconomySystem.update(0.015, [player], { size: 52 }, [], null);
  const pulses = EconomySystem.takeGoldPulses();
  assert.equal(pulses.length, 1, '1.05s 只产 1 波');
  assert.equal(pulses[0].building, mine, '事件只来自金矿');
  assert.equal(EconomySystem.takeGoldPulses().length, 0, 'take 后队列清空');
});

test('v4.6 翻格：时长 0.75s + 正弦缓动 + 凸包轮廓', async () => {
  const gameJson = JSON.parse(readFileSync(ROOT + 'config/game.json', 'utf-8'));
  assert.equal(gameJson.animation.flipDuration, 0.75, 'flipDuration 0.5→0.75s（60fps 下 45 帧）');
  assert(readFileSync(ROOT + 'config/game.js', 'utf-8').includes('"flipDuration": 0.75'),
    'config/game.js 已同步（微信 require 走 .js，需 build-config-js 重建）');
  const { convexHull } = await import(new URL('../src/system/RenderSystem.js', import.meta.url).href);
  const hull = convexHull([
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 }, { x: 5, y: 0 },
  ]);
  assert.equal(hull.length, 4, '凸包剔内部点与共线点');
  const xs = hull.map((p) => p.x), ys = hull.map((p) => p.y);
  assert.equal(Math.min(...xs), 0); assert.equal(Math.max(...xs), 10);
  assert.equal(Math.min(...ys), 0); assert.equal(Math.max(...ys), 10);
  const tri = convexHull([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 2, y: 5 }]);
  assert.equal(tri.length, 3, '共线三点只保留两端');
  assert.deepEqual(convexHull([{ x: 1, y: 1 }, { x: 2, y: 2 }]).length, 2, '≤2 点原样返回');
});
