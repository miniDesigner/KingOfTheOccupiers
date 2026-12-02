/**
 * 合规口径守护：隐私政策 / 用户协议必须据实披露 openid + 云存档，
 * 申报与备案材料不得残留「零信息处理 / 数据不上传 / 无账号体系」等过时表述。
 *
 * 背景：微信云存档上线后，旧版申报材料仍按「单机零信息处理」承诺填写，
 * 与工程实际（openid 登录、profiles 整档上云、可选头像昵称、运营埋点）冲突，
 * 属上线前必须闭环的合规缺口。本测试把口径固化为断言，防止后续文档漂移。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function readDoc(relative) {
  return readFileSync(new URL(relative, import.meta.url), 'utf8');
}

const PRIVACY = readDoc('../docs/申报/版署/隐私政策.md');
const AGREEMENT = readDoc('../docs/申报/版署/用户协议.md');

const APPLICATION_DOCS = [
  '../docs/申报/版署/版署-01-游戏基本信息表.md',
  '../docs/申报/版署/版署-02-游戏内容与玩法说明.md',
  '../docs/申报/版署/版署-03-防沉迷与实名合规说明.md',
  '../docs/申报/版署/版署-04-游戏自审报告.md',
  '../docs/申报/版署/版署-05-申报流程与材料清单.md',
  '../docs/申报/微信备案/微信备案-01-备案信息填报底稿.md',
  '../docs/申报/微信备案/微信备案-02-流程与材料清单.md',
  '../docs/申报/微信备案/微信备案-03-合规自查与驳回规避.md',
  '../docs/申报/软著/软著-02-软件说明书.md',
  '../docs/申报/README.md',
];

test('隐私政策披露 openid 与云存档的采集方式', () => {
  assert.match(PRIVACY, /版本：V1\.[23]/);
  assert.match(PRIVACY, /实际信息收集清单/);
  assert.match(PRIVACY, /云函数 `login` 通过 `wx\.cloud\.getWXContext\(\)\.OPENID` 获取/);
  assert.match(PRIVACY, /openid 仅用于账号标识/);
  assert.match(PRIVACY, /整份游戏存档/);
  assert.match(PRIVACY, /`profiles`/);
  assert.match(PRIVACY, /保存期限/);
});

test('隐私政策披露可选微信资料与运营埋点，且不是实名认证', () => {
  assert.match(PRIVACY, /微信昵称、头像链接、性别（`userInfo`）/);
  assert.match(PRIVACY, /\*\*可选\*\*/);
  assert.match(PRIVACY, /`wx\.createUserInfoButton`/);
  assert.match(PRIVACY, /`player_id`/);
  assert.match(PRIVACY, /不是实名认证/);
  assert.match(PRIVACY, /过滤 `openid\/unionid\/phone\/idcard\/token`/);
});

test('用户协议与隐私政策口径一致并交叉引用信息清单', () => {
  assert.match(AGREEMENT, /版本：V1\.[23]/);
  assert.match(AGREEMENT, /openid 仅作账号标识，不是实名认证/);
  assert.match(AGREEMENT, /本地存档 \+ 微信云开发存档/);
  assert.match(AGREEMENT, /隐私政策》第一条 1\.6「实际信息收集清单」/);
});

test('V1.3 披露昵称随运营事件上报、仅用于玩家档案展示（方案 A）', () => {
  assert.match(PRIVACY, /版本：V1\.3/);
  assert.match(PRIVACY, /运营平台玩家档案 `app_users\.nickname`/);
  assert.match(PRIVACY, /不用于画像分析、不用于广告定向/);
  assert.match(PRIVACY, /额外携带已授权的昵称与头像链接/);
  assert.match(AGREEMENT, /版本：V1\.3/);
  assert.match(AGREEMENT, /随运营事件上报至游戏自有运营平台/);
});

test('备案底稿的隐私指引包含账号标识、整份云存档与可选资料', () => {
  const doc = readDoc('../docs/申报/微信备案/微信备案-01-备案信息填报底稿.md');
  assert.match(doc, /按联机提交/);
  assert.match(doc, /微信 openid \/ 账号标识（accountId）/);
  assert.match(doc, /用户存档（游戏进度、资源、兵种、段位、任务、邮箱、设置等整份档案）/);
  assert.match(doc, /微信昵称、头像链接、性别/);
  assert.match(doc, /与 `\.\.\/版署\/隐私政策\.md` 1\.6/);
});

const STALE_CLAIMS = [
  /无（原型阶段纯本地存档，无服务器、无账号体系）/,
  /无服务器、无数据上报，纯本地存档/,
  /无账号体系，纯本地存档/,
  /虽不收集信息/,
  /即使不收集个人信息也须公示/,
  /说明本地存档机制、数据不上传、无第三方 SDK 采集/,
  /不收集用户手机号、身份证号、位置、通讯录等任何个人信息/,
  /软件不收集、不上传用户个人信息/,
  /状态本地保存、不上传个人信息/,
];

test('申报与备案材料不再残留零信息处理口径', () => {
  for (const relative of APPLICATION_DOCS) {
    const text = readDoc(relative);
    for (const pattern of STALE_CLAIMS) {
      assert.doesNotMatch(text, pattern, `${relative} 仍含过时表述 ${pattern}`);
    }
  }
});

test('申报材料显式指向隐私政策 1.6 或 V1.2 文本', () => {
  const mustPointToDisclosure = [
    '../docs/申报/版署/版署-01-游戏基本信息表.md',
    '../docs/申报/版署/版署-02-游戏内容与玩法说明.md',
    '../docs/申报/版署/版署-04-游戏自审报告.md',
    '../docs/申报/微信备案/微信备案-01-备案信息填报底稿.md',
    '../docs/申报/README.md',
  ];
  for (const relative of mustPointToDisclosure) {
    const text = readDoc(relative);
    assert.match(text, /隐私政策\.md|隐私政策 1\.6|V1\.2/, `${relative} 未指向披露清单`);
  }
});
