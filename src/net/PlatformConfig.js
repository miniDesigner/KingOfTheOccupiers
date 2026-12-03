/**
 * 小程序数据管理平台 — 接入配置（运维配置，非游戏数值）
 *
 * 平台文档：项目资产《小程序接入数据平台说明》v3.10.8 / 2026-12-03
 * 看板：https://mini-management-d0flwzdnf201202a-1463521202.tcloudbaseapp.com/
 *
 * 2026-11-27 平台修复后正式启用：
 *   - 平台已在 tenants 表登记「占地之王」（租户 id=5，active），分配正式 appKey
 *   - 平台云函数已兼容旧口径，本模块同步升级到 v2.1 标准事件（app_launch/login）
 *
 * 2026-12-03 对齐平台 v3.10.6/7/8（上报口径增补）：
 *   - v3.10.6：新增 platform（来源平台）与 extra.playerType（账号类型）；SDK 已支持
 *   - v3.10.7：统计下拉仅管理端变化，上报口径不变
 *   - v3.10.8：新增 /api/user-fields/open 与 reportProfile()；我方最终配置 5 个档案字段（3 资源 + 2 进度）
 *   - 平台文档中 9 分页 / GM 指令定制为管理端变化，事件主口径不变
 *
 * 2026-12-02 对齐平台 v3.10（接入方法更新）：
 *   - 看板 9 分页 / GM 指令按小程序定制 / 小程序选择置顶（均为管理端变化，事件口径不变）
 *   - v3.8 起 GM 开放接口 /api/gm/open；v3.10 扩到 8 个 action：
 *       ping/capabilities/pull/ack + config:list/save/delete/sync
 *   - ★ 2026-12-02 15:00 平台改口径：全部 8 个 action 统一用 appKey 鉴权，appSecret 已取消
 *     （ping.hint 原文「全部 action 统一用 appKey 鉴权，按租户隔离」，实测 config:list 仅 appKey 即 ok）
 *   - v3.10 指令配置权下放小程序：指令集/参数/选项由我方 config:sync 设定
 *   - GM 只在服务端对接：cloudfunctions/gmDispatcher；客户端不直连，凭证不入客户端
 *   - 公告改走 /api/announcements/open（平台 public 接口 401，见 2026-12-03 修复报告）
 *
 * 外部依赖状态（2026-11-27 收尾确认）：
 *   - 微信后台 request 合法域名已完成配置：
 *     https://mini-management-d0flwzdnf201202a-1463521202.ap-shanghai.app.tcloudbase.com
 *   - 隐私政策法务项：本 SDK 为开发组内部埋点，经确认可忽略，无需改法律文本。
 * player_id 取稳定账号标识（平台侧为 wx_acc_<openid>，游客为本地 u_），不构成可直接识别自然人的个人信息。
 */
export default {
  enabled: true,
  // 平台分配的正式上报凭证（租户 id=5 / kingoftheoccupiers / wxd68a1ef6432527b3）。
  // appKey 是上报凭证，官方做法就是填在 SDK 配置里；平台 2026-12-02 起已取消 appSecret。
  appKey: 'app_kotc_613f11',
  reportUrl: 'https://mini-management-d0flwzdnf201202a-1463521202.ap-shanghai.app.tcloudbase.com/api/report',
  // 公告开放接口：平台 /api/announcements/public 实际要求管理员登录态（appKey 调用 401），
  // 改走我方按 appKey 反查租户、只读 published 公告的开放路由。
  announcementUrl: 'https://mini-management-d0flwzdnf201202a-1463521202.ap-shanghai.app.tcloudbase.com/api/announcements/open',
  // GM 开放接口端点仅用于文档/排障引用；客户端禁止直连，实际调用在 gmDispatcher 云函数。
  // v3.10 域名迁移：旧 .app.tcloudbase.com 仍兼容，统一使用 .service.tcloudbase.com。
  gmOpenUrl: 'https://mini-management-d0flwzdnf201202a.service.tcloudbase.com/api/gm/open',
  clientVersion: '1.0.0',
  platform: 'wechat', // v3.10.6 来源平台；接 QQ/抖音等环境时覆盖
  batchSize: 20,
  flushIntervalMs: 3000,
  heartbeatIntervalMs: 5 * 60 * 1000, // 心跳：驱动看板「实时在线/峰值/分服在线」
  debug: false,
};
