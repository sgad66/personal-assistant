# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| F13 | 依赖 F10 | `focus/reader.ts`、`desk.ts`、`page-turn.ts`。逐帧核对坐姿、翻写、握杯、绘画和收尾。肩肘腕连续，手与道具接触，远近手、脸、纸张和桌椅遮挡合理。 |
| F14 | 依赖 F10、F13 | `focus/runner.ts`、`companion.ts`。检查支撑、腾空、摆臂、落地与像素道具前后顺序，补动作约束和遮挡回归。 |
| F12 | F10、F11 已接入，F13、F14 后复测 | `tests/unit/renderer-focus-*`、`tests/e2e/focus-scenes.spec.ts`。检查 18 景效果和交互、窄屏、类型、构建及回归。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
