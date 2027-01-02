# DeepSeek Harness 个人插件集

> [!NOTE]
> **本项目 100% 由 AI 开发。** 测试尚未覆盖所有使用场景，你可能会遇到 Bug 或兼容性问题。提交截图或日志前，请先隐去密钥和私人对话。
>
> 如果你遇到问题，欢迎[提交 Issue](https://github.com/Bavoch/dsh-plugins/issues)，附上使用环境和复现步骤。

这是一组按我的使用习惯为 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 开发的插件。它们主要用来简化工作区切换、长对话阅读和任务进展查看，也补上了额度显示、网页元素引用等我用得上的功能。每个插件都可以按需启用。

## 插件一览

| 插件 | 功能 |
| --- | --- |
| [多会话浮窗](plugins/dsh-session-float/) | 从会话的「更多」菜单弹出独立浮窗，可同时查看多个会话，拖动浮窗或将会话放回主区。 |
| [任务看板](plugins/dsh-task-board/) | 从左侧导航打开独立任务看板；同组共享上下文并串行执行，不同组可并行，支持暂停、停止和失败重试。 |
| [工作区选择器](plugins/general-session-picker/) | 新建会话时选择已有工作区，也可以从下拉菜单直接添加文件夹。 |
| [项目图标与状态靠右](plugins/dsh-project-icons/) | 在左侧栏显示项目图标，把会话状态移到行尾。悬停会话标题可查看项目名称和路径，侧栏可缩至 176 像素。 |
| [共用右侧面板](plugins/dsh-shared-rightbar/) | 在同一工作区内新建或切换会话时，保留右侧面板的展开状态、标签页和终端。 |
| [精炼结果回复](plugins/dsh-concise-replies/) | 每轮用一条动态状态展示当前执行阶段，结束后直接显示最终答复。空输入框可显示下一步建议，按 Tab 填入草稿。 |
| [消息阅读锚点](plugins/dsh-running-prompt-status/) | 按轮浏览长对话，当前轮的标题吸顶显示状态和用时。 |
| [排队消息默认展开](plugins/dsh-queue-expanded/) | 完整列出待发送的消息，方便逐条查看、编辑或移除。 |
| [预览元素引用](plugins/dsh-preview-element-context/) | 点选右侧浏览器预览中的网页元素，将它作为引用加入当前对话的输入框。 |
| [底部状态栏 · 剩余额度](plugins/dsh-quota-bar/) | 在窗口底部显示已登录模型账号的剩余额度，方便在对话中随时查看。 |

## 安装

设置了 `engines.dsh` 的插件支持 `0.2.2-rc.5` 和 `0.3.0-rc.2`。

克隆本仓库，或从 GitHub 下载源码 ZIP 并解压。在 DSH 中打开「插件 → 添加插件」，填入 `plugins/` 下对应插件目录的绝对路径，再启用插件。

macOS 用户也可以在 DSH 应用菜单的「管理 dsh 命令」中安装命令行工具。完全退出桌面应用后，在仓库根目录运行以下命令批量添加，再重新打开 DSH。

```sh
dsh plugin --profile desktop add "$PWD"/plugins/*
```

Web 版可将 `desktop` 换成实际使用的配置名。通过 Git 克隆安装的插件可以在仓库中运行 `git pull` 更新，然后重启 DSH。

- 已安装旧版「标题气泡显示项目」的用户，请先卸载旧插件。该功能已并入「项目图标与状态靠右」。
- 查询 Antigravity 额度需要在 DSH Host 环境中设置 `DSH_ANTIGRAVITY_CLIENT_ID` 和 `DSH_ANTIGRAVITY_CLIENT_SECRET`。

## 反馈与许可

遇到问题可在 [GitHub Issues](https://github.com/Bavoch/dsh-plugins/issues) 中附上插件名称和 DSH 版本。项目采用 [MIT 许可](LICENSE)。
