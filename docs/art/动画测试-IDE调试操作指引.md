# 动画测试 · 微信开发者工具 IDE 操作指引

> 配套文档：`动画测试-添加兵种角色操作指引.md`（浏览器预览 / 纯 UI / 图集接入细节）
> 适用：在微信开发者工具中给《占地之王》添加兵种角色并进入战斗，目检 2.5D + 8 方向帧动画表现。

---

## 0. IDE 与浏览器预览的 5 个关键差异

| 项 | 浏览器预览（`:8890`） | 微信开发者工具 IDE |
|---|---|---|
| 入口 | `preview/index.html`（原生 ES Module） | `game.js`，先 `wx.loadSubpackage({name:'art'})` 再 `safeBootstrap()` |
| 配置读取 | `fetch config/*.json` | `require config/*.js`，**改 JSON 必须重编译 `.js`** |
| 调试实例 | `window.__game` | `globalThis.__game`（`game.js:223` 已暴露，无需新增） |
| 存档 | 浏览器 `localStorage` | `wx.setStorageSync`，key 为 `territory_king_profile_<账号id>`（多账号模型） |
| 美术资源 | 直接读 `assets/` | `assets/` 为 `art` 分包，受 IDE 分包缓存影响 |
| 账号数据调试入口 | 无 | `globalThis.__TK_DEBUG`（入口阶段安装，仅 IDE 环境、真机不暴露） |

**旧方法为什么不行**：IDE Console 的 `require('./src/meta/ProfileManager.js')` 相对路径不等于主包根目录，常报模块找不到；即使成功，多账号存档 key 带账号 id 后缀，改固定 `territory_king_profile` 不会作用到当前账号；另外上阵 6 槽若填重复兵种，读档时 `PlayerProfile.fromJSON` 会整体重置为默认 6 兵种。按下面 §3 的方法操作。

当前 IDE 已打开项目 `kingoftheoccupiers`（appid `wxd68a1ef6432527b3`，`compileType: game`，基础库 3.18.3）。

---

## 1. 前置：每次改配置 / 代码后必做

```bash
cd /e/GitRep/KingOfTheOccupiers
node tools/build-config-js.mjs
```

> `project.config.json` 的 `packOptions.ignore` 排除了 `config/*.json`，IDE 只读 `config/*.js`。**只改 JSON 不跑这条命令，IDE 里读到的仍是旧配置**（最常见坑）。

然后在 IDE 工具栏点 **「编译 → 清缓存并重新编译」**（或「详情 → 本地设置」清文件缓存），避免旧 `config.js`、旧存档、旧 `art` 分包缓存干扰。

---

## 2. 方法一（最稳，推荐）：改默认上阵配置 + 清缓存

适合给测试包 / QA 固定阵容，不依赖 Console。

1. 编辑 `config/deployables.json` 的 `defaultDeployment.units`，把 1 号槽换成幼龙：

```json
"defaultDeployment": {
  "units": ["dragonling", "knight", "berserker", "archer", "crossbowman", "paladin"]
}
```

2. 重新编译配置：

```bash
node tools/build-config-js.mjs
```

3. IDE 点 **「清缓存并重新编译」**，并清掉旧测试档：
   - IDE「调试器 → Storage / 本地存储」面板删除 `territory_king_profile*` 键；或
   - Console 执行 `wx.clearStorageSync()` 后再「清缓存并重新编译」
   > 清档会重置合规同意与账号绑定，重新进入时按正常流程点一次同意即可。

4. 进入大厅 → **「开战」** → 等待己方兵营产出幼龙行军。

**兵种序号对照**：`dragonling` = 第 38 号（Q6 幼龙），对应 `unit_38.png` / `unit_small_38.png` / 基准批 v2 `unit38_*_core_v2.png`；解锁成本 500 星尘 + 1200 金币。

---

## 3. 方法二（推荐，最快）：直接修改「当前账号」数据

IDE 启动时（`game.js` 入口阶段 → `installDevProfileDebug`）已自动安装 `globalThis.__TK_DEBUG`，不依赖 `art` 分包下载。**无需 `require`、无需关心账号 id、无需改项目文件**，打开「调试器 → Console」直接调用（若报未定义，先点「清缓存并重新编译」，见 §6.1）。

### 3.1 一行命令：解锁幼龙 + 上阵 + 开战

```js
__TK_DEBUG.useDragonling()
```

等价于：给当前账号 999999 金币/钻石/星尘 → 解锁 `dragonling`（幼龙，第 38 号 Q6）→ 上阵 1 号槽 → 保存当前账号存档 → 清上阵缓存 → 固定种子 `20261230` 开战。

**再执行一行，立刻生成 8 方向幼龙队伍目检帧动画**（不用等兵营随机产出）：

```js
__TK_DEBUG.spawnDragonling()
```

### 3.1.1 若 Console 报 `__TK_DEBUG is not defined`：改用 Storage 命令信箱

实测（2026-12-31）：IDE 调试控制台的求值环境与游戏 JS 主域**可能不是同一个 VM**。日志能证明主域已安装（`[TK_DEBUG] IDE 账号调试已就绪`、扩展保存存档成功），但 Console 里 `__TK_DEBUG` / `GameGlobal.__TK_DEBUG` 仍读不到。此时可用两边共享的 Storage 触发，主域约 0.4s 内轮询执行：

```js
// ① 解锁幼龙 + 上阵 + 开战
wx.setStorageSync('territory_king_debug_cmd', { op: 'useDragonling', id: Date.now() })
// ② 进入战斗后生成 8 方向幼龙队伍
wx.setStorageSync('territory_king_debug_cmd', { op: 'spawnDragonling', id: Date.now() })
// ③ 查看执行结果（ok / result / error）
wx.getStorageSync('territory_king_debug_ack')
// ④ 任意改存档
wx.setStorageSync('territory_king_debug_cmd', { op: 'patch', id: Date.now(), profile: { gold: 999999 } })
```

支持的 `op`：`patch`（带 `profile`）、`useDragonling`（可带 `seed`）、`spawnDragonling`、`battle`、`reload`、`status`。`__TK_DEBUG` 也顺手挂在 `wx.__TK_DEBUG` 上，可先试 `typeof wx.__TK_DEBUG`。

### 3.2 任意修改当前账号数据

```js
__TK_DEBUG.patch({
  gold: 999999,
  stardust: 999999,
  collectedUnits: { dragonling: { level: 1, recruitCount: 0 } },
  deployment: { units: ['dragonling', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] }
})
__TK_DEBUG.battle(20261230)   // 清缓存 + 按固定种子重开一局
```

`patch()` 为**深合并**（不会清空其他已收集兵种），写完立即 `wx.setStorageSync` 到当前账号 key，并自动 `_invalidateDeploymentBundle()` + `syncProfile()`。

> **关键约束**：`deployment.units` 的 6 个槽**必须不重复且均已收集**。`PlayerProfile.fromJSON` 在每次读档时检测到重复会上阵整体重置为默认 6 兵种（这正是过去「改了存档却不出幼龙」的根因）。`patch()` 已自动规整重复槽并打印日志。

### 3.3 全部命令

| 命令 | 作用 |
|---|---|
| `__TK_DEBUG.status()` | 查看安装状态、platform、启动阶段、存档 key、云同步开关 |
| `__TK_DEBUG.help()` | 在 Console 打印全部用法 |
| `__TK_DEBUG.storageKey()` | 打印当前账号的准确存档 key（用于 Storage 面板定位） |
| `__TK_DEBUG.get()` | 返回当前账号存档对象（可直接改字段后 `__TK_DEBUG.save()`） |
| `__TK_DEBUG.patch({...})` | 合并字段、自动规整上阵、立即落盘并清缓存 |
| `__TK_DEBUG.save()` | 把内存存档写回当前账号 key |
| `__TK_DEBUG.reload()` | 从 Storage 面板手改后的 JSON 重新加载并即时生效 |
| `__TK_DEBUG.battle(seed)` | 清上阵缓存并按固定种子重开一局（默认 20261230） |
| `__TK_DEBUG.useDragonling(seed)` | 一键解锁幼龙 + 上阵 + 开战（传 `null` 只改数据不开战） |
| `__TK_DEBUG.spawnDragonling()` | 当前战斗直接生成 8 方向幼龙队伍，立即目检帧动画 |
| `__TK_DEBUG.cloud(true\|false)` | 修改数据时默认暂停云同步，避免测试档推云端；需要测云同步时手动开启 |

### 3.4 纯 IDE Storage 面板直接改存档 JSON（不写 Console 命令）

适合想手工改任意字段（等级、货币、羁绊等）的场景：

1. 先在 Console 执行 `__TK_DEBUG.storageKey()`，得到当前账号 key，例如 `territory_king_profile_acc_default`
2. 打开 **「调试器 → Storage / 本地存储」**，找到这个 key 对应的 JSON，编辑三处：
   - `collectedUnits` 增加 `"dragonling": { "level": 1, "recruitCount": 0 }`
   - `deployment.units` 改为 `["dragonling","knight","berserker","archer","crossbowman","paladin"]`（**6 个不重复**）
   - `gold` / `stardust` 按需调大
3. 保存该 JSON 后，在 Console 执行 **`__TK_DEBUG.reload()`** —— 直接重读 Storage 并即时生效，**不需要重新编译或重启 IDE**
4. 执行 `__TK_DEBUG.battle(20261230)` 开战，再 `__TK_DEBUG.spawnDragonling()` 立刻看 8 方向动画

> 云同步保护：调用 `patch` / `reload` / `useDragonling` 时若检测到云同步开启，会自动暂停本会话云推并打印提示，防止测试数据覆盖正式云端存档。

---

## 4. 方法三：纯 IDE 模拟器 UI（零代码）

1. 大厅 → **招募 / 抽卡**，解锁 **幼龙（Q6，第 38 号）**（需 500 星尘 + 1200 金币，可用方法二先给资源）
2. 底部导航 **布阵** → 点幼龙兵种卡 → **兵种详情**
3. 点 **「上阵」** → 在 **替换窗口** 选 1 个槽位（1–6）
   > 2026-12-11 起已取消长按拖拽，统一走「详情 → 上阵 → 替换窗口选槽位」
4. 回大厅 → **「开战」**

代码入口：`Game.js:1243 _handleDeployDragEnd`、`Game.js:1459 _openUnitDetail`、`DeploymentSystem.js:141 unlockUnit`、`DeploymentSystem.js:430 generateBundle`。

---

## 5. v2 新动画已接入（2026-12-30 完成）

添加兵种后即可直接看到 **45° 俯视 + 8 方向帧动画**，无需再手动晋升图集。已落地：

| 文件 | 变更 |
|---|---|
| `assets/units/anim/` | 10 张 PNG-8 图集（≈161 KB）：幼龙 8 方向独立图集（N/NE/E/SE/S/SW/W/NW）+ 通用石砖 + 兵营基座 |
| `assets/PLACEHOLDER-MANIFEST.csv` / `src/system/ArtManifest.js` | 追加 `AN-01..07`，清单 315 → 322 条 |
| `src/system/AnimAtlasSystem.js`（新增） | 12fps 切帧、4×4 单元格裁剪、8 方向各一张独立图集（`MIRROR_FROM` 为空，不再做镜像翻转）、2.5D 元数据 |
| `src/system/ArtSystem.js` | `draw()` 新增 `opts.flipX` 镜像翻转（v3 八方向独立图集后已不传该参数） |
| `src/system/RenderSystem.js` | 幼龙按 8 方向切帧（attack 6f / move 6f）、高度轴 `z=14` 与联动投影、队伍按 y 深度排序、地块翻开 6 帧、建筑受击/摧毁帧动画队列；朝向改为取 `waypoints[waypointIndex]`（原先取恒为 0 的 `targetPixelX/Y`，导致全部队伍朝原点 NW） |
| `src/system/CombatSystem.js` | 建筑受击/摧毁时触发 `triggerBuildingAnim` |

**仅 `unit_38` 幼龙有帧动画**，其余 39 兵种回退静态 `unit_small_XX`，建筑动画仅 `barracks` 基座。查看动画时可在 IDE Console 调 `ArtSystem.setAlpha(1)` 提高贴图透明度（默认 `config/game.json` 为 0.5）。

**IDE 操作**：点一次「清缓存并重新编译」刷新 `art` 分包即可，然后按 §2/§3 添加幼龙开战。

**校验已通过**：`frame_check.py --fps 12` 退出码 0（7 组 / 失败 0）；`node tests/check-imports.mjs` 69 文件全绿；`test-battle-unit-animation.mjs` 全绿；浏览器预览实测 5 张图集全部 ready、8 队幼龙正常切帧、0 页面错误；包体 16.63 MB（< 30 MB）。

---

## 6. IDE 运行期排错

### 6.1 `__TK_DEBUG is not defined` 排查（2026-12-30 加固）

`game.js` 入口现已提前安装调试入口（不依赖 `art` 分包与 `bootstrap()`），并放宽 IDE 平台判定（`devtools` / `windows` / `mac` / 空值 / `getSystemInfoSync` 未就绪均可安装；真机与浏览器预览仍不暴露）。若仍报未定义，99% 是 IDE 还在跑旧代码。

按顺序执行：

1. IDE 工具栏 **「编译 → 清缓存并重新编译」**（必要时重启 IDE），重新进入游戏；
2. Console 粘贴诊断，确认安装状态与启动阶段：

```js
console.log({
  debug: typeof __TK_DEBUG, stage: typeof __TK_BOOT_STAGE,
  game: typeof __game, cloud: typeof TK_CLOUD_ENABLED,
  ggSame: typeof GameGlobal !== 'undefined' ? GameGlobal === globalThis : 'no-GameGlobal',
  ggDebug: typeof GameGlobal !== 'undefined' ? typeof GameGlobal.__TK_DEBUG : 'n/a',
  ggStage: typeof GameGlobal !== 'undefined' ? typeof GameGlobal.__TK_BOOT_STAGE : 'n/a'
})
```

> **关键机制**：IDE 调试控制台与游戏主域可能不在同一个 VM。`game.js` 与 `DevProfileDebug.js` 已把 `__TK_DEBUG` / `__game` / `__TK_BOOT_STAGE` / `TK_CLOUD_ENABLED` 双写到 `GameGlobal` 与 `globalThis`，并附加到 `wx`（`wx.__TK_DEBUG`）。只有 `ggDebug` 为 `object` 时直接用 `GameGlobal.__TK_DEBUG.xxx()`；若 Console 里这些都读不到但游戏日志/面板功能正常，说明主域已安装、仅控制台读不到 —— 用 §3.1.1 的 **Storage 命令信箱**（`wx.setStorageSync('territory_king_debug_cmd', {...})`），这是扩展与 Console 都验证可用的通道。

- `__TK_DEBUG` 为 `object` 且 `__TK_BOOT_STAGE === 'bootstrap'` → 正常，直接 `__TK_DEBUG.useDragonling()`；
- `__TK_DEBUG` 为 `object` 但 `gameReady: false`（先 `__TK_DEBUG.status()`）→ 分包未加载成功，查 `[boot]` 日志；
- `ggStage` / `ggDebug` 也为 `undefined` → 编译缓存未刷新或代码未同步，重启 IDE 并确认 `game.js` 顶部包含 `_setBootGlobal('__TK_BOOT_STAGE', 'entry')` 与 `installDevProfileDebug(null)`。
- **热重载说明**：小游戏「本地设置」无热重载开关，`compileHotReLoad` 对本问题不是根因（项目私有配置已恢复不改）；真正原因是 IDE 未重新加载 `game.js` 入口，完整重编译后 Console 必出现 `[TK_BOOT] game.js entry loaded` 与 `[TK_DEBUG] IDE 账号调试已就绪 (platform=devtools, game=pending)` + `[TK_DEBUG] 已绑定 Game 实例`。

3. **应急兜底（不改代码、不重编译）**：若急需立刻看动画，可直接在 Console 改当前所有账号存档，再重启游戏读档：

```js
wx.getStorageInfoSync().keys
  .filter(k => k.startsWith('territory_king_profile_'))
  .forEach(k => {
    const p = wx.getStorageSync(k) || {};
    p.gold = 999999; p.diamond = 999999; p.stardust = 999999;
    p.collectedUnits = { ...(p.collectedUnits || {}), dragonling: { level: 1, recruitCount: 0 } };
    p.deployment = { ...(p.deployment || {}),
      units: ['dragonling', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] };
    wx.setStorageSync(k, p);
  });
```

执行后点「清缓存并重新编译」读档，再走 §2 开战（幼龙已在 1 号槽）。

### `worker path empty` 报错（IDE 2.02.2612020 / 基础库 3.18.3）

报错栈位于 `E:\微信web开发者工具\resources\app.asar\js\...`，属于 **IDE 内部编译流程的报错**，不是本游戏代码抛出，也不会中断游戏。

**已从 IDE 安装包源码定位到确切代码路径**（`resources/app.asar` → `js/8fd55709f2317870f49b21a86699363d.js`）：

```js
// getGameWorkerBundleCached：为小游戏编译 `/__WORKER__/worker.js` 时
const d = await getGameAppConfigCached(i);              // 读根目录 game.json
const p = typeof d.workers === 'string' ? d.workers : d.workers?.path;
if (!p) throw new Error("worker path empty");           // ← 这里抛出
```

调用链与触发原因：
1. 游戏运行时（基础库 `WAAccelerateWorker.js`，用于激励视频/弹窗内容解析、网络拦截、AES 存储等）通过 `createWXLibWorker("WAAccelerateWorker.js", …)` 请求 IDE 的 `/__WORKER__/worker.js?libName=WAAccelerateWorker.js`；
2. IDE 的请求分发（`js/a9cc11502efe0e26cce81894f7c858be.js`）**只在 `libName` 参数存在时**才走内置库分支；该版本转发时丢了 `libName` → `extraLibName` 为空 → 掉进「编译游戏自己的 workers 目录」分支；
3. 本项目 `game.json` 按设计**没有 `workers` 字段**（全项目无 `wx.createWorker`，README 第 6 条要求不写空值、不用就不配）→ `p` 为空 → 抛 `worker path empty`；
4. 外层 `getGameWorkerBundle` 已 `try/catch` 并 `displayErrorByWinId` 上报，**返回空字符串**，游戏继续运行。真机不受影响（真机不会向 IDE 要 worker）。

因此这不是项目配置问题，也不需要「补一个 workers 目录」去迎合（那是假修复，还可能让基础库拿到错误脚本）。处理：

1. **可忽略**：只要模拟器画面正常、游戏可进入，把它当 IDE 内部告警。
2. 想消掉红字只能换 IDE 版本（升级到修复该转发 bug 的版本，或回退 1.06.x 稳定版）；「清缓存 / 重启 / 换基础库版本」均无效（已实测重启后必现）。
3. 不要为此在 `game.json` 里加 `"workers": "" / [] / 占位目录`（前者编译直接报错，后者见上）。

| 现象 | 原因 | 处理 |
|---|---|---|
| 改了 `deployables.json` 但 IDE 阵容没变 | 未执行 `tools/build-config-js.mjs`，或 IDE 缓存旧 `config.js` | 跑编译脚本 + IDE「清缓存并重新编译」 |
| `__TK_DEBUG` 未定义 | ①IDE 仍在跑旧 `game.js`（未重新编译）；②主域已安装但控制台与主域不在同一 VM（见 §3.1.1） | 先重编译；若日志已有 `[TK_DEBUG] IDE 账号调试已就绪`，改用 Storage 命令信箱 `wx.setStorageSync('territory_king_debug_cmd', { op: 'useDragonling', id: Date.now() })`；真机与浏览器预览不会安装调试钩子 |
| 改了存档但重启后幼龙消失 | `deployment.units` 填了重复兵种（如 6 槽全幼龙），读档时被 `PlayerProfile.fromJSON` 重置为默认 | 使用 `__TK_DEBUG.useDragonling()` 或保持 6 槽不重复且已收集；`patch()` 会自动规整 |
| 改了存档但当前画面没变 | 只改了 Storage 没重载内存，或 `deploymentBundle` 缓存未清 | Storage 手改后执行 `__TK_DEBUG.reload()`；内存改动后用 `__TK_DEBUG.patch()` / `__TK_DEBUG.battle()` |
| 存档被云同步覆盖 | 云同步开启时本地测试档被云端覆盖或反向推送 | 调用任意 `__TK_DEBUG` 写方法会自动暂停云同步；如需手动切换用 `__TK_DEBUG.cloud(false)` |
| 资源仍是旧图 / 分包没更新 | `art` 分包缓存 | IDE「清缓存并重新编译」，必要时删除项目下的缓存目录重开 |
| 白屏 / 启动报错 | 分包加载失败或脚本错误 | Console 查 `[boot]`、`[global error]`；读 `globalThis.__lastScriptError` 与 `globalThis.__lastLoopError` |
| 幼龙迟迟不产兵 | 6 槽随机抽兵 + 生产时间较长 | 6 槽全设 `dragonling`，或固定种子 `initBattle(20261230)` |
| 真机与 IDE 表现不一致 | 真机走 `config/*.js` 且依赖分包下载 | 真机预览前务必重编译配置；IDE 点「预览」扫码验证 |

> **Windows CLI 备注**：若需要用命令行打开/真机预览，用原安装路径直跑 `node.exe cli.js open --project E:/GitRep/KingOfTheOccupiers` 或 `auto-preview --project ...`，不要用 `cli.bat`（Node 20+ spawn `.bat` 会 EINVAL），也不要用 junction 改路径（会丢失 IDE 用户数据配置）。

## 7. 微信开发者工具扩展面板：IDE 账号数据面板

不想在 Console 敲命令时，可用与「数值配置编辑器」同形态的微信开发者工具扩展「占地之王 · IDE 账号数据面板」（源码在 `tools/vscode-extension/kotc-account-inspector/`，本机已按旧插件同样方式安装到 `%LOCALAPPDATA%\微信开发者工具\User Data\<profile>\Default\Editor\extensions\moruo-games.kotc-account-inspector-1.0.0\` 并注册到同目录 `extensions.json`）：

- 打开方式：**完全重启微信开发者工具**后，在「扩展」栏确认已启用，再按 **Ctrl+Alt+I**，或命令面板执行「KOTC: 打开 IDE 账号数据面板」。
- **IDE 登录微信账号**：读取 `reduxPersist:user` 展示头像、昵称、OpenID、性别地区与 `/v2/islogin` 登录态，只读；微信资料需在微信客户端修改或在 IDE 工具栏切换账号，扩展不会篡改登录身份。
- **项目配置**：展示并可编辑白名单字段（AppID、项目名、基础库、编译类型），其余 IDE 自动补齐字段原样保留。
- **当前游戏账号存档**：自动定位 `WeappSimulator/WeappStorage/storage_*_<openid>.json` 中 `territory_king_accounts.current` 对应的 `territory_king_profile_*`，可表单化编辑金币/钻石/星尘/上阵 6 槽，或编辑完整 JSON；内置「资源拉满」「幼龙 8 方向测试配置」「解锁常用兵种」预设，保存前自动校验 6 槽不重复。
- **生效与备份**：保存时先备份到 `.backup/ide-storage/`，再通过微信开发者工具官方 CLI 把 patch 命令写进 `territory_king_debug_cmd` 信箱，由游戏主域 `__TK_DEBUG.patch()` 执行（同步内存 + Storage + 暂停云同步 + 清上阵缓存），并把磁盘缓存对齐为同一份；因此改完立即生效、不会被引擎旧内存刷回，也无需再点「编译」。
- **运行时不可用的回退**：若 IDE 未启动模拟器或未打开本项目（CLI 报 `cant find runtimeid by projectpath`），保存不会中断，而是自动回退**直接写入磁盘存档**并在面板提示「已写入磁盘存档，请在 IDE 点一次『编译』读档」；连续失败 15 秒内走熔断快速路径，不再重复等待超时。
- 面板顶部「数值配置编辑器」按钮（等价快捷键 **Ctrl+Alt+K**）会调用已安装的独立扩展「占地之王 · 数值配置编辑器」（编辑 `config/*.json` 并自动重建 `config/*.js`）；
- 脱敏 UI 预览：`preview/kotc-account-inspector.html`。

### 7.1 两个扩展的注册与恢复

「占地之王 · 数值配置编辑器」与「占地之王 · IDE 账号数据面板」是两个独立扩展，分别安装在 `%LOCALAPPDATA%\微信开发者工具\User Data\<profile>\Default\Editor\extensions\`，并在同目录 `extensions.json` 注册：

| 扩展 ID | 名称 / 快捷键 | 项目源码 |
|---|---|---|
| `moruo-games.kotc-config-editor` | 占地之王 · 数值配置编辑器 / `Ctrl+Alt+K` | `tools/vscode-extension/kotc-config-editor/` |
| `moruo-games.kotc-account-inspector` | 占地之王 · IDE 账号数据面板 / `Ctrl+Alt+I`（面板内也可唤起配置编辑器） | `tools/vscode-extension/kotc-account-inspector/` |

> 两个扩展不要合并注册同一命令：`kotcConfigEditor.open` 只由 `kotc-config-editor` 提供，`kotcAccountInspector.open` 只由 `kotc-account-inspector` 提供。

若 IDE「扩展」栏少显示某个扩展，按以下顺序排查与恢复（不会改动功能代码）：
1. 完全退出微信开发者工具；
2. 检查 `...\Default\Editor\extensions\.obsolete` **是否存在**：若其中包含 `"moruo-games.kotc-config-editor-1.0.0":true`（或另一扩展），说明该扩展被 IDE 标记为「待删除的废弃扩展」，列表不会显示也不会加载——**删除该项，整个文件只剩空对象时直接删除 `.obsolete` 文件**；
3. 核对 `extensions.json` 中两条 `moruo-games.*` 注册项的 `metadata.id` **必须互不相同**（如分别填 `moruo-games.kotc-config-editor` / `moruo-games.kotc-account-inspector`）：扫描后该值会成为扩展标识的 uuid，若两条相同（例如都写 `moruo-games`），IDE 会按 uuid 判重把两个扩展合并成一个，扩展列表只会显示其中一个；
4. 确认 `extensions.json` 中两条 `moruo-games.*` 注册项都在，且对应目录与 `package.json` 存在；
5. 删除 `...\Default\Editor\user-data\CachedProfilesData\__default__profile__\extensions.user.cache`（IDE 重启后会按 `extensions.json` 重新扫描）；
6. 重开项目，在「扩展」栏点刷新；必要时也可直接用快捷键 `Ctrl+Alt+K` / `Ctrl+Alt+I` 验证命令是否可用。
5. 本机改动前的扩展目录与 `extensions.json` 备份在 `.backup/ide-extensions/20261231/`。

