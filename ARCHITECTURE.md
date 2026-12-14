# 模块导航

桌面端使用 Electron 33、React 18、Zustand、严格模式 TypeScript 和 electron-vite。下表源码路径相对 `src/`，测试列为 `tests/unit/` 或 `tests/integration/` 下的文件名关键词。先查一行，改到共享接口时再沿调用链展开。

## 独立学习陪伴片

仓库根目录 `StudyRoom/`。原画和提示在 `art/`，`src/studio.py` 统一取景与坐标，`src/stage.py` 拆分室内、桌椅、窗帘、裙摆到 `assets/`，静帧见 `review/layout.png`。工程不依赖桌面端。

翻书测试独立入口在 `StudyRoom/src/turn/`。`space.py` 以原场景像素标定三维坐标和镜头，`anatomy.pose(f)` 从指端约束解算肩带、肘腕及五指并输出接触点，`sheet.py` 求纸面弯曲、指腹接触和放手后的重力回落，`check.py` 逐帧验骨长、转角、指节间距和书页。

## 运行路径

- `main/index.ts` 管理进程、窗口、托盘和全局快捷键。`main/app-context.ts` 的 `createAppContext` 装配数据仓库、服务、模型和调度器。
- `renderer/main.tsx` 加载样式并启动 React，`renderer/App.tsx`、`renderer/stores/navigation-store.ts` 负责界面与导航。页面在 `renderer/pages/`，状态在 `renderer/stores/`。
- 右上角使用指南由 `renderer/components/PageHelp.tsx` 展示，`page-guides.ts` 按页面、设置分区和工具维护内容，`guide-locations.ts` 将可见模块关联到引导，`onboarding/Spotlight.tsx` 与新手教程共用高亮和卡片布局，样式见 `styles/page-help.css` 和 `styles/onboarding.css`。常规入口在 Sidebar，专注、工具和独立弹窗使用各自的标题栏。
- 工作区按钮在 `renderer/App.tsx` 捕获点击，通过 `renderer/components/Icon.tsx` 的 `data-icon` 和同目录 `button-motion.ts` 播放图标动作。回归见 `tests/e2e/desktop.spec.ts`。
- 桌面字体从 `renderer/components/settings/FontSettings.tsx` 选择，`renderer/stores/preferences-store.ts` 恢复并同步。字族和预设标识在 `shared/ui/font-presets.css` 与同名 TS 模块，主进程小窗复用同一份样式。回归见 `tests/e2e/font-presets.spec.ts`。
- 页面或 store → `window.pa` → `preload/index.ts` → `main/ipc/handlers.ts` 或专用注册点 → 服务与存储。先查 `shared/ipc-contracts.ts` 的通道和类型，再查对应两端。共享数据校验见 `shared/schemas.ts` 与各领域的 Zod 定义。

## 按任务定位

`renderer/components/Sidebar.tsx` 的头像进入 `pages/ProfilePage.tsx`，资料编辑和完成记录在 `profile/ProfileDialog.tsx`。`profile/collection.ts` 通过 preload 的 `app.completions()` 从 `main/services/completions.ts` 读取已完成日程、管家待办和目标，`profile/achievements.ts` 合并本地待办、星云小事、独立专注步骤和习惯历史。`profile/Exhibit.tsx` 管理时间轴和交互，`mesh.ts`、`morph.ts`、`strata.ts` 生成几何，`renderer.ts`、`shape.vert`、`material.frag` 负责渲染与点选。样式见 `styles/profile*.css`。测试见 `tests/integration/achievements.spec.ts`、`tests/unit/profile-art.spec.ts` 和 `tests/e2e/profile.spec.ts`。

| 模块 | 首选入口 | 测试关键词 |
| --- | --- | --- |
| 交付自查与截止提示 | `renderer/components/home/AssignmentTodos.tsx`、`DeliveryCheck.tsx`、`delivery-check-data.ts`、`renderer/App.tsx`。`shared/delivery-notes.ts` 过滤无关摘录。`home:deliveries` 接收要求原文或查漏请求，`main/providers/delivery-model.ts` 核实要求和提交稿引文 | renderer-home-features、home-focus-graph、desktop |
| 专注接续、步骤复盘 | `renderer/pages/FocusReview.tsx`、`renderer/focus-progress.ts`、`renderer/components/home/ReviewBook.tsx` | focus-progress、renderer-focus-page |
| 首页、看板、风格、引导 | `renderer/pages/HomePage.tsx`、`renderer/components/home/`、`renderer/pages/BoardPage.tsx`、`renderer/components/onboarding/`、`renderer/pixel/`、`renderer/nebula/`、`renderer/styles/` | renderer-home-features、home-layout、home-focus-graph、pixel-sky、nebula-orbit |
| 对话、录入、模型 | `renderer/pages/AgentPage.tsx`、`renderer/components/ActionPanel.tsx` 与 `renderer/stores/agent-store.ts` → `main/services/conversation-orchestrator.ts`、`parse-orchestrator.ts` → `main/ai/provider-resolver.ts` 与 `local-understanding.ts`、`main/providers/`、`main/web/`。离线规则见 `shared/parse/local-parser.ts`，通知字段与图片问答见同目录 `notification.ts`、`image.ts`，草案与凭证见 `main/concierge/inbox.ts`、`main/services/source-evidence.ts`，时间解析和对话标签见 `shared/time-kit.ts` | conversation、local-parser、ai-access-config、web-access、renderer-stores、desktop |
| 日程、冲突、周视图、提醒 | `renderer/components/WeekFeedback.tsx`、`main/services/schedule-service.ts`、`week-view-assembler.ts`、`shared/schedule-conflicts.ts`、`shared/time-kit.ts`、`main/reminder/` | schedule、reminder、week-view |
| 目标 | `renderer/pages/GoalsPage.tsx`、`renderer/components/GoalComposer.tsx`、`renderer/stores/goal-store.ts` → `main/services/goal-service.ts`、`goal-runner.ts` → `main/providers/goal-model.ts`。对话入口在 `conversation-orchestrator.ts`，定时逻辑在 `main/goal/`，进度与恢复见 `shared/goals/plan.ts`、`shared/storage/normalize.ts` | goal-plan、goal-runner、goal-schedule、goals、`tests/e2e/goal-plan.spec.ts` |
| 应用记忆、回顾 | `main/services/` 下的 `memory-learner.ts`、`memory-service.ts`、`conversation-summary-service.ts`、`context-assembler.ts`、`daily-review.ts`。定时逻辑在 `main/care/` | memory、context、care、daily-review |
| 专注与浮窗 | `renderer/pages/FocusPage.tsx`、`shared/focus-timer.ts`、`main/focus-timer.ts`，窗口生命周期见 `main/index.ts`。场景匹配、画布、像素角色和环境声见 `renderer/focus/`，本地插画在 `renderer/assets/focus/` | focus-timer、renderer-focus、desktop-window-lifecycle |
| 监控站 | `renderer/pages/MonitorPage.tsx`、`monitor-page.css`（仓库与订阅、微信公众号、邮件）、`renderer/components/EmailConnectForm.tsx`（与消息接入共用）、`shared/monitor-source.ts`、`shared/connectors.ts`、`main/connectors/connector-service.ts`（监控站调度、IMAP 邮件摘要、账号、订阅和未读）、`renderer/components/settings/NotifySettings.tsx`、`main/reminder/notifier.ts`、`weread.ts`（全称匹配与查询）、`weread-session.ts`（本机加密登录） | weread、monitor-station、feed-parse、connectors、notifier、desktop |
| 网站监听 | `renderer/components/WebsiteMonitor.tsx`、`shared/website.ts`、`connectors.website`、`main/connectors/website-monitor.ts`（来源与调度）、`website-notices.ts`（匹配与正文）、`website-browser.ts`（独立浏览器与文档）、`website-vault.ts`（按用户和资料隔离）、`website-dom.ts` 与 `website-rules.ts`（页面与地址检查） | website-security、website-monitor |
| 监控插件 | `shared/monitor-plugin.ts`（格式）、`main/connectors/monitor-plugin.ts`（请求与校验）、`monitor-worker.js`（QuickJS，electron.vite.config.ts 独立入口）、`renderer/pages/MonitorPluginImport.tsx` 直接使用 [开发文档](docs/monitor-plugin.md) 和 [示例](examples/typescript.monitor.js)。[老番茄视频插件](examples/bilibili-laofanqie.monitor.js) 单独导入 | monitor-plugin、bilibili-laofanqie、public-fetch、desktop |
| 插件市场 | `shared/plugins.ts` 八类协议、`main/connectors/extensions.ts` 编译和执行。`connector-service.ts` 统一安装、启停、导出和待确认日程，沿用监控 worker 与本地存储。`renderer/pages/PluginsPage.tsx` 读取 [开发资料](docs/plugins/README.md)、examples 和社群附件，复用 MonitorPluginImport 与 `renderer/plugin-files.ts`。`renderer/components/PluginTools.tsx` 接入日程、对话、交付、监控与首页，`renderer/stores/plugin-store.ts` 同步启用状态和主题。 | D21、plugins、desktop、community |
| 监听、灵感、管家、接入 | `main/monitor/`、`main/mind/`、`main/proactive/`、`main/concierge/`、`main/connectors/` | monitor、mind、proactive-pacing、concierge、connectors |
| 好友、社群 | `main/social/runtime.ts`、`shared/social.ts`、`renderer/pages/FriendsPage.tsx`、`CommunityPage.tsx`、`renderer/stores/forum-store.ts`。好友协议见 [说明](docs/social.md) | social、renderer-community-config、renderer-forum-service |
| 社群插件分享 | `shared/forum.ts` 校验帖子，`renderer/components/forum/PostEditor.tsx` 选择文件或已安装插件，`PluginAttachment.tsx` 预览、保存及复用 `MonitorPluginImport.tsx`。导出与语法校验见 D20。 | renderer-forum-service、monitor-plugin、community |
| 社群正文 | `renderer/components/forum/PostBodyEditor.tsx` 工具栏与快捷键，`PostEditor.tsx` 和 `PostCard.tsx` 复用随想的 `cleanThoughtHtml`。保留纯文本供搜索和旧帖显示。 | community、renderer-home-features |
| 设备互通 | `main/sync/mobile-api.ts`、`main/sync/`、`shared/sync/`。原生工程在根目录 `mobile/` 下的 `android-assistant/`、`android-konbini/`、`ios-konbini/` | mobile-api、sync-pairing、sync-storage |
| Android 日程 | `mobile/android-assistant/app/src/main/java/com/personalassistant/mobile/data/` 的 Repository 与 EventSync 保存本机记录和待发送更改。桌面 `src/main/sync/mobile-api.ts` 比较原内容并调用 ScheduleService。 | EventSyncTest、mobile-api |
| Android 记录同步 | `src/shared/record-sync.ts` 定义协议。`MobileApi` 经 `record-bridge.ts` 到主窗口 `components/home/record-sync.ts`，原待办、随想与复盘保留各自存储。Android `TodayScreen` 通过 `PocketNotes` 展示，`data/PocketBook.kt` 合并增量，`ui/RecordEditor.kt` 管理富文本、附件和 AI 自查。 | renderer-record-sync.spec.ts、PocketBookTest、[功能与验收](docs/android.md) |
| Android 功能入口 | `ui/MobileTools.kt` 位于「我的」。`data/PhoneAi.kt` 直连用户配置的模型，`Repository.phoneChat` 和 `ProposalDialog` 负责建议与确认。 | PhoneAiTest |
| Android 资料同步 | `data/Library.kt` 合并可离线修改的目标、记忆与消息，`ui/LibraryPanel.kt` 显式导入和处理冲突，`src/main/sync/library.ts` 校验后调用原服务。 | LibraryTest、mobile-api |
| Android 监控和市场 | `ui/Station.kt` 通过配对 `POST /api/v1/tools` 到 `main/sync/mobile-tools.ts`，插件只在原桌面沙箱中运行。`ui/PluginRun.kt` 按类型组装授权输入、展示结果与逐条确认日程。`ui/WebWatch.kt` 在手机本地手动比对静态网页。 | mobile-api、WebWatchTest、PluginRunTest |
| Android 专注与社交 | `focus/FocusClock.kt`、`ui/FocusPanel.kt` 复用通知接收器。`ui/CommunityPanel.kt` 通过配对通道、`renderer/services/mobile-community.ts` 调用桌面好友和本地社群。 | FocusClockTest、desktop.spec |
| Android 看板与指南 | `ui/Appearance.kt` 保存首页顺序、隐藏项及配色，`ui/PageHelp.kt` 读取当前页面的实际控件位置。 | AppearanceTest、模拟器升级与重启 |

## 容易混淆的入口

- `renderer/components/home/home-layout.ts` 定义首页板块顺序与停靠，`renderer/home-layout.ts` 定义看板组件和预设。手动回顾本在 `renderer/components/home/review-book-storage.ts`，定时回顾由 `main/services/care-service.ts` 处理。
- 星云首页 `renderer/nebula/NebulaHome.tsx` 组装日程和卫星，`orbit-math.ts` 分轨、投影，`planet-expiry.ts` 分别计算可交互行星、标签、含余辉的画布列表及退场曲线，`planet-expiry-light.ts` 绘制弧光、星芒和切线星尘，`nebula-scene.ts` 同步画布与 DOM 标签。
- 专注页的事项匹配和三套场景目录在 `renderer/focus/scenes.ts`。经典和星云的静止人物与动态环境合在 `renderer/assets/focus/loops/{classic,nebula}/`，同名 WebM 与 WebP 海报由 `scene-videos.ts` 配对。原始空景按 1672×941 对齐，像素场景按 418×235 网格绘制。
- `FocusPage.tsx` 复用主进程计时，`FocusList` 打开待办、续做和日程列表，`TimerDisplay` 共用计时和浮窗。`focus/FocusDial.tsx` 绘制主题数字和进度环，`focus/FocusScenes.tsx` 管场景菜单、人物偏好和环境音。样式在 `styles/focus-mode.css` 与 `styles/focus-scenes.css`。
- `SceneBackdrop.tsx` 管视频、暂停、减弱动态和回退。两画室的片源帧率与 `videoRate` 同步调整，见 D9。关闭人物时，经典 studio、星云 study/studio/cafe 读取同目录 `-empty` 片源与海报。其他非像素空景用 `scene-effects.ts`。
- 像素由 `pixel-video.ts` 读取 `loops/pixel16/` 的透明人物视频与室内 `-finish` 收尾片，`pixel-scene.ts` 负责合成，`companion.ts` 与 `gesture.ts` 负责原始动作、过渡及回退。重制见 `scripts/render-focus-pixel.cjs`。验证见 `renderer-focus-page`、`-gesture`、`-companion`、`-pixel-video`、`-motion` 和 `tests/e2e/focus-scenes.spec.ts`。
- 启动与打包路径相对仓库根目录。批处理入口 → `scripts/launcher/launch.cjs`，媒体处理见 `scripts/media.py`。构建配置在 `electron.vite.config.ts` 与 `package.json`，编译到 `out/`，安装包到 `release/`。启动器测试搜 `launcher-`，桌面端到端测试见 `tests/e2e/`。

## 日程与待办辅助功能

- `renderer/context/ToolDialog.tsx` 在当前页打开独立窗口。好友列表提供邀约，主导航盾牌打开护盾设置，侧边栏与 `pages/FocusPage.tsx` 共用 `components/ShieldSwitch.tsx` 和 `stores/shield-store.ts`，周日程提供节奏缓冲和弹性标记，待办提供路线。隐私与来源在 `components/settings/DataSettings.tsx`。护盾与节奏规则在 `main/reminder/shield.ts`、`rhythm.ts`，改期复用 `ScheduleService.rescheduleBatch`。
- `renderer/context/TripPanel.tsx` 中的 `AmapControls.tsx` 由 `main/ipc/travel.ts` 接入 `main/services/amap-key.ts`，密文在 `userData/amap-key.enc`。地图请求和折线投影见 `main/services/walking-route.ts`，路线保存在 pa-routes-v1。
- `renderer/context/ContextNotice.tsx` 汇集待办、小行星及两周日程，`shared/context/travel.ts` 匹配路线，`errand-slots.ts` 排空档。`ErrandSuggestion.tsx` 供首页、星云和看板 `FreeTimeSuggestions.tsx` 使用，`main/ipc/travel.ts` 校验预约。日程与周视图用 errandIds 关联无路线待办，tripFor 只用于有目的日程的出发清单。
- `renderer/context/Weather.tsx` 从日程页配置城市，`stores/weather-store.ts` 负责刷新，主窗口展示询问。`main/web/web-service.ts` 管联网开关与 web-settings.json，`weather.ts` 解析 Open-Meteo 实况及按日预报。覆盖 `web-access` 和 `renderer-weather`。
- 沙盒见 `main/ai/provider-resolver.ts`、`privacy-sandbox.ts`、`shared/privacy.ts`，溯源在 `main/services/source-evidence.ts`、`renderer/components/SourceProof.tsx`。邀约在 `main/gather/` 与 `shared/gather.ts`，桥接从 `main/index.ts` 进入。联调见 `tests/e2e/context-assistant.spec.ts`。
