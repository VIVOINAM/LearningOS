# l-os-focus

负责专注计时、状态转换、会话记录和有效用时统计；任务关联使用 taskId，时长使用 durationSeconds。

## 历史变更摘要

以下按当时版本记录，当前功能与接口以[使用说明](../docs/使用说明.md)和[架构与边界](../docs/架构与边界.md)为准。

移除白噪音：不再合成或播放音频，计时与设置里没有 whiteNoise。

taskId 与 durationSeconds 贯穿计时和会话，按任务统计有效用时。

详见 [V4.6 实施与验收](<../../07 归档/插件版本文档/V4.6 实施与验收.md>)。


新增阅读自动启动与 pause 状态转换；设置/兼容 API 串行保存及回滚；本地白噪音联动。

详见 [V4.5 迭代与验收](<../../07 归档/插件版本文档/V4.5 迭代与验收.md>)。

计时转换与自动结算迁回本插件；独立命令；串行转换、写盘失败回滚、防重复结算。

## 验证与部署

可在上级开发目录限定本插件执行验证与部署：

```powershell
node tools/verify.js --plugin l-os-focus
node tools/deploy.js --plugin l-os-focus
```

从上级开发目录运行。发布仅包含 main.js、manifest.json 和可选 styles.css，保留用户 data.json。公开接口与数据边界见[架构与边界](../docs/架构与边界.md)。八个插件锁步使用根 `version.json` 中的版本，更新统一写入根 `CHANGELOG.md`；不在本目录单独维护版本或日志。发版按[发布流程](../docs/发布流程.md)。
