# 模块导航

桌面端使用 Electron 33、React 18、Zustand、严格模式 TypeScript 和 electron-vite。下表源码路径相对 `src/`，测试列为 `tests/unit/` 或 `tests/integration/` 下的文件名关键词。先查一行，改到共享接口时再沿调用链展开。

## 工程入口

[根配置](tsconfig.json) 引用 [config/](config/) 下的主进程、渲染端和启动器项目。`config/tsconfig.base.json` 定义共享别名，Android Gradle 与 iOS 工作流都用它打包 `shared/parse/capture.ts`。命令与验证范围见[开发指南](docs/development.md)。

## 移动互通核查

[两端功能与同步范围](docs/mobile-sync-audit.md) 按手机操作、电脑响应和保存位置列出验收场景。跨网请求由 `main/sync/runtime.ts` 转给 `MobileApi.dispatch`。原生端实际取用字段见安卓 `MainViewModel.kt` 和 iOS `ShiyuStore.swift` 的 `syncFromDesktop`。区分旧版记录交换模块和当前四栏应用。

## 大赛材料

[初赛材料索引](materials/README.md) 含作品简介、文档和测试范围。[团队准备清单](docs/contest-preparation.md) 单列报名、演示和复测步骤。01–06 为可编辑 Word，阅读版按同名放在 `materials/PDF/`。07 仅预填队名，签章资料留在版本库外。计时脚本 `materials/benchmark.ts` 仅测本地解析与冲突重算。

## 独立学习陪伴片

仓库根目录 `StudyRoom/`。原画和提示在 `art/`，`src/studio.py` 统一取景与坐标，`src/stage.py` 拆分室内、桌椅、窗帘、裙摆到 `assets/`，静帧见 `review/layout.png`。工程不依赖桌面端。

翻书测试独立入口在 `StudyRoom/src/turn/`。`space.py` 以原场景像素标定三维坐标和镜头，`anatomy.pose(f)` 从指端约束解算肩带、肘腕及五指并输出接触点，`sheet.py` 求纸面弯曲、指腹接触和放手后的重力回落，`check.py` 逐帧验骨长、转角、指节间距和书页。

## 运行路径

- 星云启动共用 `shared/ui/nebula-splash.html`，入口是 `shared/ui/splash-html.ts` 和仓库根的 `scripts/launcher/lib/splash-nebula.cjs`。环境未就绪时由 `scripts/launcher/run-gui-launch.ps1` 加载同目录 `nebula-splash.xaml`，二者共用 `shared/ui/scenes/planet.jpg`。
- 普通桌面小窗和侧边球由 `main/mini/mini-window.ts` 组装 `mini.css` 与 `mini.js`，素材在 `shared/ui/scenes/`，像素数字与专注页共用 `shared/ui/pixel-digits.ts`。原生拖放、窗口形状和主题通知仍在 `main/index.ts`。
- 简约暖纸的装饰在 `renderer/styles/classic-clouds.css`，使用 `renderer/assets/dunhuang-{cloud,gold}.webp`。首页结构和响应式布局见 `components/home/ClassicHomeCover.tsx` 与 `styles/classic-home-cover.css`（相对 renderer）。
- 产品显示名在 `shared/message-catalog.ts` 的 `UI_TEXT.appName`，供主进程、导航、启动界面、桌面识别和配对提示复用。批处理启动器由 `scripts/launcher/lib/messages.cjs` 读取 `package.json` 的 `build.productName`。静态入口见 `renderer/index.html`、`scripts/launcher/run-gui-launch.ps1` 和安卓 `res/values/strings.xml`。
- `main/index.ts` 管理进程、窗口、托盘和全局快捷键。`main/app-context.ts` 的 `createAppContext` 装配数据仓库、服务、模型和调度器。
- `renderer/main.tsx` 加载样式并启动 React，`renderer/App.tsx`、`renderer/stores/navigation-store.ts` 负责界面与导航。页面在 `renderer/pages/`，状态在 `renderer/stores/`。「更多」入口见 `pages/MorePage.tsx`，工具和设置共用 `components/MorePageTitle.tsx`，教程目录、章节跳转和退出后的导航恢复在 `components/onboarding/OnboardingTour.tsx`，步骤在 `onboarding-steps.ts`，首次提示标记在 `stores/onboarding-store.ts`。
- 右上角使用指南由 `renderer/components/PageHelp.tsx` 展示，`page-guides.ts` 按页面、设置分区和工具维护内容，`guide-locations.ts` 将可见模块关联到引导，`onboarding/Spotlight.tsx` 与新手教程共用高亮和卡片布局，样式见 `styles/page-help.css` 和 `styles/onboarding.css`。常规入口在 Sidebar，专注、工具和独立弹窗使用各自的标题栏。
- 工作区在 `renderer/App.tsx`，专注和计时浮窗在 `renderer/pages/FocusPage.tsx` 捕获指针按下和键盘激活。图标结构见 `renderer/components/Icon.tsx` 与 `renderer/focus/FocusDial.tsx`，按 `data-icon` 在 `renderer/components/button-motion.ts` 驱动 SVG 部件。回归见 `tests/unit/renderer-button-motion.spec.ts`、`tests/e2e/desktop.spec.ts`。
- 桌面字体从 `renderer/components/settings/FontSettings.tsx` 选择，`renderer/stores/preferences-store.ts` 恢复并同步。字族和预设标识在 `shared/ui/font-presets.css` 与同名 TS 模块，主进程小窗复用同一份样式。回归见 `tests/e2e/font-presets.spec.ts`。
- 页面或 store → `window.pa` → `preload/index.ts` → `main/ipc/handlers.ts` 或专用注册点 → 服务与存储。先查 `shared/ipc-contracts.ts` 的通道和类型，再查对应两端。共享数据校验见 `shared/schemas.ts` 与各领域的 Zod 定义。

## 按任务定位

个人成就的 `profile/world/PixelWorld.tsx` 管理像素世界回放和气候，`world.ts` 按记录生成地形和生物，`scene.ts` 负责画布与点选，`landscape.ts`、`terrain.ts`、`animals.ts` 分别绘制底景、地形和动物。样式见 `styles/profile-world.css`，测试见 `tests/unit/profile-world.spec.ts`。

`renderer/components/Sidebar.tsx` 的头像进入 `pages/ProfilePage.tsx`，四个成就视图的演示入口和个人状态隔离在该页面，示例完成记录和进行中目标来自 `profile/collection.ts` 的 `previewCollection()`。资料编辑和完成记录在 `profile/ProfileDialog.tsx`。统计和记录列表共用 `profile/KindGlyph.tsx`，由页面按作品主题和材质配色定义图案。`profile/collection.ts` 通过 preload 的 `app.completions()` 从 `main/services/completions.ts` 读取已完成日程、管家待办和目标，`profile/achievements.ts` 合并本地待办、星云小事、独立专注步骤和习惯历史。`profile/Exhibit.tsx` 管理时间轴和交互，`mesh.ts` 定义网格和曲面法线，`morph.ts` 通过 `formationAt`、`streamAge` 控制银核与液滴，通过 `blendPose` 在实体、解剖、时间布局间插值，`strata.ts` 管理地层、动态剖面和视角过渡。`renderer.ts`、`shape.vert`、`material.frag` 负责渲染与点选。样式见 `styles/profile*.css`。测试见 `tests/integration/achievements.spec.ts`、`tests/unit/profile-art.spec.ts` 和 `tests/e2e/profile.spec.ts`。

星云成就页的 `profile/atlas/atlas.ts` 按已评定记录与 `readOpenGoals` 返回的进度建立星图，见 AT 星图。`StarAtlas.tsx` 管理时间轴、点选和图鉴，`scene.ts` 负责轨道与动画，`bodies.ts`、`light.ts` 生成天体和深空背景。样式见 `styles/profile-atlas.css`。测试入口 `tests/unit/profile-atlas.spec.ts`。

| 模块 | 首选入口 | 测试关键词 |
| --- | --- | --- |
| 交付自查与截止提示 | `renderer/components/home/AssignmentTodos.tsx`、`DeliveryCheck.tsx`、`delivery-check-data.ts`、`renderer/App.tsx`。`shared/delivery-notes.ts` 过滤无关摘录。`home:deliveries` 接收要求原文或查漏请求，`main/providers/delivery-model.ts` 核实要求和提交稿引文 | renderer-home-features、home-focus-graph、desktop |
| 专注接续、步骤复盘 | `renderer/pages/FocusReview.tsx`、`renderer/focus-progress.ts`、`renderer/components/home/ReviewBook.tsx` | focus-progress、renderer-focus-page |
| 首页、看板、风格、引导 | `renderer/pages/HomePage.tsx`、`renderer/components/home/`、`renderer/pages/BoardPage.tsx`、`renderer/components/onboarding/`、`renderer/pixel/`、`renderer/nebula/`、`renderer/styles/` | renderer-home-features、home-layout、home-focus-graph、pixel-sky、nebula-orbit |
| 对话、录入、模型 | `renderer/pages/AgentPage.tsx`、`renderer/components/ActionPanel.tsx` 与 `renderer/stores/agent-store.ts` → `main/services/conversation-orchestrator.ts`、`parse-orchestrator.ts` → `main/ai/provider-resolver.ts` 与 `local-understanding.ts`、`main/providers/`、`main/web/`。离线规则见 `shared/parse/local-parser.ts`，通知字段与图片问答见同目录 `notification.ts`、`image.ts`，草案与凭证见 `main/concierge/inbox.ts`、`main/services/source-evidence.ts`，时间解析和对话标签见 `shared/time-kit.ts` | conversation、local-parser、ai-access-config、web-access、renderer-stores、desktop |
| AI 连接设置 | `renderer/components/ai-settings/AiSettingsDialog.tsx`、`ConnectionForm.tsx`、`ModelField.tsx` 和 `stores/ai-settings-store.ts` 共用 `shared/ai/` 的目录、草稿和校验。IPC → `main/ai/config-service.ts`、`connection-test.ts` 和 `provider-resolver.ts`。文字与视觉共用 `main/providers/model-chat.ts`，语音由 `asr-provider.ts` 分发。 | ai-config-service、ai-connection、ai-draft、doubao-media-providers、`tests/e2e/ai-connection.spec.ts` |
| 离线日常问答 | `shared/parse/calendar.ts` 识别本地日历查询、时段与空档，`daily-answer.ts` 处理确定性日期与计算，`main/services/parse-orchestrator.ts` 按查询读取完整日程。 | `offline-daily`、`offline-variants`、`offline-spoken`、`offline-conversation`、`context` |
| 安卓截图及通知 | `src/shared/parse/candidates.ts` 与 `capture.ts` 共用电脑时间归一化及文字/截图规则，安卓 Gradle 的 `bundleCapture` 打入本地 JS。手机 `capture/CaptureAssistant.kt` 通过已有的配对 RPC 调 `main/sync/mobile-capture.ts` 的只读 `/api/v1/agent/capture`。`ui/ScreenshotWatchCard.kt` 配置前台服务 `capture/ScreenshotWatchService.kt` 与无卡片纯小黑洞悬浮窗（支持常驻边缘拖拽、跨应用拖入文字/图片、点按经 `capture/BlackHoleBridgeActivity.kt` 读剪贴板、系统选区 `ACTION_PROCESS_TEXT` 及新截图自动浮出）。`MainActivity.kt` 系统分享（图/文）与 `ui/TodayScreen.kt` 选图共用 `ui/ScreenshotScreen.kt` 的无卡片 `BlackHoleDrop` 和 `HorizonScene.kt`（`BlackHoleOrb` / 真 RGBA 透明贴图源 `art/render-horizon.cjs`）。识图与文本解析走 `capture/CaptureController.kt` 和 `ScreenshotReader.kt`。监控站入口 `ui/ChatMonitor.kt`，`capture/ChatNotificationService.kt` → `MessageRules.kt` → `CaptureBook.kt`，经 LocalStore 独立键合并至星云与周日程。 | mobile-capture、mobile-api、offline-image、CaptureTest、CaptureDeviceTest |
| iOS 原生端（时屿） | `mobile/ios-assistant/`（XcodeGen `project.yml` + `.github/workflows/build-shiyu-ios-ipa.yml`，说明见 [docs/ios.md](docs/ios.md)）。`Shared/` 由主应用与扩展共用：`Models.swift`、`LocalStore.swift`、`AppTheme.swift`、`CaptureEngine.swift`（Apple `Vision` 离线中英 OCR + `JavaScriptCore` 运行打包自 `src/shared/parse/capture.ts` 的 `capture.js`）、`HorizonBlackHoleView.swift`（纯透明 RGBA `BlackHoleOrbView` 与无卡片 `BlackHoleDropView`）。`ShareExtension/ShareViewController.swift` 提供透明无卡片「分享 → 时屿黑洞」扩展；`Sources/ShiyuShortcuts.swift` 提供 `AppIntents`；`Sources/Net/` 实现与桌面/安卓一致的 `WanCrypto.swift`、`MqttWsCodec.swift`、`WanRelayClient.swift` 与 `MonitorNetworkClient.swift`；四栏界面在 `Sources/UI/`。 | ShiyuCoreTests（GitHub Actions `macos-latest`） |
| 本地图片与语音 | `main/providers/local-media.ts` 通过 `scripts/media.py` 执行 PP-OCRv4 和 SenseVoiceSmall，资源清单在 `scripts/launcher/media-spec.json`。图片原文与提问在 `parse-orchestrator.ts` 分离，候选与收集箱共用 `shared/parse/image.ts` 的正文筛选。 | `tests/offline/`、`tests/python/test_media*`、`offline-image`、`offline-conversation` |
| 日程、冲突、周视图、提醒 | `renderer/components/WeekFeedback.tsx`、`main/services/schedule-service.ts`、`week-view-assembler.ts`、`shared/schedule-conflicts.ts`、`shared/time-kit.ts`、`main/reminder/` | schedule、reminder、week-view |
| 目标 | `renderer/pages/GoalsPage.tsx`、`renderer/components/GoalComposer.tsx`、`renderer/stores/goal-store.ts` → `main/services/goal-service.ts`、`goal-runner.ts` → `main/providers/goal-model.ts`。对话入口在 `conversation-orchestrator.ts`，定时逻辑在 `main/goal/`，进度与恢复见 `shared/goals/plan.ts`、`shared/storage/normalize.ts` | goal-plan、goal-runner、goal-schedule、goals、`tests/e2e/goal-plan.spec.ts` |
| 应用记忆、回顾 | `main/services/` 下的 `memory-learner.ts`、`memory-service.ts`、`conversation-summary-service.ts`、`context-assembler.ts`、`daily-review.ts`。定时逻辑在 `main/care/` | memory、context、care、daily-review |
| 专注与浮窗 | `renderer/pages/FocusPage.tsx`、`shared/focus-timer.ts`、`main/focus-timer.ts`，窗口生命周期见 `main/index.ts`。场景匹配、画布、像素角色和环境声见 `renderer/focus/`，本地插画在 `renderer/assets/focus/` | focus-timer、renderer-focus、desktop-window-lifecycle |
| 监控站 | `renderer/pages/MonitorPage.tsx`、`monitor-page.css`（四区与主题）、`station-search.ts`（本地检索）、`renderer/components/StationControls.tsx`（分类、搜索、添加、来源操作和二次确认）、`EmailConnectForm.tsx`（与消息接入共用）、`shared/monitor-source.ts`、`shared/connectors.ts`、`main/connectors/connector-service.ts`（监控站调度、IMAP 邮件摘要、账号、订阅和未读）、`renderer/components/settings/NotifySettings.tsx`、`main/reminder/notifier.ts`、`weread.ts`（全称匹配与查询）、`weread-session.ts`（本机加密登录） | weread、monitor-station、feed-parse、connectors、notifier、desktop |
| GitHub 查询 | `shared/monitor-source.ts` 识别仓库事件，`main/connectors/connector-service.ts` 的 fetchFeedPage 读取数据，`main/index.ts` 经 `main/app-context.ts` 注入 githubFetch。 | D16、monitor-station、desktop |
| 监控来源编辑 | `renderer/components/StationSourceEditor.tsx`（GitHub、RSS 和公众号）、`EmailMonitor.tsx`（邮件）经 `connectors.editSource` 到 `connector-service.ts`。参数约束见 `shared/connectors.ts` 的 stationSourceEdit。网站独立。 | MON、station-search、monitor-station、connectors |
| 邮件 | 概览和单类共用 `renderer/components/EmailMonitor.tsx` 与 `renderer/pages/monitor-page.css`。`shared/connectors.ts` 定义发件人、检索、结构化摘要。`app-context.ts` 连接当前文字模型，`main/connectors/connector-service.ts` 处理 UID、独立检索及摘要队列，`email-ai.ts` 读取正文并脱敏，`main/providers/email-model.ts` 定义任务。 | MAIL、renderer-email、connectors、station-search |
| 网站监听 | `renderer/components/WebsiteMonitor.tsx`、`shared/website.ts`、`connectors.website`、`main/connectors/website-monitor.ts`（来源、主题、旧记录兼容与调度）、`website-notices.ts`（主题匹配、正文和合并通知）、`website-ai.ts`（脱敏、标题筛选和摘要，经 `app-context.ts` 取当前文字连接，提示与结构见 `main/providers/website-model.ts`）、`website-browser.ts`（独立浏览器与文档）、`website-vault.ts`（按用户和资料隔离）、`website-dom.ts` 与 `website-rules.ts`（页面与地址检查） | website-security、website-monitor、station-search |
| 监控插件 | `shared/monitor-plugin.ts`（格式）、`main/connectors/monitor-plugin.ts`（请求与校验）、`monitor-worker.js`（QuickJS，electron.vite.config.ts 独立入口）、`renderer/pages/MonitorPluginImport.tsx` 直接使用 [开发文档](docs/monitor-plugin.md) 和 [示例](examples/typescript.monitor.js)。[老番茄视频插件](examples/bilibili-laofanqie.monitor.js) 单独导入 | monitor-plugin、bilibili-laofanqie、public-fetch、desktop |
| 插件市场 | `shared/plugins.ts` 八类协议、`main/connectors/extensions.ts` 编译和执行。`connector-service.ts` 统一安装、启停、导出和待确认日程，沿用监控 worker 与本地存储。`renderer/pages/PluginsPage.tsx` 读取 [开发资料](docs/plugins/README.md)、examples 和社群附件，复用 MonitorPluginImport 与 `renderer/plugin-files.ts`。`renderer/components/PluginTools.tsx` 接入日程、对话、交付、监控与首页，`renderer/stores/plugin-store.ts` 同步启用状态和主题。 | D21、plugins、desktop、community |
| 桌面监听 | `main/monitor/monitor-service.ts` → `shared/monitor/file-list.ts`、`rules.ts` 过滤去重 → `main/monitor/assistant-review.ts` 经当前文字通道和 `providers/monitor-model.ts` 复核 → 管家与日程。`MonitorViewDto` → `VisionSettings.tsx` 显示模型、开关及疑似文件误报，`EventDetail.tsx` 核对旧项。 | monitor、monitor-autoschedule、monitor-rules、monitor-screen-text、renderer-monitor、desktop |
| 灵感、管家、接入 | `main/mind/`、`main/proactive/`、`main/concierge/`、`main/connectors/` | mind、proactive-pacing、concierge、connectors |
| 好友、社群 | `main/social/runtime.ts`、`shared/social.ts`、`renderer/pages/FriendsPage.tsx`、`CommunityPage.tsx`、`renderer/stores/forum-store.ts`。好友协议见 [说明](docs/social.md) | social、renderer-community-config、renderer-forum-service |
| 社群插件分享 | `shared/forum.ts` 校验帖子，`renderer/components/forum/PostEditor.tsx` 选择文件或已安装插件，`PluginAttachment.tsx` 预览、保存及复用 `MonitorPluginImport.tsx`。导出与语法校验见 D20。 | renderer-forum-service、monitor-plugin、community |
| 社群正文 | `renderer/components/forum/PostBodyEditor.tsx` 工具栏与快捷键，`PostEditor.tsx` 和 `PostCard.tsx` 复用随想的 `cleanThoughtHtml`。保留纯文本供搜索和旧帖显示。 | community、renderer-home-features |
| 设备互通 | `main/sync/mobile-api.ts`（含 `/api/v1/monitor/*`）、`main/sync/`（含跨网端到端加密 `wan-crypto.ts`、`wan-mqtt.ts`、`wan-relay.ts`）、`shared/sync/`（含 `wan-protocol.ts`）、`renderer/components/settings/DeviceSyncSettings.tsx` 与原生安卓工程 `mobile/android-assistant/`（底部四栏入口在 `ui/MainApp.kt`，设置/字体/清数据见 `ui/SettingsScreen.kt`、`ui/theme/Theme.kt`、`model/AppAppearance.kt`、`data/LocalStore.kt`、`LocalStoreCodec.kt`，监控站见 `ui/MonitorScreen.kt`、`domain/MonitorFeedParser.kt`、`net/MonitorNetworkClient.kt`、`model/MonitorModels.kt`） | mobile-api、sync-pairing、sync-storage、wan-crypto-mqtt、wan-relay、LocalStoreCodecTest、MonitorFeedParserTest |
| 离线记录内部模块 | `shared/record-sync.ts` 定义记录交换格式，`main/sync/record-bridge.ts` 经 preload 的 `sync.onRecords` 交换消息。`renderer/components/home/record-sync.ts` 处理首页记录，`main/sync/library.ts` 处理目标、记忆与消息，网络边界见 D23。 | record-sync、renderer-record-sync |

## 容易混淆的入口

- `renderer/components/home/home-layout.ts` 定义首页板块顺序与停靠，`renderer/home-layout.ts` 定义看板组件和预设。手动回顾本在 `renderer/components/home/review-book-storage.ts`，定时回顾由 `main/services/care-service.ts` 处理。
- 星云首页 `renderer/nebula/NebulaHome.tsx` 组装日程和卫星，`orbit-math.ts` 分轨、投影，`planet-expiry.ts` 分别计算可交互行星、标签、含余辉的画布列表及退场曲线，`planet-expiry-light.ts` 绘制弧光、星芒和切线星尘，`nebula-scene.ts` 同步画布与 DOM 标签。
- 专注页的事项匹配和三套场景目录在 `renderer/focus/scenes.ts`。经典和星云的静止人物与动态环境合在 `renderer/assets/focus/loops/{classic,nebula}/`，同名 WebM 与 WebP 海报由 `scene-videos.ts` 配对。原始空景按 1672×941 对齐，像素场景按 418×235 网格绘制。
- `FocusPage.tsx` 复用主进程计时，`FocusList` 打开待办、续做和日程列表，`TimerDisplay` 共用计时和浮窗。`focus/FocusDial.tsx` 绘制主题数字和进度环，`focus/FocusScenes.tsx` 管场景菜单、人物偏好和环境音。样式在 `styles/focus-mode.css` 与 `styles/focus-scenes.css`。
- `SceneBackdrop.tsx` 管视频、暂停、减弱动态和回退。两画室的片源帧率与 `videoRate` 同步调整，见 D9。关闭人物时，经典 studio、星云 study/studio/cafe 读取同目录 `-empty` 片源与海报。其他非像素空景用 `scene-effects.ts`。
- 像素由 `pixel-video.ts` 读取 `loops/pixel16/` 的透明人物视频与室内 `-finish` 收尾片，`pixel-scene.ts` 负责合成，`companion.ts` 与 `gesture.ts` 负责原始动作、过渡及回退。重制见 `scripts/render-focus-pixel.cjs`。验证见 `renderer-focus-page`、`-gesture`、`-companion`、`-pixel-video`、`-motion` 和 `tests/e2e/focus-scenes.spec.ts`。
- Windows 安装版由桌面或开始菜单直接打开 `时屿.exe`。`src/main/index.ts` 取得单实例锁，`shared-storage.ts` 定义本机根目录，`storage/profile-location.ts` 在会话打开前选取、校验及迁移资料。`renderer/components/settings/StorageSettings.tsx` 通过 `ipc/storage.ts` 查询用量、清理网页缓存及安排迁移。`providers/local-media.ts` 调用 `resources/scripts/media.py` 和 `resources/offline/`，见决定 WIN-3。源码启动由根目录 `启动个人助理.bat` 进入 `scripts/launcher/launch.bat`，开发、生产及环境检查工具在同一子目录。根目录 `桌面快捷方式.bat` 调用 `scripts/launcher/shortcut.cjs` 打开管理菜单。
- 构建从 `electron.vite.config.ts`、`package.json` 进入，编译到 `out/`，`scripts/installer/after-pack.cjs` 与 `stage-media.py` 校验内置组件，`installer/windows/setup.nsh` 定制向导，输出到 `release/`。安装版验证入口为 `tests/e2e/ai-connection.spec.ts`、`offline-media.spec.ts` 和 `PA_TEST_EXECUTABLE`，见[开发指南](docs/development.md#构建-windows-安装程序)。

## 日程与待办辅助功能

- `renderer/components/TaskMergeSuggestions.tsx` 从 `agent.taskSources` 读取管家接收的材料，结合本地随想交给 `shared/task-merge.ts` 匹配。确认后通过 `components/home/assignment-storage.ts` 写入待办。同一 `TaskSources` 组件展示预览与已合并待办的来源。
- 对话的短时待办推荐由 `renderer/stores/agent-store.ts` 读取待办与专注检查点，`shared/context/quick-task.ts` 筛选，主进程从正常提交入口返回本机建议。
- `renderer/components/home/DeliveryCheck.tsx` 打开时加载 `ReportFeedback.tsx` 的个人检查项。反馈按报告类型保存在 `report-feedback.ts`，核对状态存于当前待办。

- 对话的冲突排期从 `main/services/conversation-orchestrator.ts` 进入，桌面确认卡在 `renderer/components/ActionPanel.tsx`。`main/services/conflict-slots.ts` 计算空档，`schedule-service.ts` 同步写入日程和提醒。
- `renderer/context/ToolDialog.tsx` 在当前页打开独立窗口。好友列表提供邀约，主导航盾牌打开护盾设置，侧边栏与 `pages/FocusPage.tsx` 共用 `components/ShieldSwitch.tsx` 和 `stores/shield-store.ts`，周日程提供节奏缓冲和弹性标记，待办提供路线。隐私与来源在 `components/settings/DataSettings.tsx`。护盾与节奏规则在 `main/reminder/shield.ts`、`rhythm.ts`，改期复用 `ScheduleService.rescheduleBatch`。
- `renderer/context/TripPanel.tsx` 中的 `AmapControls.tsx` 由 `main/ipc/travel.ts` 接入 `main/services/amap-key.ts`，密文在 `userData/amap-key.enc`。地图请求和折线投影见 `main/services/walking-route.ts`，路线保存在 pa-routes-v1。
- `renderer/context/ContextNotice.tsx` 汇集待办、小行星及两周日程，`shared/context/travel.ts` 匹配路线，`errand-slots.ts` 排空档。`ErrandSuggestion.tsx` 供首页、星云和看板 `FreeTimeSuggestions.tsx` 使用，`main/ipc/travel.ts` 校验预约。日程与周视图用 errandIds 关联无路线待办，tripFor 只用于有目的日程的出发清单。
- `renderer/context/Weather.tsx` 从日程页配置城市，`stores/weather-store.ts` 负责刷新，主窗口展示询问。`main/web/web-service.ts` 管联网开关与 web-settings.json，`weather.ts` 解析 Open-Meteo 实况及按日预报。覆盖 `web-access` 和 `renderer-weather`。
- 沙盒见 `main/ai/provider-resolver.ts`、`privacy-sandbox.ts`、`shared/privacy.ts`，溯源在 `main/services/source-evidence.ts`、`renderer/components/SourceProof.tsx`。邀约在 `main/gather/` 与 `shared/gather.ts`，桥接从 `main/index.ts` 进入。联调见 `tests/e2e/context-assistant.spec.ts`。
