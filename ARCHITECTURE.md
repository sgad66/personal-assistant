# 模块导航

桌面端使用 Electron 33、React 18、Zustand、严格模式 TypeScript 和 electron-vite。下表源码路径相对 `src/`，测试列为 `tests/unit/` 或 `tests/integration/` 下的文件名关键词。先查一行，改到共享接口时再沿调用链展开。

## 运行路径

- `main/index.ts` 管理进程、窗口、托盘和全局快捷键。`main/app-context.ts` 的 `createAppContext` 装配数据仓库、服务、模型和调度器。
- `renderer/main.tsx` 加载样式并启动 React，`renderer/App.tsx`、`renderer/stores/navigation-store.ts` 负责界面与导航。页面在 `renderer/pages/`，状态在 `renderer/stores/`。
- 页面或 store → `window.pa` → `preload/index.ts` → `main/ipc/handlers.ts` 或专用注册点 → 服务与存储。先查 `shared/ipc-contracts.ts` 的通道和类型，再查对应两端。共享数据校验见 `shared/schemas.ts` 与各领域的 Zod 定义。

## 按任务定位

| 模块 | 首选入口 | 测试关键词 |
| --- | --- | --- |
| 交付自查与截止提示 | `renderer/components/home/AssignmentTodos.tsx`、`DeliveryCheck.tsx`、`delivery-check-data.ts`、`renderer/App.tsx`。`shared/delivery-notes.ts` 过滤无关摘录。`home:deliveries` 接收要求原文或查漏请求，`main/providers/delivery-model.ts` 核实要求和提交稿引文 | renderer-home-features、home-focus-graph、desktop |
| 专注接续、步骤复盘 | `renderer/pages/FocusReview.tsx`、`renderer/focus-progress.ts`、`renderer/components/home/ReviewBook.tsx` | focus-progress、renderer-focus-page |
| 首页、看板、风格、引导 | `renderer/pages/HomePage.tsx`、`renderer/components/home/`、`renderer/pages/BoardPage.tsx`、`renderer/components/onboarding/`、`renderer/pixel/`、`renderer/nebula/`、`renderer/styles/` | renderer-home-features、home-layout、home-focus-graph、pixel-sky、nebula-orbit |
| 对话、录入、模型 | `renderer/pages/AgentPage.tsx` → `main/services/conversation-orchestrator.ts`、`parse-orchestrator.ts` → `main/ai/`、`main/providers/`、`main/web/` | conversation、local-parser、ai-access-config、web-access |
| 日程、冲突、周视图、提醒 | `renderer/components/WeekFeedback.tsx`、`main/services/schedule-service.ts`、`week-view-assembler.ts`、`shared/schedule-conflicts.ts`、`shared/time-kit.ts`、`main/reminder/` | schedule、reminder、week-view |
| 目标 | `renderer/pages/GoalsPage.tsx`、`renderer/components/GoalComposer.tsx`、`renderer/stores/goal-store.ts` → `main/services/goal-service.ts`、`goal-runner.ts` → `main/providers/goal-model.ts`。对话入口在 `conversation-orchestrator.ts`，定时逻辑在 `main/goal/`，进度与恢复见 `shared/goals/plan.ts`、`shared/storage/normalize.ts` | goal-plan、goal-runner、goal-schedule、goals、`tests/e2e/goal-plan.spec.ts` |
| 应用记忆、回顾 | `main/services/` 下的 `memory-learner.ts`、`memory-service.ts`、`conversation-summary-service.ts`、`context-assembler.ts`、`daily-review.ts`。定时逻辑在 `main/care/` | memory、context、care、daily-review |
| 专注与浮窗 | `renderer/pages/FocusPage.tsx`、`shared/focus-timer.ts`、`main/focus-timer.ts`，窗口生命周期见 `main/index.ts`。场景匹配、画布、像素角色和环境声见 `renderer/focus/`，本地插画在 `renderer/assets/focus/` | focus-timer、renderer-focus、desktop-window-lifecycle |
| 监控站 | `renderer/pages/MonitorPage.tsx`、`monitor-page.css`（仓库与订阅、微信公众号两个板块）、`shared/monitor-source.ts`、`shared/connectors.ts`、`main/connectors/connector-service.ts`（监控站调度、账号、订阅和未读）、`renderer/components/settings/NotifySettings.tsx`、`main/reminder/notifier.ts`、`weread.ts`（全称匹配与查询）、`weread-session.ts`（本机加密登录） | weread、monitor-station、feed-parse、connectors、notifier、desktop |
| 监听、灵感、管家、接入 | `main/monitor/`、`main/mind/`、`main/proactive/`、`main/concierge/`、`main/connectors/` | monitor、mind、proactive-pacing、concierge、connectors |
| 好友、社群 | `main/social/runtime.ts`、`shared/social.ts`、`renderer/pages/FriendsPage.tsx`、`CommunityPage.tsx`、`renderer/stores/forum-store.ts`。好友协议见 [说明](docs/social.md) | social、renderer-community-config、renderer-forum-service |
| 设备互通 | `main/sync/mobile-api.ts`、`main/sync/`、`shared/sync/`。原生工程在根目录 `mobile/` 下的 `android-assistant/`、`android-konbini/`、`ios-konbini/` | mobile-api、sync-pairing、sync-storage |

## 容易混淆的入口

- `renderer/components/home/home-layout.ts` 定义首页板块顺序与停靠，`renderer/home-layout.ts` 定义看板组件和预设。手动回顾本在 `renderer/components/home/review-book-storage.ts`，定时回顾由 `main/services/care-service.ts` 处理。
- 专注页的事项匹配和三套场景目录在 `renderer/focus/scenes.ts`。原画与动效以 1672×941 对齐，像素场景按 418×235 网格绘制。本地图在 `renderer/assets/focus/`，`companion/` 是透明分件，裁切坐标在 `companion-art.ts`。换图时复核书脊、桌面、草根与山路落点。
- `FocusPage.tsx` 复用主进程计时，`focus/FocusDial.tsx` 绘制主题数字和进度环，`focus/FocusScenes.tsx` 管场景菜单、人物偏好和环境音。页面、浮窗及场景样式在 `styles/focus-mode.css` 与 `styles/focus-scenes.css`。
- `SceneBackdrop.tsx` 管可见性、限帧、暂停和收尾，`gesture.ts` 采样姿态。像素环境与角色在 `pixel-scene.ts`、`companion.ts` 共画。经典与星云由 `scene-effects.ts` 绘制光影、雨、草叶及星球，`reader.ts` 负责骨骼、椅背和图层顺序，`hand.ts` 把图集手型的握点映射到腕关节，`desk.ts` / `page-turn.ts` 对齐笔尖、杯沿和书页，`gait.ts` 统一支撑、腾空与摆臂，`runner.ts` 保存三条路径和手绘跑姿。动作抽样见 `renderer-focus-gesture`、`-rig`、`-companion`、`-motion`。
- 启动与打包路径相对仓库根目录。批处理入口 → `scripts/launcher/launch.cjs`，媒体处理见 `scripts/media.py`。构建配置在 `electron.vite.config.ts` 与 `package.json`，编译到 `out/`，安装包到 `release/`。启动器测试搜 `launcher-`，桌面端到端测试见 `tests/e2e/`。
