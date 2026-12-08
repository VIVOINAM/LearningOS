# l-os-recall

负责整篇笔记与学习卡片的间隔复习、揭示答案、评分调度、重命名迁移与独立持久化。

## 验证与部署

可在上级开发目录限定本插件执行验证与部署：

```powershell
node tools/verify.js --plugin l-os-recall
node tools/deploy.js --plugin l-os-recall
```

从上级开发目录运行。发布仅包含 main.js、manifest.json 和可选 styles.css，保留用户 data.json。公开接口与数据边界见[架构与边界](../docs/架构与边界.md)。八个插件锁步使用根 `version.json` 中的版本，更新统一写入根 `CHANGELOG.md`；不在本目录单独维护版本或日志。发版按[发布流程](../docs/发布流程.md)。
