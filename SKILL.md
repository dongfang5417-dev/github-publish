---
name: github-publish
description: 把本地代码安全地发布到 GitHub——提交（Conventional Commits）、推送、创建仓库、开 PR、打 tag 发 Release。用户说“发到 GitHub / 推到 GitHub / 帮我提交 / 开 PR / 发 Release / publish to GitHub / push this repo”时使用。包含提交前密钥与大文件扫描，绝不提交敏感文件，不擅自 force push。
---

# GitHub 发布助手

把本地改动安全、规范地发布到 GitHub。所有对外可见的动作（commit、push、建仓库、开 PR、发 Release）都属于“难以撤回”的操作：**用户明确要求的部分可以直接做；用户没明确要求的部分，先执行只读检查并汇报，再征求确认。**

## 总原则

1. **先检查，后动手。** 任何发布动作前，先跑 `scripts/preflight.mjs`。
2. **发现密钥 = 停止。** 扫描命中任何密钥/凭据/`.env` 类文件时，不要提交，先告诉用户命中了哪个文件哪一行，并给出处理建议（移除、加 `.gitignore`、轮换密钥）。
3. **只提交用户要求的内容。** 用 `git add <具体路径>`，避免无脑 `git add -A`；绝不提交 `.env`、凭证、`node_modules`、构建产物。
4. **不重写历史。** 不 `amend` 已推送的提交，不 `push --force`（用户明确要求且说明了影响时除外）。
5. **如实汇报。** 每一步失败就停下来说明原因，不要假装成功；最后给出仓库/PR/Release 的 URL。

## 标准流程

### 第 1 步：预检（只读）

```bash
node <skill目录>/scripts/preflight.mjs
```

`<skill目录>` 是本 SKILL.md 所在目录。脚本会检查：

- git / node / gh 是否可用，gh 是否已登录
- 是否在 git 仓库内、当前分支、远端（origin）、与上游的领先/落后提交数
- 工作区改动（已暂存 / 未暂存 / 未跟踪）
- **密钥扫描**：对将要提交的文件按 `references/secret-patterns.md` 的规则扫描
- **大文件**：> 5MB 的待提交文件

按结果处理：

| 结果 | 处理 |
|---|---|
| 密钥命中（FAIL） | 停止。汇报文件+行号，建议移入 `.gitignore` / 改用环境变量，并提醒已泄露的密钥要轮换。用户坚持时二次确认并记录。 |
| 不在 git 仓库（FAIL） | 执行 `git init`，检查是否需要 `.gitignore`（Node/JS 项目至少忽略 `node_modules/`、`.env`）。 |
| 没配置 `user.name` / `user.email` | 询问用户后执行 `git config`（优先 `--local`）。 |
| gh 未安装或未登录 | 只读检查之外的动作降级：`preflight.mjs --json` 里的 `gh.available` 为 false 时，用 `git` 命令完成 commit/push；建仓库/Release 只能给网页操作指引，或提示安装 gh（`winget install GitHub.cli`）后 `gh auth login`。 |
| 只有 WARN | 向用户说明后继续。 |

### 第 2 步：提交（用户要求 commit 时）

1. 用 `git status --short` 和 `git diff`（未暂存）/ `git diff --cached`（已暂存）看清改动。
2. 拆分提交：一个提交只做一件事；不相关的改动拆成多个 commit。
3. 写提交信息，遵循 Conventional Commits：`<type>(<scope>): <summary>`，type 取 `feat|fix|docs|refactor|test|chore|build|ci|perf|style`。
   - 主题行 ≤ 72 字符，用祈使句，句末不加句号。
   - 正文说明“为什么改”，而不是重复“改了什么”。
   - 细节见 `references/commit-conventions.md`。
4. 暂存具体文件 → `git commit -m "<主题>" -m "<正文>"`。
5. 提交后跑一次 `git log -1 --stat` 确认提交内容。

> 提示：这个项目不是 git 仓库时，先 `git init`，再添加合适的 `.gitignore`，然后提交。

### 第 3 步：推送到 GitHub（用户要求 push / 发布时）

**情况 A：已有远端（`preflight` 显示 origin 存在）**

```bash
git push -u origin <当前分支>
```
- 当前是默认分支（main/master）时直接推。
- 当前是功能分支时推完后可继续第 4 步开 PR。

**情况 B：没有远端**

- `gh` 可用：先问用户仓库名、**公开还是私有**，然后
  ```bash
  gh repo create <name> --<public|private> --source=. --remote=origin --push
  ```
- `gh` 不可用：告诉用户到 https://github.com/new 新建空仓库（不要勾选 README/gitignore），拿到地址后执行
  ```bash
  git remote add origin <url>
  git push -u origin <分支>
  ```

### 第 4 步：开 Pull Request（用户要求开 PR 时）

- 需要 gh，且当前不在默认分支、且分支已推送。
- 先查是否已有 PR：`gh pr list --head <分支> --state open`；有就返回 URL，不重复创建。
- 创建：
  ```bash
  gh pr create --fill --base <默认分支> --title "<标题>" --body "<正文>"
  ```
  正文包含：改了什么、为什么、如何验证（命令或步骤）。
- 返回 PR URL 给用户。

### 第 5 步：打 tag 发 Release（用户要求发版时）

1. 确认工作区干净且已推送：`git status --short` 为空，`git log origin/<分支>..HEAD` 为空。
2. 决定版本号（语义化版本 `vMAJOR.MINOR.PATCH`），问用户确认。
3. 生成发布说明：
   ```bash
   node <skill目录>/scripts/changelog.mjs --version v1.2.0
   ```
4. `gh` 可用时（先把发布说明写到临时文件，跨 shell 更稳）：
   ```bash
   node <skill目录>/scripts/changelog.mjs --version v1.2.0 > .release-notes.tmp.md
   git tag -a v1.2.0 -m "v1.2.0"
   git push origin v1.2.0
   gh release create v1.2.0 --title "v1.2.0" --notes-file .release-notes.tmp.md
   rm .release-notes.tmp.md
   ```
   tag 已存在时不要重建，直接用 `gh release create` 关联已有 tag；先 `gh release view v1.2.0` 检查是否已发布。
5. `gh` 不可用时：只推 tag（`git tag -a` + `git push origin v1.2.0`），并指引用户到 GitHub 仓库的 Releases 页面手动创建，附上生成的发布说明。

## 输出格式

每次发布完成后，用简短的清单汇报：

```
✅ 提交  abc1234  feat(skill): add github-publish skill
✅ 推送  origin/main
🔗 仓库  https://github.com/<user>/<repo>
⚠️ 提醒  <未处理的问题，如未安装 gh>
```

## 参考资料

- 提交信息规范与示例：`references/commit-conventions.md`
- 密钥扫描规则与豁免写法：`references/secret-patterns.md`
- 常见错误与处理（认证失败、rejected、大文件、分支保护等）：`references/troubleshooting.md`
