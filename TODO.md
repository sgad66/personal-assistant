# 未解决事项

恢复时先看 [最新检查点](PROGRESS.md)。DOC 系列是此前发现的文档差异，尚未收到修复或发布指令。

| 编号 | 状态与依据 | 下次处理入口及验收条件 |
| --- | --- | --- |
| UI-M1 | 桌面交互会话 · 进行中 | 复核主要页面、导航与图标，修改 renderer/components/button-motion.ts 等。鼠标、键盘、连点可见不同动作，禁用及减弱动态时不播放。 |
| UI-M2 | 桌面交互会话 · 与 M1 共用图标 | MonitorPage、StationControls、WebsiteMonitor、monitor-page.css 等。区分全局和单源操作，各分区易读、常用操作直接可达，保留搜索和草稿。 |
| UI-M3 | 桌面交互会话 · 待 M1、M2 | 用隔离数据验证三主题与两种导航下的宽窄窗口、查询与编辑、按钮状态及动效，运行模块测试与构建。 |
| GH-E | GitHub 查询 · 待可启动 Electron 且能联网的桌面 | 独立资料下运行 `npm run e2e -- tests/e2e/desktop.spec.ts -g "按全称监控 GitHub" --trace=off`，再通过系统代理实查公开仓库默认分支，核对最新一条提交及错误消失。 |
| MORE-E | 等待 Electron 可启动 | 运行 `npm run e2e -- tests/e2e/desktop.spec.ts -g "更多的工具" --trace=off`，核对原生窗口中各入口返回。 |
| ST-E / PW-E | 星图及像素成就 · 待可启动 Electron 的环境 | 用隔离资料运行 `npm run e2e -- tests/e2e/profile.spec.ts --trace=off`，核对原生窗口中的星图、像素世界的气候与点选、窄窗记录检索、主题往返和重启恢复。当前 Electron 在开窗前报 Process failed to launch。 |
| SCAN-5 | 待可启动 Electron 的环境 | 用隔离资料运行 `npm run e2e -- tests/e2e/desktop.spec.ts -g 桌面识别 --trace=off`，复核窄窗和旧误报删除。当前 Electron 启动即退出 0x80000003。 |
| WS-T3 | 同站多主题 · 待可启动 Electron 的环境 | 独立资料下运行 `npm run e2e -- tests/e2e/website-monitor.spec.ts tests/e2e/monitor-station.spec.ts --trace=off` 核对登录、重启和窄窗。当前 Electron 加载前即退出，单跑版本命令同为 0x80000003。 |
| UI-N2 | 在合并前 230a368 和合并版复现 | `tests/e2e/desktop.spec.ts` 的「从选中周」用例在 374×349 下小窗入口只显示约 29%。核查 `profile-nav.css`、`topbar-layout.css`，确保工具区完整可见。 |
| SYNC-W | 变基撤销后遗留未跟踪文件，保留原样 | 核对 95db387 和 a0f9cde 的同步版本，检查 src/main/sync/{library,mobile-tools,record-bridge}.ts 与 src/renderer/components/home/record-sync.ts 的归属及配套接口。工作树有参数、共享模块及 IPC 类型错误。须保留其他人的编辑，集成时验证 npm run typecheck。 |
| MAIL-1 | 邮件按钮已过模拟验证，待可启动 Electron 的环境联调 | 用隔离资料运行 `npm run e2e -- tests/e2e/monitor-station.spec.ts tests/e2e/desktop.spec.ts -g 监控站 --trace=off`。在测试邮箱验证发件人筛选、历史检索及当前模型对匹配新信的整理。 |
| FLIP-2 | 翻书重构会话 · 进行中，依赖 1 | `StudyRoom/src/turn/`。连续蒙皮及袖褶、多姿势手部绘制、纸面跟随与释放落下，核查中间帧和书脊。 |
| UI-N1 | 已在基准 cb20a83 复现 | `tests/e2e/desktop.spec.ts` 的「对话缩窗」用例中，390×740 时长备注文件名后的「确认安排」在可视区外。入口 `AgentPage.tsx` 的对话滚动。 |
| FLIP-3 | 翻书重构会话 · 待 2 | `StudyRoom/`。只出 4 秒 120 帧翻书视频、骨骼及网格视图、关键帧图和工程。逐帧检查修正，解码复核。 |
| FILM-2–3 | 用户调整顺序，暂缓整片 | 翻书验收后再推进余下学习动作、环境及 20 秒整片输出。 |
| 本地功能联调 | 交付导入、模型与本地候选已验证，见 PROGRESS | 修改主进程后先确认已完整退出并重启。继续验证提交物关联、截止提示、浮窗录音、重启接续与复盘修正。 |
| H1 | 独立 HTML，和专注页无依赖 | 根目录 `croc-ride.html`。自行车在游泳的鳄鱼背上行驶，离线打开，验收播放控制和窄屏构图。 |
| DOC-1 | 已确认文档差异。README 的教程有 11 步和 10 步两种写法，当前 `TOUR_STEPS` 有 9 项。 | 核对 `src/renderer/components/onboarding/onboarding-steps.ts`。若更新说明，按实际入口和交互统一文案。 |
| DOC-2 | 已确认说明不完整。README 对密钥加密的描述未覆盖回退路径，`docs/social.md` 仍称开发默认目录为 `.app-data`。 | 参照 [D3、D7](DECISIONS.md) 和 `src/main/index.ts`。更新说明时区分默认目录、环境变量覆盖、AI 凭据与好友私钥的处理。 |

新增大任务按模块一行一项，写清依赖和首个可执行步骤。完成后把结果与验证移入 PROGRESS.md，删除对应待办。
