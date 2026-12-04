# 新项目启动流程 · AI 执行手册

> 版本：**V1.0**　｜　更新：2026-12-04　｜　配套：《新项目启动流程-总览》《新项目启动流程-人工操作手册》
> 本册面向研发 / AI：Stage A 项目初始化的命令、脚本、git 操作与排障。需人手点的动作见人工操作手册。
> 微信接入的程序侧链路见《微信小程序接入-AI执行手册》。

---

## 0. AI 执行总览

| # | 动作 | 工具 | 详见 |
|---|---|---|---|
| 1 | 前置检查（Token/身份/仓库占用） | Bash + GitHub 连接器 | §1 |
| 2 | 一键变量准备 | Bash | §2 |
| 3 | 创建 GitHub 同名仓库 | GitHub 连接器 `create_repository` | §3 |
| 4 | 写 README.md + .gitignore | Write | §4 |
| 5 | 本地 git 初始化与提交 | Bash | §5 |
| 6 | 用 Token 推送（脱敏） | Bash | §6 |
| 7 | 处理历史分叉（可选） | Bash | §7 |
| 8 | 验证远程结果 | GitHub 连接器 + Bash | §8 |

> 前提：人已建好目录并新建任务、工作空间指向该目录（人工手册 §3~§4）。

---

## 1. 前置检查

### 1.1 Token（占位符，执行时填入）

PAT **不写入本文**（避免明文凭证进入 git 历史）。执行时把下方 `<GitHub_PAT>` 替换为实际 Token：

```
<GitHub_PAT>
```

> 🔴 **安全红线**：Token 一律以占位符形式留在文档中，**禁止把真实 PAT 写进任何会被 `git add/commit` 或上传共享盘的文件**；命令回显仍做 `sed` 脱敏。Token 只临时拼进命令，不落盘。一旦泄露，立即到 GitHub → Settings → Developer settings → Personal access tokens 撤销并换发。

### 1.2 GitHub 身份与仓库占用

- `get_me` → 记录返回的账号名，作为 `<GitHub账号>`（须与仓库 owner 一致）。
- `get_file_contents(owner=<GitHub账号>, repo=<项目名>, path=/)` → 不存在或仅空壳。
  - 已存在且有内容：先与用户确认是否继续用该仓库，不要覆盖。

### 1.3 目录状态

```bash
cd "/e/GitRep/<项目名>" && pwd && ls -la
```

---

## 2. 一键变量准备（每条命令前先执行）

```bash
PROJ="<项目名>"
TOKEN="<GitHub_PAT>"   # 替换为实际 PAT，勿把真实值写回本文件
echo "项目: $PROJ | Token前缀: ${TOKEN:0:4}***  长度: ${#TOKEN}"
```

> 每次 Bash 调用是独立 shell，变量不跨调用保留；需要时在同一条命令里重新准备。

---

## 3. 创建 GitHub 仓库

用 GitHub 连接器 `create_repository`：

```json
{
  "name": "<项目名>",
  "description": "<项目一句话简介>",
  "autoInit": false,
  "private": false
}
```

> **关键**：`autoInit: false` —— 不自动生成 README，从源头避免远程初始提交导致的历史分叉。
> `private` 按项目保密需求显式指定（不传默认为 private）。
> 若仓库已存在（空壳），跳过创建，直接走 §6 推送。

---

## 4. 准备基础文件

### 4.1 README.md（建议骨架）

```markdown
# <游戏中文名>（<项目名>）

> 一句话简介。微信小游戏 / 主体：见项目资产《申报主体信息》。

## 技术栈
- 渲染：Canvas 2D（或实际栈）
- 后端：微信云开发 + 运营平台

## 目录结构
- `src/` 业务真相源，`config/` 配置，`assets/` 素材，`docs/` 文档

## 开发阶段
| 阶段 | 状态 |
|---|---|
| Demo 流程 | 待开始 |
| 完整流程 | 待开始 |
| 微信对接 | 待开始 |
| 运营统计 | 待开始 |
```

### 4.2 .gitignore（最低要求）

```gitignore
node_modules/
.playwright-cli/
*.log
.env*
*.png.bak
tmp/
```

> ⚠️ **不要**写 `.workbuddy/`，否则项目 memory 无法随 git 同步。

---

## 5. 本地 git 初始化

```bash
cd "/e/GitRep/<项目名>"
git init -b main
git remote add origin "https://github.com/<GitHub账号>/<项目名>.git"
git add -A
git commit -m "chore: 初始化项目 - 添加 README 与 gitignore"
```

> remote 用 **HTTPS** 地址，**不要 SSH**——本机无私钥，SSH 认证必然 `Permission denied (publickey)`。

---

## 6. 用 Token 推送（安全红线）

```bash
TOKEN="<GitHub_PAT>"   # 替换为实际 PAT
GIT_TERMINAL_PROMPT=0 git push "https://<GitHub账号>:${TOKEN}@github.com/<GitHub账号>/<项目名>.git" main:main 2>&1 \
  | sed -E "s/${TOKEN}/***REDACTED***/g"
```

> 🔴 **安全红线**：Token 只临时拼进命令，**不写入任何仓库文件、不落盘、不在回显中暴露**（`sed` 做脱敏）。

---

## 7. 处理历史分叉（仅当 push 被拒）

若返回 `non-fast-forward` / `rejected`（远程仓库已有自动生成的初始提交）：

```bash
TOKEN="<GitHub_PAT>"   # 替换为实际 PAT
GIT_TERMINAL_PROMPT=0 git fetch "https://<GitHub账号>:${TOKEN}@github.com/<GitHub账号>/<项目名>.git" main
git merge FETCH_HEAD --allow-unrelated-histories -X ours -m "merge: 合并远程仓库初始提交"
# -X ours 保留本地更完整的 README / .gitignore
# 然后重新执行 §6 推送
```

---

## 8. 验证远程结果

用 GitHub 连接器 `get_file_contents` 读取 `path=/` 及 `README.md`，确认文件已上线：

```bash
git status -sb
git log --oneline -3
```

期望：`git status` 显示 `## main...origin/main` 且工作区干净。

---

## 9. 程序侧 FAQ

| 现象 | 根因 | 解决 |
|---|---|---|
| `Permission denied (publickey)` | 本机无 SSH 私钥 | 全程走 HTTPS + PAT，不要尝试 SSH |
| GitHub 连接器写入返回 403 | 连接器只读权限 | 用本地 git + Token 推送，不要指望连接器写入 |
| `rejected / non-fast-forward` | 远程有自动生成的初始提交 | 走 §7 先 fetch 再 merge |
| Token 读取报索引错误 | 旧版按行号读 Token.txt | 用 §1.1 的 `<GitHub_PAT>` 占位符替换为实际 PAT，不再读本地文件 |
| 推送后远程看不到文件 | 推到了错误分支或仓库 | 核对 `main:main` 与仓库名，重推 |
| 控制台中文乱码 | Windows 编码问题 | 脚本写 `.json` / `.csv` 再读，或 Python 显式 `utf-8` |
| Token 泄露到日志 | 命令回显未脱敏 | 推送命令末尾务必接 `sed -E "s/${TOKEN}/***REDACTED***/g"` |
