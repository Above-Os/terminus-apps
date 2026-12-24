# Orca for Olares

Orca Web 1.4.321 · Chart 0.1.13 · amd64 · Olares 1.12.7+ · Router 1.0.0+

[English](#quick-start) · [简体中文](#快速开始)

## Quick start

1. Open Orca from your Olares desktop. The private entrance pairs this browser automatically. If a saved pairing stops working, open `/reconnect` on the same Orca domain. Keep the entrance private.
2. Add a Git repository under `/home/node/workspace` and select its worktree. On first launch, allow time for the agent CLIs and Olares Skills to download.
3. Click **+** in the tab bar. Open the configuration menu beside **Codex** or **Claude**, start a chat and select the permission mode that asks for approval. Try “Read README.md and summarize the setup steps. Do not change files.”
4. To compare two approaches, create a separate Git worktree for each agent. Review the diffs and run tests before merging. A new worktree starts from a commit and does not include uncommitted edits from another worktree.

### Router and sign-in

Codex, Claude Code and OpenCode use the Router alias `default-chat`. The model must be running and support the client's API and tool calls. If you see `no_default_model`, check Router and the model application. Qwen4-35B was used for testing. It is not bundled or required.

Native Chat works without personal Olares CLI sign-in. For account operations, use the sign-in guide to copy the command with your Olares ID and run it in an Orca terminal. Enter credentials only at the CLI prompt. **Agents in this workspace can use your signed-in CLI permissions.** Olares Home is not mounted into the workspace.

### Optional terminal tools

| Command | Purpose |
| --- | --- |
| `olares-cli skills list` | Check installed Skills. |
| `orca-tools setup-mcp` | Register the local read-only MCP tools for Codex and Claude Code. Start a new chat afterwards. |
| `orca-tools review codex .` or `orca-tools review claude .` | Start a review from the root of a registered worktree. The prompt requests read-only behavior. Check agent permissions separately. |
| `orca-tools install-gh` | Install GitHub CLI in your user directory. GitHub sign-in is separate. |
| `orca-tools files ls drive/Home/` | List your Olares Home using the signed-in CLI. Other Files commands can modify data. |

The `orca-local` MCP server exposes `runtime_status` (UID and CLI availability) and `working_tree` (Git change count). CLI availability does not prove you are signed in. If the terminal's default Codex sandbox needs unavailable user namespaces, try `codex-landlock`. Native Chat already uses the compatible app-server.

## 快速开始

1. 从 Olares 桌面打开 Orca，私有入口会自动配对浏览器。若已保存的配对失效，在当前 Orca 域名下访问 `/reconnect`。请勿公开入口或分享配对链接。
2. 点击「添加项目」，选择 `/home/node/workspace` 下的 Git 仓库并打开工作树。首次启动需要等待后台下载编程助手和 Olares Skills。
3. 点击标签栏「＋」，打开 Codex 或 Claude 右侧的配置菜单，选择「启动聊天」，建议将权限设为「请求批准」。可以先试试「阅读 README.md，总结启动步骤，不要修改文件」。
4. 若要比较两种方案，可为两个助手各建一个 Git 工作树。新工作树从指定提交开始，不会自动带入其他工作树的未提交修改。合并前请检查差异并运行测试。

### Router 与登录

Codex、Claude Code 和 OpenCode 默认使用 Router 的 `default-chat`。如遇 `no_default_model`，请检查模型应用是否已启动、默认路由是否可用，以及模型是否支持客户端所需的接口和工具调用。Qwen4-35B 是实测模型，应用不捆绑或限定该模型。

使用原生 Chat 无需登录个人 Olares CLI。需要访问个人文件或管理应用时，按引导点击「复制登录命令」，在 Orca 终端执行自动带有当前 Olares ID 的命令。只在终端提示下输入密码。**同一工作区的智能体也可以使用登录后的 CLI 权限。** 工作区没有直接挂载 Olares Home。

### 可选终端工具

| 命令 | 用途 |
| --- | --- |
| `olares-cli skills list` | 检查已安装的技能。 |
| `orca-tools setup-mcp` | 为 Codex 和 Claude Code 注册本地只读 MCP 工具，完成后新开对话。 |
| `orca-tools review codex .` 或 `orca-tools review claude .` | 在已注册的工作树根目录启动代码审阅。提示词要求只读，执行权限仍需单独确认。 |
| `orca-tools install-gh` | 在用户目录安装 GitHub CLI，GitHub 账号需要单独登录。 |
| `orca-tools files ls drive/Home/` | 使用登录后的 CLI 列出个人文件。其他 Files 命令可能修改数据。 |

`orca-local` 提供两个工具。用 `runtime_status` 查看 UID 和 CLI 是否安装，用 `working_tree` 查看 Git 变更数量。工具已安装不代表账号已登录。若在终端执行 Codex 时遇到内核命名空间限制，可改用 `codex-landlock`。原生 Chat 已使用兼容的 app-server。
