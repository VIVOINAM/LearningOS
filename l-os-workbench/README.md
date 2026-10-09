# l-os-workbench · 4.6.0

7.5.5：今日页重做——`today-model.js`（纯函数：此刻、还欠什么、状态行）、`today-view.js`（读盘和画，闪念弹层）、`page-links.js`（页间跳转与「← 课名 / ← 今日」、一屏收行，学习页共用）。专注表盘的计时仍在 `console-view.js`。见 [今日页重构方案](../docs/今日页重构方案.md)。

7.5.3：行动页重做——`task-model.js`（纯函数）、`task-view.js`（列表栏、任务列表、快速添加、项目头）、`task-card.js`（任务卡，取代补充详情弹窗）、`confirm-modal.js`（玻璃确认框）；今日要务、估算弹窗、自动「总结笔记」任务退场。见 [行动模块重构方案](../docs/行动模块重构方案.md)。

时间与天气层级增强；聚焦任务自动记录；行动原位编辑与预算提示；返回自动关闭来源 Tab。

详见 [V4.6 实施与验收](../docs/V4.6 实施与验收.md)。


秒级时钟、天气与截止预警；PDF 专注到时交互；返回 Today 修复；响应式与标题去重。

详见 [V4.5 迭代与验收](../docs/V4.5 迭代与验收.md)。

六入口暖色固定视口界面；新增学习热力图、每日番茄钟数量、专注时段与总时长；动态绑定 owner；课程与日记聚合。

本插件可独立验证与部署：

```powershell
node tools/verify.js --plugin l-os-workbench
node tools/deploy.js --plugin l-os-workbench
```

从上级开发目录运行。发布仅包含 main.js、manifest.json 和可选 styles.css，保留用户 data.json。公开 API 与事件见上级 docs/插件拆分说明.md；本插件更新只修改本目录的 manifest 版本和 CHANGELOG，不要求其他插件同步升版本。
