# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| E3 | 邮件会话 · 验证，E2 完成，进行中 | `tests/integration/connectors.spec.ts` 和桌面端。模拟 IMAP、验证重启与去重、隔离资料检查窄窗和已有来源。 |
| M3 | 高德会话 · 验证，M1–2 已完成 | `tests/e2e/context-assistant.spec.ts` 和定向回归，隔离资料检查加密、重启复用、模拟查询、界面与手填。 |
| 本地功能联调 | 交付导入、模型与本地候选已验证，见 PROGRESS | 修改主进程后先确认已完整退出并重启。继续验证提交物关联、截止提示、浮窗录音、重启接续与复盘修正。 |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
