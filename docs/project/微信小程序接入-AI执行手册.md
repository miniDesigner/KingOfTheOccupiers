# 微信小程序接入 · AI 执行手册

> 版本：**V1.0**　｜　更新：2026-12-04　｜　触发时点：**Stage C**——小程序账号与云环境已申请，隐私指引已配置
> 本册面向研发 / AI：微信登录、玩家信息变更为微信头像昵称、云存档的**代码链路与落地清单**。
> 后台申请、隐私指引勾选、弹窗配置、真机验收见《微信小程序申请-人工操作手册》。
> 素材参考：**项目资产《微信接入-程序执行手册》**（已落地实操手册，代码链路与部署命令以此为准）。
> **Stage B 前置预埋**：本册消费的云函数/集合骨架（§4）与头像昵称字段白名单（§3.3）须在初步架构阶段已按《新项目启动流程-总览》B-2/B-3 搭好。本册负责微信账号身份打通与真机验收，**不重复搭骨架**；若架构阶段未预埋，先回补再进入本册。

---

## 0. 两条必须满足的验收主线

| # | 主线 | 判定标准 |
|---|---|---|
| 1 | **进入游戏时用玩家微信账号登录** | openid → `acc_<openid>` 账号标识；清本地数据后按 openid 找回同一份存档；同一 openid 恒等于同一账号 |
| 2 | **玩家信息变更为微信头像和昵称** | 适龄提示确认后自动拉起系统隐私弹窗，同意后头像昵称写入玩家档案并展示；拒绝则降级为游客名，不阻断游戏 |

> 这两条是 Stage C 的 Gate。缺任意一条，都不能进入提审。

---

## 1. 两套环境，严禁混用

| 环境 | 用途 | 内容 |
|---|---|---|
| **游戏云**（本文） | 玩家云存档 | `profiles` / `accounts` / `match_records` 集合 + login/getProfile/putProfile/settle 云函数 |
| **运营平台** | GM / 埋点 / 玩家档案 | PostgREST + appKey；平台侧独立环境 |

- 旧项目云环境**不要复用**，避免串档与测试污染。
- 环境 ID 在三处必须一致：客户端 `CloudClient.CLOUD_ENV_ID`、`cloudbaserc.json.envId`、云函数配置。
- 微信云开发文档库 CloudBase MCP 看不到，唯一通道是微信开发者工具 CLI。

---

## 2. 微信登录与账号身份（主线 1）

### 2.1 启动开关

```js
// game.js：仅真微信环境开启云，浏览器预览 / Node 测试保持关闭
if (wx.cloud && wx.cloud.callFunction && wx.cloud.init) {
  globalThis.TK_CLOUD_ENABLED = true;
}
```

```js
// src/net/CloudClient.js
const CLOUD_ENV_ID = '<微信云环境ID>';   // 与 cloudbaserc.json 一致
_ensureCloudInit() { wx.cloud.init({ env: CLOUD_ENV_ID, traceUser: true }); }
```

### 2.2 登录链路（必须实现）

```
wx.cloud.callFunction('login')
  → 云函数 cloud.getWXContext().OPENID
  → accountId = 'acc_<openid>'，写/查 accounts 集合
  → 返回 { accountId, uid, nickname, openid, isNew }
  → AccountManager.bindCloudIdentity()：uid = accountId，旧游客 uid 留作 legacyUid
  → syncFromCloud()：拉 profiles 整档覆盖本地新档
  → 平台档案下发 syncPlatformProfile()：应用运营/GM 待下发指令（如已接平台）
  → 埋点 player_id 绑定 'wx_acc_<openid>' 并 flush
```

关键性质：
- **同一 openid 恒等于同一账号**，清本地数据后新生成的游客 uid 会被云端忽略，按 openid 找回原档。
- openid 只在云函数侧鉴权并返回客户端用于一次性绑定；客户端只保留派生的 `accountId`，**不把 openid 写入本地账号记录、不用于统计上报**。
- `accountId` 不是实名认证，也不用于身份核验。

### 2.3 账号标识三层口径（落地标准）

| 层 | 标识 | 用途 |
|---|---|---|
| 云存档主键 | `acc_<openid>` | `profiles` / `accounts` 业务主键，云函数按它检索 |
| 本地 AccountManager uid | `acc_<openid>` | 本地存档 key |
| 平台埋点 player_id | `wx_acc_<openid>` | 仅在埋点层加 `wx_` 来源前缀，供运营识别微信用户 |

- 本地游客 `u_<时间戳>_<随机>` 保持原样，不带 `wx_`。
- 前缀只作用于上报运营平台的 `player_id`，**云账号主键不改**（改主键会导致旧档查不到）。
- 账号面板对玩家只读：显示唯一微信账号，**不暴露登录/切换/注销按钮**。

---

## 3. 玩家信息变更为微信头像昵称（主线 2）

### 3.1 接口选择（关键：getUserProfile 已失效）

`wx.getUserProfile` 在真机只返回灰色默认头像与「微信用户」，拿不到真实资料。当前通道组合：

1. **启动即授权（主路径）**：适龄提示确认后主动调 `wx.requirePrivacyAuthorize()` 拉起系统隐私弹窗，玩家同意后 `wx.getUserInfo` 静默取资料，**无需点游戏内按钮**。
2. **账号面板兜底**：未授权/玩家拒绝后，账号面板「授权/更新微信资料」按钮走 `wx.createUserInfoButton` 原生按钮手动补授权。
3. **兼容回退**：`wx.getUserProfile` 仅在非小游戏容器、`createUserInfoButton` 不可用时退化使用。
4. `wx.authorize({scope:'scope.userInfo'})` 不会弹窗，**不用于取资料**。

> 业务入口仍命名为 `getUserProfile` 语义，但底层不依赖已失效的头像昵称能力。

### 3.2 授权链路（必须实现）

```
【启动即授权】
适龄提示确认 → _maybeAutoRequestWxProfile()
  → 查询授权状态（已授权则静默取）
  → 未授权则 ensurePrivacyAuthorized()（requirePrivacyAuthorize 系统弹窗）
  → fetchAuthorizedUserProfile()（getUserInfo）
  → nickName !== '微信用户' 才应用（避免假资料覆盖）
  → ProfileManager.setWxUserInfo() + 埋点昵称 + 云存档 + toast

【手动兜底】
账号面板「授权/更新微信资料」
  → ensurePrivacyAuthorize()
  → 创建原生 UserInfoButton（坐标需含 safeAreaTop）
  → onTap 成功 → 字段白名单归一化
  → 同上存档/埋点/云同步链路
```

### 3.3 资料字段与优先级

- 字段白名单：`nickName / avatarUrl / gender / language / city / province / country / source / authorizedAt`；**不存 openid / unionId**。
- 昵称优先级：已授权的 `userInfo.nickName` > 云端账号旧 nickname（防止回滚玩家授权后的昵称）。
- 边界：头像 URL 已入库，但 Canvas 若未画圆形头像，则**不需要**配 `downloadFile` 合法域名。

### 3.4 行为对照（实现后自检）

| 场景 | 期望行为 |
|---|---|
| 首次进入，后台已配好 | 适龄提示确认后自动弹系统隐私框 → 同意 → 昵称头像写入档案并同步云存档 |
| 玩家点「拒绝」 | 静默降级，显示默认游客名，游戏正常进行；账号面板原生按钮仍可补授权 |
| 已授权过 | `getUserInfo` 静默刷新，不弹窗 |
| 后台未配置 | 弹窗可能不含头像昵称项，`getUserInfo` 拿不到 → 静默降级 |
| 想手动再授权 | 账号面板「授权/更新微信资料」原生按钮 |

> 🔴 原生按钮没有 `update()`：面板开关、几何变化、切后台都会 `destroy()` 后按新几何重建，避免 Canvas 上残留原生层。

---

## 4. 云存档（支撑主线 1 的持久化）

### 4.1 集合与云函数

- 集合：`profiles`（整档）、`accounts`（账号元数据）、`match_records`（对局记录）。
- 云函数：`login` / `getProfile` / `putProfile` / `settle` / `initCollections`。
- 云函数超时：微信云默认 3 秒；`cloudbaserc.json` 与函数目录 `config.json` 的 timeout **均不生效**，只能在网页控制台手改。

### 4.2 读写策略

- 启动只在云同步 await 成功后才绑定 `accountId`，避免竞态写空档。
- `version` 乐观锁；409 冲突用本地 / 云端 / 上次服务端数据三方合并。
- settle 后同步版本；切号调 `resetSession()` 清空云会话。
- `onHide` 冲刷待写数据。

### 4.3 已知坑（务必规避）

| 坑 | 规避 |
|---|---|
| `-502005 collection not exists` | 写前 `ensureCollection()` 建集合，不要靠手工预建 |
| `-501001 ResourceExist Table exist` | 集合已存在的报错不能误判为「不存在」，否则错误被重抛 |
| 云函数依赖缺失 | 每个云函数目录补齐 `wx-server-sdk` 依赖，部署前检查 |
| 手工锁字段被覆盖 | 写玩家档案走 RPC（如 `gm_sync_app_user_extra`），禁止直接 PATCH |

---

## 5. 合规披露的程序侧实现

- 适龄提示 8+：加载页常驻官方图标 + 首次确认弹窗；未成年人拦截用红色感叹号。
- 官方隐私授权弹窗：走官方组件路线，不接管自定义 `wx.onNeedPrivacyAuthorization`（除非后台要求）。
- 用户协议 / 隐私政策：游戏内设置页提供入口（文本见申报材料）。
- 埋点：player_id 用 `wx_acc_<openid>`；有云存档/上报时不得按「单机零信息处理」承诺。

---

## 6. 部署与运维

### 6.1 首次部署

```bash
# 微信开发者工具 CLI（CLI 无 invoke、无 config 子命令）
"E:/微信web开发者工具/cli.bat" cloud functions deploy --env <微信云环境ID> --name <函数名>
```

> 云函数超时只能在 `cloud.weixin.qq.com` 网页控制台手改，CLI / config.json 都不生效。

### 6.2 日常变更

- 改配置 `config/*.json` 后必须运行 `node tools/build-config-js.mjs`（若有该生成脚本）。
- 业务真相源在 `src/`，根目录 `game.js` 仅入口桩。
- 提交前跑全量测试：`node --test "tests/test-*.mjs"`。

---

## 7. 程序侧排障 FAQ

| 现象 | 根因 / 处理 |
|---|---|
| 启动日志报 `-502005` | 集合未建；检查 `ensureCollection()` 是否在写前调用 |
| `settle` 报 `ResourceExist Table exist` | 集合已存在的报错被误判为不存在；修正正则匹配再重试 |
| 云函数 `ACCESS_TOKEN_INVALID` | 环境或凭证错误；核对 env 与云函数配置 |
| 云函数 3 秒超时 | 并行化内部请求 + 网页控制台改 timeout |
| 拿不到头像昵称但无报错 | 后台隐私指引未勾「昵称、头像」或 `getUserInfo` 返回「微信用户」被拒绝写入 |
| 原生按钮残留在 Canvas 上 | 面板开关/切后台未 destroy 重建；补生命周期处理 |
| 两个微信号串档 | accountId 未按 `acc_<openid>` 隔离，或误用游客 uid 做主键 |

---

## 8. 文件速查（落地检查表）

| 关注点 | 典型位置 |
|---|---|
| 云开关 | `game.js` |
| 云客户端 / 环境 ID | `src/net/CloudClient.js` |
| 账号身份绑定 | `src/meta/AccountManager.js`、`src/meta/PlayerProfile.js` |
| 微信资料链路 | `src/net/WxUserProfile.js` |
| 埋点 player_id 前缀 | `src/net/PlatformTracker.js` |
| 云函数 | `cloudfunctions/login`、`getProfile`、`putProfile`、`settle`、`initCollections` |
| 合规弹窗 | `src/system/ComplianceSystem.js`、`RenderSystem._drawComplianceOverlay()` |
| 测试 | `tests/test-wx-user-profile.mjs`、`tests/test-cloud-restore-after-local-clear.mjs` |
