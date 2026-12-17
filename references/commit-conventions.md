# 提交信息规范（Conventional Commits）

格式：

```
<type>(<scope>): <summary>

<body>

<footer>
```

- `type` 必填，见下表；`scope` 可选，表示影响范围（如 `auth`、`retrieval`、`skill`）。
- `summary`：祈使句、说清“做了什么”，≤ 72 字符，句末不加句号。
- `body`：可选，说“为什么改 / 改前改后差异”，每行 ≤ 100 字符。
- `footer`：可选，如 `BREAKING CHANGE: ...`、`Closes #12`。

## type 对照表

| type | 含义 | 场景举例 |
|---|---|---|
| feat | 新功能 | 新增一个 skill、新增一个工具函数 |
| fix | 修 bug | 修复检索阈值错误导致误答 |
| docs | 只改文档 | README、注释 |
| refactor | 重构（不改行为） | 拆分函数、改名 |
| test | 只改测试 | 补测试用例 |
| perf | 性能优化 | 减少重复计算 |
| chore | 杂项 | 改 `.gitignore`、升级依赖 |
| build | 构建/依赖 | 改 `package.json` scripts |
| ci | CI 配置 | GitHub Actions |
| style | 格式（不改逻辑） | 格式化、空格 |

## 好的例子

```
feat(skill): add github-publish skill

Checks git/gh availability and scans staged files for secrets
before any commit or push.
```

```
fix(day3-retrieval): stop guessing when top score is below threshold

Previously an out-of-scope question still returned the closest
document. Return insufficient-evidence instead.
```

## 反例

```
update            ← 没有 type，也不知道改了什么
fix: fixed bug    ← 描述含糊
Feat: Add stuff.  ← type 大写、句末句号
```

## 拆分提交

- 一个提交只做一件事：功能、格式化、依赖升级不要混在一起。
- 如果改动涉及多个不相关文件，按路径分多次 `git add <path>` + `git commit`。
