# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| F16 | 经典与星云室内人物 | 从 reader、desk、companion-art 和 hand 入手，复核双手分区、耳机、手臂与布料、十景光色及原有动作。 |
| F17 | 三套户外，独立于 F16 | 从 SceneBackdrop、pixel-scene、companion 入手，三景均改为树下坐憩，取消跑姿及轨迹，保留开关与环境动态。 |
| F18 | F16、F17 后 | 更新 renderer-focus 测试，运行检查和隔离 Electron 实景验收，核对桌面与窄屏、暂停及减弱动态。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
