#!/usr/bin/env node
// changelog.mjs — 根据 Conventional Commits 生成 Release Notes
// 用法: node changelog.mjs [--version v1.2.0] [--from <ref>] [--to <ref>] [--json]
// 默认范围: 上一个 tag..HEAD；没有 tag 时取全部历史
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const jsonMode = args.includes("--json");
const version = arg("--version") ?? null;
const fromArg = arg("--from");
const toArg = arg("--to") ?? "HEAD";

function git(gitArgs) {
  try {
    return execFileSync("git", gitArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000 }).trim();
  } catch (err) {
    return null;
  }
}

let from = fromArg ?? null;
if (!from) {
  const lastTag = git(["describe", "--tags", "--abbrev=0", toArg]);
  if (lastTag) from = lastTag;
}
const range = from ? `${from}..${toArg}` : toArg;
const raw = git(["log", range, "--pretty=format:%h%x1f%s%x1fb%x1e"]);
if (raw === null) {
  console.error(`无法读取 git 历史（范围: ${range}）。请确认当前目录是 git 仓库。`);
  process.exit(1);
}
if (!raw.trim()) {
  console.error(`范围 ${range} 内没有提交。`);
  process.exit(1);
}

const TYPES = {
  feat: { order: 1, title: "✨ 新功能 Features" },
  fix: { order: 2, title: "🐛 修复 Bug Fixes" },
  perf: { order: 3, title: "⚡ 性能 Performance" },
  refactor: { order: 4, title: "♻️ 重构 Refactor" },
  docs: { order: 5, title: "📝 文档 Docs" },
  test: { order: 6, title: "✅ 测试 Tests" },
  build: { order: 7, title: "🔧 构建 Build" },
  ci: { order: 7, title: "🔧 构建 Build" },
  chore: { order: 8, title: "🧹 杂项 Chores" },
  style: { order: 9, title: "🎨 样式 Style" },
};
const OTHER = { order: 99, title: "📦 其他 Other" };

const groups = new Map();
const breaking = [];

for (const block of raw.split("\x1e").map((s) => s.trim()).filter(Boolean)) {
  const [hash, subject, body = ""] = block.split("\x1f");
  const m = subject.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);
  let type = "other";
  let scope = null;
  let desc = subject;
  let isBreaking = false;
  if (m) {
    type = m[1].toLowerCase();
    scope = m[2] ?? null;
    isBreaking = Boolean(m[3]) || /BREAKING[ -]CHANGE:/i.test(body);
    desc = m[4];
  }
  const group = TYPES[type] ?? OTHER;
  if (!groups.has(group.title)) groups.set(group.title, { ...group, items: [] });
  const item = { hash, type, scope, desc, subject };
  groups.get(group.title).items.push(item);
  if (isBreaking) breaking.push(item);
}

const lines = [];
const heading = version ? `## ${version}` : "## Release Notes";
lines.push(heading, "");
if (version) lines.push(`发布范围: \`${from ?? "初始提交"}\` → \`${toArg}\``, "");
if (breaking.length) {
  lines.push("### ⚠️ 破坏性变更 Breaking Changes", "");
  for (const b of breaking) lines.push(`- ${b.scope ? `**${b.scope}:** ` : ""}${b.desc} (${b.hash})`);
  lines.push("");
}
for (const g of [...groups.values()].sort((a, b) => a.order - b.order)) {
  lines.push(`### ${g.title}`, "");
  for (const it of g.items) lines.push(`- ${it.scope ? `**${it.scope}:** ` : ""}${it.desc} (${it.hash})`);
  lines.push("");
}
const total = [...groups.values()].reduce((n, g) => n + g.items.length, 0);
lines.push("---", `共 ${total} 次提交。`);

if (jsonMode) {
  console.log(JSON.stringify({ version, from: from ?? null, to: toArg, total, breaking, groups: [...groups.values()] }, null, 2));
} else {
  console.log(lines.join("\n"));
}
