# 时屿初赛准备清单（团队内部）

[参赛文档索引](../materials/README.md) 对应可编辑的 Word 和同名 PDF。本清单供团队排练、复测和办理报名手续时使用。

## 报名与提交

- 按附件六所列时间安排报名和区域初赛提交。截止时间为 2027 年 1 月 15 日 18:00，队长在[大赛官网](https://www.swcontest.com.cn/)复核赛区通知、提交项及成员顺序。
- 07 为仅填队名的原表。使用仓库外副本或本地忽略目录 `materials/报名私件/` 填写个人资料。按附件三至五核对成员签字、证明表盖章和声明原件，签章扫描件仅通过报名渠道提交。
- 复核署名、授权、真实设备及模型测试范围。试用方案和模拟数据分开标注，学生反馈仅使用经过授权的真实记录。
- 第 6 份文档的交互记录和对话截图暂留空。由实际参与人员依据原始开发凭据核对工具、模型、分工和代码使用情况，填写本人收获及改进计划。提交前检查分享范围，去除个人信息、密钥和无关对话。

## 三分钟演示建议

使用隔离资料和模拟通知。准备一张模拟小组改期截图、一条网站答疑通知和电脑端随想。手机可用本机识别，或预先配对电脑协助解析。若使用预置回顾，向观众说明文字为演示数据。复盘示例见计划书图 2。

| 时间 | 现场操作 | 要回答的问题 |
| --- | --- | --- |
| 0:00–0:30 | 把小组展示改期截图拖入 Android 小黑洞，核对新时间与地点。切回电脑，展示课后写下的随想“合上书就不知道该把哪个式子设成 t” | 哪些信息适合放进日程，哪些可以只留作疑问？ |
| 0:30–1:05 | 在电脑监控站查看两个主题都命中的模拟答疑通知，核对原文，确认后加入待办 | 哪些信息不用再抄？哪里仍要自己看一眼？ |
| 1:05–1:55 | 从头像进入「时间地质」，选中日期查看做过的事。回到首页对照随想，打开「复盘日记书」，写下看完三题却不会起笔的感受，对照 AI 建议 | 今天做了什么？哪一步还没学会？ |
| 1:55–2:30 | 从「更多 → 插件市场 → 复盘分析」预览“一周忙闲分布”，展示权限和开发示例，再在日程页运行 | 复用同学的方法时，插件能看到什么？ |
| 2:30–3:00 | 亲自安排课前十分钟，保留原定晚跑。在次日示例手记中说明能否独立写出第一步 | 学生最后采纳了什么，又改变了什么？ |

模拟网站可用“高数答疑改到周三 14:00，地点为教学楼 302”。网站定时检查需要桌面应用运行和网络可达，首次检查先建立基线。移动端如需展示通知监听，须在 Android 另行授权并配置来源。仅在选择自动加入、安排明确且无冲突等条件满足时，才可直接写入手机日程。手机新增日程不会自动写入桌面复盘，随想和日记书在电脑端演示。各端功能以[移动核查](mobile-sync-audit.md)为准。这与网站通知确认加入待办是两条流程。

## 复测

按[开发指南](development.md)准备环境后，在仓库根目录运行。前两条命令对应测试文档中的 84 项及 16 项用例。桌面端使用隔离数据及模拟站点。插件分享用例的复测条件见测试文档第 3.2 节。

```powershell
npm test -- tests/integration/daily-review.spec.ts tests/integration/record-sync.spec.ts tests/unit/renderer-record-sync.spec.ts tests/unit/website-monitor.spec.ts tests/integration/email-monitor.spec.ts `
  tests/unit/plugins.spec.ts tests/integration/social.spec.ts tests/integration/ai-config-service.spec.ts tests/unit/focus-progress.spec.ts tests/unit/renderer-home-features.spec.ts --maxWorkers=3 --minWorkers=1
npm test -- tests/unit/mobile-capture.spec.ts tests/integration/mobile-capture.spec.ts
npm run build
npm run e2e -- tests/e2e/website-monitor.spec.ts -g "手动认证" --trace=off
npm run e2e -- tests/e2e/desktop.spec.ts -g "插件市场" --workers=1 --timeout=240000 --trace=off
.\node_modules\.bin\vite-node.cmd --config vitest.config.ts materials/benchmark.ts
```
