# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| N3 | 依赖 N1、N2 | `tests/unit/nebula-*` 与隔离 Electron，核实时间边界、视角、缩放、点击和退场清理。 |
| F24 | 接入与验证，依赖 F21–23 | `scene-videos.ts`、`SceneBackdrop.tsx`，有无人物都播对应视频，检验解码、接缝、暂停、窄屏与回退。 |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
