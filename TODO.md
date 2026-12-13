# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| F37 | 专注 UI 会话，依赖 F36 | 从 `FocusPage.tsx`、`FocusDial.tsx` 和 `styles/focus-*.css` 对照三主题实景，改进设置和计时层级。验收事项、时长、可选设置、日程和接续可用，画面保留人物和计时。 |
| F38 | 专注 UI 会话，依赖 F37 | 核验场景菜单和复盘、桌面与窄窗、键盘和浮窗，运行专注单测、类型、构建、隔离桌面回归。 |
| A2 | 录入排障会话，A1 已验收，进行中 | `shared/parse/local-parser.ts`、`shared/time-kit.ts`、解析编排和本机模型。用中文表达和通知检查标题、日期、起止时间、地点、独立事项与不确定信息。 |
| A3 | 录入排障会话，依赖 A2 | `scripts/media.py`、`main/providers/`、`main/services/parse-orchestrator.ts`。离线截图识别和候选核对，保留可追溯原文、失败不上传，跑整体验证。 |
| 本地功能联调 | 交付导入、模型与本地候选已验证，见 PROGRESS | 修改主进程后先确认已完整退出并重启。继续验证提交物关联、截止提示、浮窗录音、重启接续与复盘修正。 |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
