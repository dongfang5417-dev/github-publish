# github-publish — Claude Code Skill

一个帮助 Claude Code 把本地代码**安全、规范地发布到 GitHub** 的 skill：提交前自动扫描密钥和大文件，按 Conventional Commits 写提交信息，支持推送、建仓库、开 PR、打 tag 发 Release。

## 它能做什么

- 🔍 **发布前预检**：检查 git / gh 环境、当前分支、远端、改动列表
- 🔐 **密钥扫描**：发现 API Key、私钥、`.env` 等敏感内容时阻断提交
- 📦 **大文件提醒**：> 5MB 的待提交文件给出警告
- ✍️ **规范提交**：按 Conventional Commits 写提交信息
- 🚀 **推送 / 建仓库 / 开 PR / 发 Release**：有 `gh` CLI 时自动完成，没有时给出降级指引
- 📝 **自动生成 Release Notes**：按提交类型分组

## 目录结构

```
github-publish/
├── SKILL.md                          # 技能主说明（Claude 读取）
├── README.md                         # 本文件
├── LICENSE                           # MIT
├── scripts/
│   ├── preflight.mjs                 # 只读预检：环境 + 改动 + 密钥/大文件扫描
│   └── changelog.mjs                 # 从 git 历史生成 Release Notes
└── references/
    ├── commit-conventions.md         # 提交信息规范
    ├── secret-patterns.md            # 密钥扫描规则与豁免写法
    └── troubleshooting.md            # 常见错误处理
```

## 安装

### 方式一：作为项目级 skill（推荐）

把整个 `github-publish/` 文件夹放到项目的 `.claude/skills/` 下：

```
你的项目/
└── .claude/
    └── skills/
        └── github-publish/
            ├── SKILL.md
            ├── scripts/
            └── references/
```

重新打开 Claude Code 后即可在 `/` 菜单或对话中自动触发。

### 方式二：作为个人全局 skill

复制到用户目录，所有项目都能用：

- Windows：`C:\Users\<你>\.claude\skills\github-publish\`
- macOS / Linux：`~/.claude/skills/github-publish/`

### 方式三：从 GitHub 克隆

```bash
git clone https://github.com/<你的用户名>/github-publish.git ~/.claude/skills/github-publish
```

## 使用

在 Claude Code 中直接说：

- “把这个项目发到 GitHub 上”
- “帮我提交并推送”
- “给这个分支开个 PR”
- “发一个 v1.2.0 的 Release”

也可以手动运行脚本：

```bash
# 预检（退出码 0 = 可以发布，1 = 有阻断项）
node scripts/preflight.mjs

# 输出 JSON（方便其他工具解析）
node scripts/preflight.mjs --json

# 生成 Release Notes
node scripts/changelog.mjs --version v1.2.0
```

## 依赖

- **必需**：Git、Node.js 18+
- **可选**：GitHub CLI（`gh`）—— 用于建仓库、开 PR、发 Release；没有也能用 git 完成 commit 和 push

## 安全说明

- `preflight.mjs` 是**只读**脚本，只执行 git 查询并读取本地文件，不会修改仓库或联网。
- 扫描规则是启发式的，不能保证发现所有泄露；提交前请自己再看一眼 `git diff --cached`。
- 如果密钥曾经被推送过，请立即到对应平台吊销/轮换——它已经泄露了。

## 许可证

[MIT](./LICENSE)
