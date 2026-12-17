# 常见问题与处理

## 1. 国内网络访问 GitHub 失败

症状：`fatal: unable to access ... Failed to connect` / `Could not resolve host`。

- 检查代理：如果本机有代理，设置 `git config --global http.proxy http://127.0.0.1:<端口>` 和 `https.proxy`；用完后 `--unset`。
- 或改用 SSH：`ssh-keygen -t ed25519 -C "邮箱"`，把 `~/.ssh/id_ed25519.pub` 加到 GitHub → Settings → SSH and GPG keys，然后 `git remote set-url origin git@github.com:<user>/<repo>.git`。
- 确认 SSH：`ssh -T git@github.com`。

## 2. 推送被拒绝（rejected / non-fast-forward）

原因：远端有你本地没有的提交（常见于在 GitHub 网页上建仓库时勾选了 README）。

处理：
```bash
git pull --rebase origin <分支>
# 解决冲突（如有）后再推送
git push -u origin <分支>
```
**不要**用 `git push --force` 覆盖远端；除非用户明确知道远端没有需要保留的内容。

## 3. 认证失败（Authentication failed / 403）

- HTTPS 推送需要 Personal Access Token 或 Git Credential Manager，不能再用账号密码。
- `gh auth login` 会自动配置凭据。没有 gh 时，在 GitHub → Settings → Developer settings → Personal access tokens 生成 token，推送时用户名填 GitHub 用户名，密码填 token。
- 检查凭据被缓存的旧账号：Windows 打开“凭据管理器”删除 `git:https://github.com`。

## 4. 分支保护 / 需要 PR

症状：推送默认分支被拒（`protected branch hook declined` / `GH006`）。

- 新建分支提交并推送：`git switch -c <type>/<简短描述>`，然后 `gh pr create`。
- 由仓库管理员在 Settings → Branches 调整规则。

## 5. 大文件（> 100MB 会被 GitHub 拒绝，> 50MB 警告）

- 不要把 `node_modules/`、构建产物、视频、数据集提交进去：加进 `.gitignore`。
- 确实需要版本管理的二进制大文件用 Git LFS：`git lfs install && git lfs track "*.psd"`，把 `.gitattributes` 一起提交。
- 已经提交过的大文件：`git rm --cached <file>` 后重新提交；若已在历史中，需要 `git filter-repo` 重写历史并 force push（用户确认后）。

## 6. 行尾换行符警告（LF will be replaced by CRLF）

Windows 上常见，不影响功能。可在仓库根目录加 `.gitattributes`：

```
* text=auto
*.sh text eol=lf
```

## 7. 推送时提示 `src refspec main does not match any`

本地还没有提交，或分支名是 `master` 而命令里写了 `main`。先 `git log --oneline -1` 确认有提交，再用 `git branch --show-current` 看当前分支名。

## 8. gh 未安装

- Windows：`winget install GitHub.cli`；macOS：`brew install gh`；Linux 见 https://github.com/cli/cli#installation
- 安装后 `gh auth login`（选 GitHub.com → HTTPS → 浏览器登录）。
- 暂时不装也能完成 commit 和 push（用 git 自带的 HTTPS/SSH）；建仓库、开 PR、发 Release 需在 github.com 网页手动操作。
