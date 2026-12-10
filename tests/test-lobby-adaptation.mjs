/**
 * 大厅 430×873 基准等比适配回归（2026-12-10）
 * 覆盖：9 机型零重叠 / 命中贴合贴图 / 平板留边 / 账号窗口设置入口。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game/Game.js';
import {
  lobbyFit, ladderCombo, lobbyBattleY, lobbyNavBgTop, lobbyNavMetrics,
  lobbyPlayerCardRect, lobbyFuncBtnRect, lobbyBattlePanelGap, lobbyFuncBtnW,
  lobbyCastleHit, lobbyDeployPanelTop, lobbyDeployPanelH, lobbyResourceBarBottom,
  lobbyDeployPanelBottom, lobbyDeployCardY, lobbyDeployCardH,
  LOBBY_FUNC_RIGHT_MARGIN, LOBBY_PANEL_BATTLE_GAP, LOBBY_CARD_RESOURCE_GAP
} from '../src/system/Layout.js';

const DEVICES = [
  { name: '430×932 基线', w: 430, h: 873, top: 59 },
  { name: '393×852', w: 393, h: 793, top: 59 },
  { name: '390×844', w: 390, h: 797, top: 47 },
  { name: '375×667', w: 375, h: 647, top: 20 },
  { name: '360×640', w: 360, h: 616, top: 24 },
  { name: '320×568', w: 320, h: 548, top: 20 },
  { name: '414×736', w: 414, h: 716, top: 20 },
  { name: '768×1024 平板', w: 768, h: 1000, top: 24 },
  { name: '360×920 长屏', w: 360, h: 890, top: 30 },
];

test('430×932 基线逐像素保持不变', () => {
  const f = lobbyFit(430, 873);
  assert.equal(f.k, 1);
  assert.equal(f.extra, 0);
  assert.equal(f.originX, 0);
  const c = ladderCombo(430, 873);
  assert.equal(c.badgeR, 143);
  assert.equal(c.badgeY, 294);
  assert.equal(c.barY, 473);
  assert.equal(c.artCy, 323);
  assert.equal(lobbyBattleY(430, 873), 720);
  assert.equal(lobbyNavBgTop(873, 430), 797);
  assert.equal(lobbyNavMetrics(430, 873, 5).y, 801);
  assert.deepEqual(
    { w: lobbyPlayerCardRect(430, 873).w, h: lobbyPlayerCardRect(430, 873).h },
    { w: 150, h: 90 }
  );
});

test('9 机型：段位区与上阵面板零重叠，卡片落在面板内', () => {
  for (const d of DEVICES) {
    const c = ladderCombo(d.w, d.h);
    const panelTop = lobbyDeployPanelTop(d.w, d.h);
    const panelBottom = lobbyDeployPanelBottom(d.w, d.h);
    const cardY = lobbyDeployCardY(d.w, d.h);
    assert.ok(panelTop - (c.barY + c.barH) > 0, `[${d.name}] 进度条不压上阵面板`);
    assert.ok(panelTop - c.seasonY > 0, `[${d.name}] 赛季文字不压上阵面板`);
    assert.ok(cardY + lobbyDeployCardH(d.w, d.h) < panelBottom, `[${d.name}] 卡片在面板内`);
    assert.ok(lobbyBattleY(d.w, d.h) >= panelBottom, `[${d.name}] 开战按钮不压面板`);
    const nav = lobbyNavMetrics(d.w, d.h, 5);
    assert.ok(nav.y + nav.btnH <= d.h, `[${d.name}] 底栏贴底不出屏`);
  }
});

test('三处贴边元素为固定像素：玩家卡贴屏左 / 功能列右边距 8 / 上阵框底→开战顶 12', () => {
  assert.equal(LOBBY_FUNC_RIGHT_MARGIN, 8, '功能列右边距常量取自 430 表现');
  assert.equal(LOBBY_PANEL_BATTLE_GAP, 12, '上阵框→开战间距常量取自 430 表现');
  for (const d of DEVICES) {
    const card = lobbyPlayerCardRect(d.w, d.h);
    assert.equal(card.x, 0, `[${d.name}] 玩家卡贴物理屏左边，不随 originX 留白`);

    const s = lobbyFuncBtnW(d.w, d.h);
    const func = lobbyFuncBtnRect(0, d.w, d.h, 4);
    assert.equal(d.w - (func.x + s), 8, `[${d.name}] 功能列右缘距屏幕右边恒 8px`);

    assert.equal(lobbyBattlePanelGap(d.w, d.h), 12, `[${d.name}] 上阵框底→开战顶恒 12px`);
    assert.equal(lobbyBattleY(d.w, d.h) - lobbyDeployPanelBottom(d.w, d.h), 12,
      `[${d.name}] 布局实际间距与常量一致`);
  }
});

test('玩家卡顶→资源栏底为固定 19px（430 表现），不随 k 漂移', () => {
  assert.equal(LOBBY_CARD_RESOURCE_GAP, 19, '固定间隔常量取自 430 表现');
  assert.equal(lobbyResourceBarBottom(430), 35, '430 资源栏底 = px(32)+px(68) = 35');
  for (const d of DEVICES) {
    const top = lobbyPlayerCardRect(d.w, d.h).y;
    assert.equal(top - lobbyResourceBarBottom(d.w), 19,
      `[${d.name}] 玩家卡顶距资源栏底恒 19px`);
  }
});

test('上阵面板高度与顶部定位用同一 k，贴图底边不压开战按钮', () => {
  for (const d of DEVICES) {
    const panelTop = lobbyDeployPanelTop(d.w, d.h);
    const panelBottom = panelTop + lobbyDeployPanelH(d.w, d.h);
    assert.equal(panelBottom, lobbyDeployPanelBottom(d.w, d.h),
      `[${d.name}] panel 高与 panelTop 同源（修复只传 w 的高度错配）`);
    assert.equal(lobbyBattleY(d.w, d.h) - panelBottom, 12,
      `[${d.name}] panel 底→开战顶恒 12px`);
  }
});

test('命中贴合贴图：城堡圆心 = artCy，玩家卡命中覆盖贴图并集', () => {
  for (const d of DEVICES) {
    const c = ladderCombo(d.w, d.h);
    const hit = lobbyCastleHit(d.w, d.h);
    assert.equal(hit.cy, c.artCy, `[${d.name}] 城堡命中圆心对齐贴图`);
    const k = lobbyFit(d.w, d.h).k;
    const designS = k * 430 / 1206;
    const card = lobbyPlayerCardRect(d.w, d.h);
    assert.ok(card.w >= Math.round(420 * designS), `[${d.name}] 玩家卡命中宽覆盖战力条贴图`);
    assert.ok(card.h >= Math.round(135 * designS) + Math.round(117 * designS),
      `[${d.name}] 玩家卡命中高覆盖战力条贴图`);
  }
});

test('平板横向留边，内容区仍居中', () => {
  const f = lobbyFit(768, 1000);
  assert.ok(f.originX > 100, '平板两侧留边（背景铺满物理屏）');
  assert.equal(Math.round(f.originX + 430 * f.k / 2), 384, '内容区水平居中');
});

test('大厅设置按钮已移除；设置入口在账号窗口，点击后关闭账号窗口', () => {
  const w = 400, h = 700;
  const sr = Game.accountSettingsRect(w, h);
  const p = Game.accountPanel(w, h);
  assert.ok(sr.y > p.y && sr.y + sr.h <= p.y + p.h, '设置入口在账号面板内');
  assert.ok(sr.y > Game.accountWxProfileRect(w, h).y, '设置入口在资料授权按钮下方');

  const fake = {
    screenWidth: w, screenHeight: h,
    audioManager: { playButtonClick() {} },
    showToast() {}, _destroyWxProfileButton() { this.destroyed = true; },
  };
  Game.prototype._handleAccountTap.call(fake, sr.x + sr.w / 2, sr.y + sr.h / 2);
  assert.equal(fake._accountOpen, false, '点击设置后账号窗口关闭');
  assert.equal(fake._settingsOpen, true, '点击设置后设置面板打开');
  assert.equal(fake.destroyed, true, '原生资料按钮同步销毁');
});
