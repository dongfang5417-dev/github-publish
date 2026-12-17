#!/usr/bin/env node
// preflight.mjs — 发布到 GitHub 前的只读预检
// 用法: node preflight.mjs [目录] [--json]
// 退出码: 0 = 可以继续(可能带 WARN), 1 = 有阻断项(FAIL)
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const targetDir = path.resolve(args.find((a) => !a.startsWith("--")) ?? process.cwd());

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_SCAN_BYTES = 1024 * 1024; // 单文件扫描上限 1MB

// ---------- 工具函数 ----------
function run(cmd, cmdArgs, opts = {}) {
  const { raw = false, ...spawnOpts } = opts;
  try {
    const out = execFileSync(cmd, cmdArgs, {
      cwd: targetDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
      ...spawnOpts,
    });
    return { ok: true, out: raw ? out : out.trim() };
  } catch (err) {
    return {
      ok: false,
      out: raw ? String(err.stdout ?? "") : String(err.stdout ?? "").trim(),
      err: String(err.stderr ?? err.message ?? "").trim(),
      code: err.code,
    };
  }
}

function commandExists(cmd, versionArg = "--version") {
  const r = run(cmd, [versionArg]);
  if (r.ok) return { available: true, version: (r.out || "").split(/\r?\n/)[0] || null };
  if (r.code === "ENOENT") return { available: false, version: null };
  return { available: true, version: (r.out || r.err || "").split(/\r?\n/)[0] || null };
}

// ---------- 1. 环境 ----------
const gitInfo = commandExists("git");
const nodeInfo = { available: true, version: process.version };
const ghInfo = commandExists("gh");
let ghAuth = { installed: ghInfo.available, authenticated: false, user: null };
if (ghInfo.available) {
  const auth = run("gh", ["auth", "status"]);
  ghAuth.authenticated = auth.ok;
  const m = (auth.out + "\n" + auth.err).match(/account\s+(\S+)/i) || (auth.out + "\n" + auth.err).match(/Logged in to \S+ as (\S+)/i);
  ghAuth.user = m ? m[1] : null;
}

const report = {
  dir: targetDir,
  tools: { git: gitInfo, node: nodeInfo, gh: ghAuth },
  repo: { isRepo: false },
  changes: { staged: [], unstaged: [], untracked: [], deleted: [] },
  secrets: [],
  largeFiles: [],
  issues: [], // { level: "FAIL"|"WARN"|"INFO", message }
};

const fail = (msg) => report.issues.push({ level: "FAIL", message: msg });
const warn = (msg) => report.issues.push({ level: "WARN", message: msg });
const info = (msg) => report.issues.push({ level: "INFO", message: msg });

if (!existsSync(targetDir)) {
  fail(`目录不存在: ${targetDir}`);
  finish();
}
if (!gitInfo.available) fail("未找到 git，请先安装 Git: https://git-scm.com/downloads");

// ---------- 2. 仓库状态 ----------
if (gitInfo.available) {
  const inside = run("git", ["rev-parse", "--is-inside-work-tree"]);
  report.repo.isRepo = inside.ok && inside.out === "true";

  if (report.repo.isRepo) {
    report.repo.branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).out || null;
    const remotes = run("git", ["remote", "-v"]);
    report.repo.remotes = {};
    for (const line of remotes.out.split(/\r?\n/).filter(Boolean)) {
      const [name, url, kind] = line.split(/\s+/);
      if (kind === "(fetch)") report.repo.remotes[name] = url;
    }
    report.repo.hasOrigin = Boolean(report.repo.remotes.origin);
    report.repo.defaultBranch = run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).ok
      ? run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).out.replace(/^origin\//, "")
      : null;

    const upstream = run("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    report.repo.upstream = upstream.ok ? upstream.out : null;
    if (report.repo.upstream) {
      const ahead = run("git", ["rev-list", "--count", "@{u}..HEAD"]);
      const behind = run("git", ["rev-list", "--count", "HEAD..@{u}"]);
      report.repo.ahead = ahead.ok ? Number(ahead.out) : null;
      report.repo.behind = behind.ok ? Number(behind.out) : null;
    }

    const userName = run("git", ["config", "user.name"]);
    const userEmail = run("git", ["config", "user.email"]);
    report.repo.user = { name: userName.ok ? userName.out : null, email: userEmail.ok ? userEmail.out : null };
    if (!report.repo.user.name || !report.repo.user.email) {
      fail("未配置 git user.name / user.email，请先执行: git config --local user.name \"你的名字\" && git config --local user.email \"你的邮箱\"");
    }
    if (!report.repo.hasOrigin) warn("未配置 origin 远端，推送时需要先创建 GitHub 仓库并 git remote add origin <url>");

    // ---------- 3. 工作区改动 ----------
    const status = run("git", ["status", "--porcelain=v1", "-z"], { raw: true });
    if (status.ok && status.out) {
      // -z 用 NUL 分隔；重命名条目格式特殊，做简化解析
      const entries = status.out.split("\0").filter(Boolean);
      for (let i = 0; i < entries.length; i++) {
        const code = entries[i].slice(0, 2);
        let file = entries[i].slice(3);
        if (code[0] === "R" || code[0] === "C") { i++; file = entries[i] ?? file; } // 跳过旧路径
        if (code.includes("D")) { report.changes.deleted.push(file); continue; }
        if (code === "??") report.changes.untracked.push(file);
        else {
          if (code[0] !== " ") report.changes.staged.push(file);
          if (code[1] !== " ") report.changes.unstaged.push(file);
        }
      }
    }
  }
}

// ---------- 4. 密钥 + 大文件扫描 ----------
const candidates = new Set();
if (report.repo.isRepo) {
  for (const f of [...report.changes.staged, ...report.changes.unstaged, ...report.changes.untracked]) candidates.add(f);
} else {
  // 非 git 仓库时，扫描目录下常见文本文件（跳过 node_modules/.git）
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let items = [];
    try { items = readdirSync(dir); } catch { return; }
    for (const name of items) {
      if (name === "node_modules" || name === ".git" || name === "dist" || name === "build") continue;
      const full = path.join(dir, name);
      let st; try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full, depth + 1);
      else candidates.add(path.relative(targetDir, full).split(path.sep).join("/"));
    }
  };
  walk(targetDir);
}

// 敏感文件名
const sensitiveName = /(^|\/)(\.env($|\.)|.*\.(pem|p12|pfx|key|keystore|jks)$|id_rsa|id_ed25519|id_dsa|.*\.(npmrc|pypirc)|credentials(\.json)?|secrets?(\.[a-z0-9]+)?)$/i;
const envExampleOk = /\.(example|sample|template)$/i;

// 规则见 references/secret-patterns.md
const SECRET_RULES = [
  { id: "private-key", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/ },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { id: "openai-key", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/ },
  { id: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/ },
  { id: "github-pat", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { id: "generic-assignment", re: /\b(?:api[_-]?key|apikey|secret|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd|pwd)\s*[:=]\s*["'`]([^"'`\s]{8,})["'`]/i },
];
const PLACEHOLDER = /example|placeholder|your[-_]?|changeme|change[-_]?me|dummy|xxxx|\{\{|\$\{|%s|<[^>]{1,40}>|\.\.\.|replace[-_]?me/i;
const LINE_ALLOW = /pragma:\s*allowlist secret|gitleaks:allow|secret-scan:\s*ignore/i;

for (const rel of [...candidates].sort()) {
  const full = path.join(targetDir, rel);
  let st;
  try { st = statSync(full); } catch { continue; }
  if (!st.isFile()) continue;

  if (sensitiveName.test(rel) && !envExampleOk.test(rel)) {
    report.secrets.push({ file: rel, line: 0, rule: "sensitive-filename", length: 0 });
  }
  if (st.size > MAX_FILE_BYTES) {
    report.largeFiles.push({ file: rel, bytes: st.size });
  }
  if (st.size > MAX_SCAN_BYTES) continue;

  let buf;
  try { buf = readFileSync(full); } catch { continue; }
  if (buf.includes(0)) continue; // 二进制
  const lines = buf.toString("utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (LINE_ALLOW.test(line)) return;
    for (const rule of SECRET_RULES) {
      const m = line.match(rule.re);
      if (!m) continue;
      const value = m[1] ?? m[0];
      // 通用赋值规则对明显占位符放行；具体前缀的密钥不豁免
      if (rule.id === "generic-assignment" && PLACEHOLDER.test(value)) continue;
      // 只记录位置与规则，不回显密钥内容
      report.secrets.push({ file: rel, line: idx + 1, rule: rule.id, length: value.length });
      break; // 每行只报一次
    }
  });
}

for (const s of report.secrets) {
  fail(`疑似密钥 [${s.rule}] ${s.file}${s.line ? ":" + s.line : ""}`);
}
for (const f of report.largeFiles) {
  warn(`大文件 ${f.file} (${(f.bytes / 1024 / 1024).toFixed(1)}MB) 超过 5MB，考虑 Git LFS 或加入 .gitignore`);
}
if (report.repo.isRepo && candidates.size === 0) info("工作区干净，没有待提交的改动");
if (gitInfo.available && !report.repo.isRepo) warn("当前目录不是 git 仓库，发布前需要 git init");
if (!ghInfo.available) info("未安装 gh CLI：commit/push 仍可用 git 完成；建仓库/PR/Release 需手动在 github.com 操作，或安装 gh 后 gh auth login");
else if (!ghAuth.authenticated) warn("gh 已安装但未登录：执行 gh auth login 后才能建仓库/PR/Release");

finish();

function finish() {
  const blockers = report.issues.filter((i) => i.level === "FAIL");
  if (jsonMode) {
    console.log(JSON.stringify({ ok: blockers.length === 0, ...report }, null, 2));
    process.exit(blockers.length ? 1 : 0);
  }
  const icon = { FAIL: "❌", WARN: "⚠️ ", INFO: "ℹ️ " };
  console.log(`\nGitHub 发布预检 — ${report.dir}\n`);
  console.log("环境:");
  console.log(`  git  ${report.tools.git.available ? report.tools.git.version : "未安装"}`);
  console.log(`  node ${report.tools.node.version}`);
  console.log(`  gh   ${report.tools.gh.installed ? (report.tools.gh.authenticated ? `已登录${report.tools.gh.user ? " (" + report.tools.gh.user + ")" : ""}` : "已安装，未登录") : "未安装"}`);
  if (report.repo.isRepo) {
    console.log("\n仓库:");
    console.log(`  分支   ${report.repo.branch}`);
    console.log(`  远端   ${report.repo.hasOrigin ? report.repo.remotes.origin : "无 origin"}`);
    if (report.repo.upstream) console.log(`  上游   ${report.repo.upstream} (领先 ${report.repo.ahead}, 落后 ${report.repo.behind})`);
    console.log(`  改动   已暂存 ${report.changes.staged.length} / 未暂存 ${report.changes.unstaged.length} / 未跟踪 ${report.changes.untracked.length}`);
    if (report.changes.staged.length) console.log(`         已暂存: ${report.changes.staged.join(", ")}`);
    if (report.changes.unstaged.length) console.log(`         未暂存: ${report.changes.unstaged.join(", ")}`);
    if (report.changes.untracked.length) console.log(`         未跟踪: ${report.changes.untracked.slice(0, 15).join(", ")}${report.changes.untracked.length > 15 ? " …" : ""}`);
  }
  console.log("\n检查结果:");
  if (report.secrets.length) {
    console.log(`  密钥扫描: 命中 ${report.secrets.length} 处`);
    for (const s of report.secrets) console.log(`    - [${s.rule}] ${s.file}${s.line ? ":" + s.line : ""}${s.line ? `  (命中 ${s.length} 字符)` : ""}`);
  } else {
    console.log("  密钥扫描: 通过（未发现疑似密钥）");
  }
  for (const i of report.issues) console.log(`  ${icon[i.level]} ${i.message}`);
  console.log(blockers.length ? `\n结论: 有 ${blockers.length} 个阻断项，处理后再发布。\n` : "\n结论: 可以继续发布。\n");
  process.exit(blockers.length ? 1 : 0);
}
