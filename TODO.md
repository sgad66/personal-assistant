# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| F35 | 等用户审阅 F34 第三版端杯和打字参考图 | 从 `docs/design/focus-references/2026-12-14/` 接续反馈，再制作全新整景视频，核对连续动作、手部接触与循环。 |
| C1 | 待办、地图与路线 | AssignmentTodos、context/TripPanel，旧记录兼容，无截止地点待办、步行路线和空档算出顺路链并确认写入。 |
| C2 | 共用日程服务 | schedule-service、context/DelayPanel，模拟天气/延误，区分刚性与弹性，联动预览、原子写入和单独确认发信。 |
| C6 | 依赖 C1–5 | MorePage、App、WeekPage、文档与隔离 Electron，检查入口、实际交互、类型、测试、构建及窄屏。 |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
