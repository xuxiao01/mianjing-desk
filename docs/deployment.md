# 前端部署与回滚

正式地址：<https://xuxiaoapi.online/mianjing/>。使用现有服务器、Nginx 和证书，前端为静态部署，后端独立运行。

涉及接口变更时，先发布并验收独立后端，再通过前端 `main` 发布静态资源。前端上传前会检查后端就绪状态、接口版本、所需能力及游客读取权限。

## 本地与生产路径

- `pnpm dev` 默认使用 `/`，保持本地 5173 / 5174 的地址。
- `.env.production` 设置 `VITE_APP_BASE=/mianjing/` 和 `VITE_DATA_SOURCE=api`。`pnpm build` 的产物只适用于该子路径；其他部署前缀需同时调整该变量与 Nginx。
- Router、图标和沉浸链接使用同一基础路径。线上刷新题库、沉浸页、详情和数据管理均由 Nginx 回退至应用入口。
- `VITE_API_BASE_URL` 为同源 `/api`；发布前确认 `/api/mianjing` 路由及管理员／游客认证已可用。
- 管理员的做题本、任务和已结束的专注记录保存在服务器。游客继续使用当前浏览器的旧数据。进行中计时和待保存记录留在当前标签页。

## GitHub Actions

工作流：`.github/workflows/deploy.yml`，运行记录见 <https://github.com/xuxiao01/mianjing-desk/actions>。

- PR 到 main：安装锁定依赖、格式检查、ESLint、Vitest、发布脚本测试和生产构建，不访问部署 Secrets。
- main 推送或在 main 手动运行：同样检查，通过后上传本次构建并部署。
- 使用 Node.js 22、pnpm 10.13.1，官方 Actions 固定提交 SHA，Token 仅有 `contents: read`。
- 发布串行，上传前和激活前检查远程 main，落后提交拒绝发布。其他分支手动运行只检查，不发布。
- 构建产物保留 7 天，并包含 `version.json` 及 SHA-256 文件清单；线上 `/mianjing/version.json` 显示当前提交。

仓库 Settings → Secrets and variables → Actions 配置以下 Repository Secrets：

| 名称               | 用途                                                 |
| ------------------ | ---------------------------------------------------- |
| DEPLOY_HOST        | 服务器地址 `101.42.137.241`                          |
| DEPLOY_PORT        | SSH 端口 `22`                                        |
| DEPLOY_USER        | 专用账号 `mianjing-deploy`                           |
| DEPLOY_SSH_KEY     | 此账号的独立 SSH 私钥，不使用 root 密钥              |
| DEPLOY_KNOWN_HOSTS | 从现有可信 SSH 连接取得并核验的服务器 Ed25519 主机键 |

私钥不进入仓库、构建产物或日志。轮换时先在服务器安装新公钥、更新 Secret，验证成功后再移除旧公钥。

## 服务器布局

```text
/www/wwwroot/mianjing-desk/
  incoming/<SHA>-<RUN_ID>-<ATTEMPT>/   # 每次上传独立目录，成功后清理
  releases/<SHA>/
    manifest.json
    mianjing/                        # index.html、version.json、图标和构建产物
  shared/mianjing/assets/             # 只追加哈希资源，不删除旧页面所需文件
  current -> releases/<SHA>
  .deploy.lock
```

`mianjing-deploy` 无 sudo，只有此项目目录和自身 home 的写权限。静态目录和文件分别可供 Nginx 读取，SSH 禁止端口转发、agent 转发及 PTY。不在服务器拉源码、安装依赖或执行 npm 脚本。

Nginx 片段来自 `deploy/nginx-mianjing.conf`，安装到 `/www/server/panel/vhost/nginx/includes/mianjing-desk.conf`，仅在 `xuxiaoapi.online.conf` 的 server 内 include。修改前保留时间戳备份；`nginx -t` 成功后平滑 reload，失败先恢复备份。其他站点、现有根路径代理、`/scripts/`、API 和证书保持原样。

HTML 和版本信息使用 no-cache；共享哈希资源长期缓存。缺少的 `/mianjing/assets/*` 返回 404，不返回 HTML。

## 发布与失败处理

1. 检查 main 提交及 CI，下载同一次构建的 Artifact。
2. 使用严格主机键校验，通过 SSH / rsync 上传到独立 incoming 目录。
3. 服务器验证版本、完整文件清单、校验和及路径，拒绝符号链接和同名不同内容的共享资源。
4. 准备完整 release 后原子切换 current；服务器检查 HTTPS 版本、六个 SPA 路由、图标及所有 JS / CSS 的内容和类型。
5. 检查失败恢复先前链接，并令工作流失败；第一次发布失败则不留下激活链接。成功保留最近五个版本，始终保留当前和上一版。共享哈希资源本次不自动清理。

上传失败或旧提交被拒绝不会切换站点。可在 Actions 失败运行中 Re-run failed jobs；若 main 已前进，应运行最新提交。

## 手动回滚

在现有管理员 SSH 连接中列出版本，选择完整的 40 位 SHA；不要改业务数据或删除共享资产：

```sh
ssh tencent-baota 'ls -lt /www/wwwroot/mianjing-desk/releases; readlink /www/wwwroot/mianjing-desk/current'
```

仓库中的 `scripts/deploy_release.py` 首次配置时安装为 root 只读的 `/usr/local/libexec/mianjing-deploy-release.py`。管理员在服务器以部署账号执行：

```sh
runuser -u mianjing-deploy -- python3 /usr/local/libexec/mianjing-deploy-release.py rollback 完整40位SHA
```

回滚同样校验产物、加锁、切换并执行 HTTPS 检查；失败恢复回滚前版本。之后新的 main 推送会再次自动发布，若需长期停留旧版，应在 Git 中创建正常的恢复提交。发布脚本升级后，管理员应同步更新只读回滚工具。

## 验收与排查

### 发布检查

1. 记录发布前的线上前端 SHA 和关联服务响应。候选版本基于最新 `main`，通过格式、ESLint、完整测试、发布脚本测试及 `/mianjing/` 生产构建。
2. Actions 成功后，对照运行记录、远程 `main` 和线上 `/mianjing/version.json`。打开并刷新时间记录、任务清单、数据统计、题库、沉浸页和做题本，核对页面及静态资源。检查搜索与沉浸跳转保留查询参数。
3. 在桌面和 430px 窄屏检查自由专注和单任务的结束确认、加减 10 秒或 1 分钟、直接编辑、Enter 确认与保存、Esc 撤销及关闭后恢复草稿。在多任务模式将 60 秒均分，再加 10 秒，预览应为每项 35 秒。锁定比例后调整总时长，比例应保持原值。
4. 线上检查管理员只读查看、游客进入及云端写入权限。管理员保存、失败重试和重复提交在隔离环境验证，每轮只生成一条记录，任务累计和统计使用确认后的时长。线上浏览器验收不保存测试记录。
5. 对照共享 API、周报、Crush Date 和脚本服务响应，归档前后端 SHA、Actions 链接及浏览器验收结果。

### 失败处理

- CI 检查失败：修正代码后推送；不会执行部署。
- SSH 或主机键失败：核对专用公钥、账号、端口与可信指纹，不关闭主机键校验。
- 校验和或资源冲突：检查对应 Artifact，保留当前版本，不直接覆盖共享资源。
- 切换后 HTTPS 检查失败时，核对 Actions 是否已恢复前一版本。浏览器复现无法进入、无法计时或记录异常时，按[手动回滚](#手动回滚)恢复上一健康前端版本并核对线上 SHA。
- 宝塔编辑站点后：确认上述 include 仍保留，并执行 `nginx -t`。

### 2026-12-06 多任务专注验收

- 线上前端 SHA `67bfa3e68531dbd6d9a76a8ac2097ef4a5dba9ad` 与远程 `main` 一致。发布前线上前端 SHA 为 `8fe7a164c94dcf7a19b78ac1b2730bc879eb3b7b`。[前端 Actions](https://github.com/xuxiao01/mianjing-desk/actions/runs/47619262177)
- 后端 SHA `4a23b396c690c4b7280ac9b33d055d062ca3df37` 返回所需能力。共享部署任务跳过，共享 API 和脚本服务进程对照通过。线上复核共享健康接口、周报鉴权、Crush Date 城市接口及脚本入口。[后端 Actions](https://github.com/xuxiao01/xuxiao-api/actions/runs/47619040540)
- 前端 420 项测试、12 项发布脚本测试、生产构建及产物校验通过。后端隔离 PostgreSQL 的 20 项接口测试通过，覆盖多任务保存与重复提交。
- 浏览器通过六个入口、题目详情刷新和搜索参数保留检查。已用现有管理员会话进入线上时间记录，确认游客读取和写入云端专注记录均返回 `403`。游客验收覆盖 1440px 单任务编辑及 430px 多任务均分、锁定和草稿恢复。线上验收未保存测试记录。

## 后端发布门禁

`python3 scripts/check_backend.py` 检查公开就绪接口的 `status=ready`、`apiVersion=1`、有效提交 SHA、`personal-data-v1`、`focus-allocations-v1` 、`focus-subtasks-v1`、`focus-account-v1`、`focus-multi-parent-v1` 和 `memos-v1`。随后验证游客认证、身份及题库和公司库读取。检查在下载产物后、上传及切换前执行，失败时保留当前版本。独立后端通过 `/api/mianjing/` 访问，管理员登录继续使用 `/api/auth/login`。

切换账号级计时前，先在旧网页保存或放弃未结算的本轮计时。先发布独立后端及迁移，确认健康接口报告 `focus-account-v1` 后再发布前端。Mac 新包由 `macos/build-app.sh` 构建，首次启动从菜单授权。历史记录保留。
