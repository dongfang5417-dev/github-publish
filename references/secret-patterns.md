# 密钥扫描规则

`scripts/preflight.mjs` 会对“将要提交的文件”（已暂存 + 未暂存 + 未跟踪）逐行扫描，命中即在预检里报 FAIL。

## 规则列表

| 规则 id | 检测内容 | 例子 |
|---|---|---|
| sensitive-filename | 敏感文件名 | `.env`、`.env.local`、`*.pem`、`*.key`、`*.p12`、`*.pfx`、`id_rsa`、`id_ed25519`、`.npmrc`、`.pypirc`、`credentials.json`、`secret.*` |
| private-key | 私钥块 | `-----BEGIN RSA PRIVATE KEY-----` | <!-- secret-scan: ignore 文档示例 -->
| anthropic-key | Anthropic API Key | `sk-ant-...` |
| openai-key | OpenAI API Key | `sk-...`、`sk-proj-...` |
| github-token | GitHub 经典 token | `ghp_...`、`gho_...`、`ghs_...`、`ghu_...`、`ghr_...` |
| github-pat | GitHub 细粒度 token | `github_pat_...` |
| aws-access-key | AWS Access Key ID | `AKIA...`、`ASIA...` |
| google-api-key | Google API Key | `AIza...` |
| slack-token | Slack token | `xoxb-...`、`xoxp-...` |
| generic-assignment | 通用密钥赋值 | `api_key = "..."`、`password: "..."`、`secret = "..."` 等 8 位以上字面量 |

## 哪些不会被报

- 文件名以 `.example` / `.sample` / `.template` 结尾（例如 `.env.example`）——只允许放占位符，**不要放真实值**。
- 通用赋值规则中，值看起来是占位符的：包含 `example`、`placeholder`、`your_`、`changeme`、`dummy`、`xxxx`、`{{...}}`、`${...}`、`<...>` 等。
- 行内写了豁免注释的行：`pragma: allowlist secret`、`gitleaks:allow` 或 `secret-scan: ignore`。**只在确认是测试用假数据时使用**，并在同一行简要说明原因。

具体前缀的密钥（`sk-ant-`、`ghp_` 等）与私钥块**不豁免占位符**。测试代码请用明显假的写法，例如 `"test-key-not-real"`。

## 命中后怎么处理

1. 如果还没提交：把该文件加入 `.gitignore`（`git rm --cached <file>` 如果已暂存），或把密钥改为从环境变量读取（`process.env.XXX`），再补一个 `.env.example` 占位模板。
2. **如果密钥曾经被推送过**：它已经泄露了。立刻到对应平台吊销/轮换该密钥，再清理历史（`git filter-repo` 或 BFG）——清理历史不能代替轮换。
3. 如果是误报：向用户说明原因，不要默默忽略。
