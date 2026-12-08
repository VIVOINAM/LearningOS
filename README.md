# Learning OS

Learning OS（L-OS）是一套本地优先的 Obsidian 学习系统。八个插件共享同一套数据契约与设计语言，把捕获、任务安排、专注、PDF 学习、课堂笔记和间隔复习串成一个闭环。

学习资料、任务、进度和复习记录保存在本地 Vault。偏好设置可控制每日一言联网抓取和翻译，以及向 Open-Meteo 请求天气。系统朗读的联网音色可能把待朗读文字发给系统语音服务。WeBeep 同步需要另行配置 Vault 内的配套脚本，通过本机浏览器的登录状态获取课程文件。

项目版本以 [`version.json`](version.json) 为准，完整变化见 [`CHANGELOG.md`](CHANGELOG.md)。

## 插件

| 插件 | 功能 |
| --- | --- |
| `l-os-capture` | Markdown 任务索引、快速捕获、今日安排与安全写回 |
| `l-os-focus` | 专注计时、自动结算与历史记录 |
| `l-os-study` | PDF 区域引用、批注、截图与学习卡片 |
| `l-os-recall` | 笔记和学习卡片的间隔复习 |
| `l-os-widgets` | 工作台左栏挂件：时间、双语每日一言、倒计日、天气与偏好设置 |
| `l-os-workbench` | 学习控制台：行动、课程、课堂笔记翻页阅读、知识地图、互动练习、研读与复习速刷 |
| `l-os-reader` | 系统语音朗读、按课程管理讲稿、进度记忆与定时停止 |
| `l-os-code` | 只读查看课程文件夹里的 MATLAB `.m` 脚本：行号、着色、长行折行 |

## 特点

- 插件可以独立使用，也可以通过公开接口互相协作。
- 源码不依赖打包框架；仓库内工具负责校验、构建和部署。
- 八个插件锁步使用同一版本号。

## 安装

可从 [GitHub Releases](https://github.com/VIVOINAM/LearningOS/releases/latest) 下载安装包，将其中八个 `l-os-*` 文件夹放进 Vault 的 `.obsidian/plugins/`。更新时保留各插件已有的 `data.json`，重载 Obsidian 后启用插件。

需要 Obsidian 1.5.0 或更高版本，以及 Node.js 18 或更高版本。

```powershell
git clone https://github.com/VIVOINAM/LearningOS.git "<你的 Vault>/08 插件开发"
cd "<你的 Vault>/08 插件开发"
node tools/verify.js
node tools/deploy.js
```

重启 Obsidian，然后在“设置 → 第三方插件”中启用八个 `L-OS` 插件。部署脚本只更新插件程序文件，会保留已有的 `data.json`。

如果不想把源码放进 Vault，可先运行：

```powershell
node tools/build.js --stage
```

然后把 `dist/plugins/` 下的八个插件目录复制到 Vault 的 `.obsidian/plugins/`。

### 从 7.5 之前的版本升级

7.5.0 起插件 ID 从 `codex-*` 改为 `l-os-*`（如 `codex-study` → `l-os-study`）。`tools/deploy.js` 会把旧插件目录里的 `data.json` 复制到对应的新目录（不覆盖新目录已有的数据），并把旧 ID 从启用列表里去掉。旧的 `codex-*` 目录不会自动删除，确认 Obsidian 已退出后再手动删。

## 开发

```powershell
node tools/test.js                         # 单元测试
node tools/verify.js                       # 完整校验与 smoke test
node tools/verify.js --plugin l-os-recall  # 只验证一个插件
node tools/build.js --stage                # 构建到 dist/plugins
```

独立克隆源码时，测试会跳过需要本地课表、课堂笔记、题库和教材的检查。可通过 `LOS_TEST_TIMETABLE` 指定本地课表文件，运行使用该课表的回归检查。

视觉验证使用 Playwright + Edge，可通过 `PLAYWRIGHT_PATH` 指定模块路径；输出位于仓库外的 `workbench-checks/`。

## 文档

| 文档 | 内容 |
| --- | --- |
| [使用说明](docs/使用说明.md) | 日常工作流、命令和数据位置 |
| [架构与边界](docs/架构与边界.md) | 插件职责、公开接口和数据契约 |
| [设计系统](docs/设计系统.md) | 颜色、字阶与组件规范 |
| [发布流程](docs/发布流程.md) | 版本、校验和发布规则 |
| [知识模块联动](docs/知识模块联动.md) | 知识地图、周五自测与学习成果怎么分工 |
| [知识图谱与出题规范](docs/知识图谱与出题规范.md) | 维护概念图谱、出自测题时要遵守的格式与校验 |

## 贡献者

- [VIVOINAM](https://github.com/VIVOINAM)：项目作者与维护者。
- Claude（Anthropic）与 Codex（OpenAI）：AI 辅助贡献者；具体贡献以 Git 提交及 `Co-Authored-By` 联合署名记录为准。

## 许可证

本仓库目前未附带开源许可证。代码公开可见不等于自动授予复制、修改或再分发权。
