# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| F2 | 场景匹配 | 从 `src/renderer/focus/scenes.ts` 匹配六种任务和手选场景，接入环境音。 |
| F3 | 主题和动效，依赖 F1、F2 | 从 `src/renderer/focus/` 实现插画、像素同伴、星云、进度、暂停与低动态。 |
| F4 | 专注页，依赖 F1–F3 | `FocusPage.tsx` 接入预览和计时中控件，保留原日程、时长、浮窗、退出交互。 |
| F5 | 验收，依赖 F4 | 定向和全量测试、类型检查、构建，隔离 Electron 验证主题与计时、宽窄布局。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。专注说明描述对话和检索，现有页面以倒计时为主。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts` 与 `src/renderer/pages/FocusPage.tsx`。若更新说明，按实际入口和交互统一文案，不据此推断要新增功能。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
