# 云结算 ResourceExist 复发修复（2026-12-04）

## 1. 现象

真机结算出现：

```
[Cloud] 权威结算失败，降级本地结算: wx.cloud.callFunction settle failed:
cloud.callFunction:fail Error: errCode: -504002 functions execute fail |
errMsg: Error: createCollection:fail -501001 resource system error.
[ResourceUnavailable.ResourceExist] Table exist. Please check your request,
but if the problem cannot be solved, contact us.
更多错误信息请访问：https://docs.cloudbase.net/error-code/basic/DATABASE_COLLECTION_ALREADY_EXIST
  ...
at async ensureCollection (/var/user/shared/db.js:77:5)
at async Object.insertMatch (/var/user/shared/db.js:203:3)
```

2026-12-03 已修过同类问题（`云结算集合已存在报错修复-2026-12-03.md`），本次为**同一症状的新根因**。

## 2. 根因：不是「已存在」正则没匹配，而是被「不存在」正则先抢走

`shared/db.js` 的容错顺序是：

```js
function isCollectionExists(err) {
  const text = errText(err);
  if (isCollectionMissing(err)) return false;   // ← 短路点
  return /resource[\w.]*exist|table[\s_]*exist|.../i.test(text);
}
```

旧 `isCollectionMissing()` 含宽松分支 `collection.*not.*exist`。用本次完整 errMsg 验证：

```
isCollectionMissing = true
isCollectionExists(raw) = true
```

跨句命中片段：

```
Collection:fail -501001 resource system error. [ResourceUnavailable.ResourceExist] Table exist.
Please check your request, but if the problem cannot be solved, ...
DATABASE_COLLECTION_ALREADY_EXIST
```

- `collection` 来自 `createCollection`
- `not` 来自 `cannot be solved`
- `exist` 来自文档 URL 里的 `DATABASE_COLLECTION_ALREADY_EXIST`

于是「集合已存在」先被判成「集合不存在」，`isCollectionExists()` 被短路返回 false，`ensureCollection()` 重新抛错 → `settle` 失败 → 客户端降级本地结算。

## 3. 修复

`isCollectionMissing()` 收紧为「错误码 -502005 直接认；文字必须用 `\bnot\b` 且紧邻 collection，禁止跨长句」：

```js
function isCollectionMissing(err) {
  const text = errText(err);
  return /502005|集合不存在|collection[\s\S]{0,40}?\bnot\s+exist|\bnot\s+exist[\s\S]{0,40}?\bcollection\b/i.test(text);
}
```

`isCollectionExists()` 不变：仍要求明确的「已存在」语义（裸 `-501001` 不吞，避免掩盖配额/权限错误）。

**六份副本同步**：`cloudfunctions/shared/db.js` 为唯一真相源，`login` / `getProfile` / `putProfile` / `settle` / `syncPlatformProfile` 各自的 `shared/db.js` 同步更新（此前 `syncPlatformProfile` 不在回归测试覆盖内，本次补入）。

## 4. 验证

- `tests/test-cloud-ensure-collection.mjs` 新增真实完整报错串用例（含 `cannot be solved` 与文档 URL），覆盖六份副本；反例仍验证「集合不存在」与裸 `-501001` 不被误吞。
- 全量 `node --test "tests/test-*.mjs"`：**252/252 通过**。
- 通过微信开发者工具 CLI 重新部署 6 个云函数（login / getProfile / putProfile / settle / initCollections / syncPlatformProfile），全部 `success=true`。
- `cloud functions download` 回读线上 `settle`，`shared/db.js:59` 确认新正则已生效。

## 5. 待真机确认

在 IDE 重新打一局完成结算：日志不应再出现「权威结算失败，降级本地结算」。若仍失败，请提供新的完整 errMsg——本次修复只针对「不存在/已存在」判定顺序，不覆盖其他云函数错误。
