# 开发与协作指南

[返回首页](../README.md) · [源码启动器](#源码启动器) · [代码入口](#代码入口) · [项目配置](#项目配置) · [构建安装程序](#构建-windows-安装程序) · [验证与提交](#验证与提交) · [交接模板](#可复制的交接模板)

## 本地开发

桌面端主要在 Windows 10 / 11 上开发。按 [README 的源码开发说明](../README.md#从源码开发)准备 Node.js 22+ 和 npm 10+。在新检出的仓库根目录运行以下命令。`npm ci` 按 `package-lock.json` 安装依赖。

```powershell
node --version
npm --version
npm ci
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm run dev
```

如果这个目录已经通过 `.bat` 启动过，请在运行 `npm ci` 前用 `Get-Item node_modules | Select-Object LinkType, Target` 检查 `node_modules`。发现它指向 `%LOCALAPPDATA%\时屿数据\npm\node_modules` 或旧桌面目录下的依赖时，在现有目录复用依赖，用新 checkout 安装不同锁文件的依赖，避免覆盖其他版本共用的安装。

用独立资料启动桌面端时，在检出目录的独立 PowerShell 窗口中运行以下命令。需要验证退出后能否恢复数据时，在同一窗口重新运行 `npm run dev`，继续使用当前测试资料。

```powershell
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pa-dev-' + [guid]::NewGuid().ToString('N'))
$env:PA_USER_DATA = Join-Path $testRoot 'data'
$env:PA_SHARED_DIR = Join-Path $testRoot 'shared'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm run dev
```

`PA_USER_DATA` 指定 Electron 的资料目录，跳过旧资料迁入和位置配置，设置里禁用更改位置。`PA_SHARED_DIR` 指定运行环境和位置配置的根目录，Windows 默认为 `%LOCALAPPDATA%\时屿数据`。仅测试换位置时请在新进程设置独立的 `PA_SHARED_DIR`，让 `PA_USER_DATA` 保持未设置。`.bat` 启动器也使用共享目录来保存依赖、模型和启动状态。专门排查 `.bat` 时，用新的 checkout 配合仓库外的独立 `PA_SHARED_DIR`，避免和日常版本竞争共享启动状态。

## 源码启动器

根目录提供启动和桌面快捷方式两个入口。开发、生产和环境检查工具在 [scripts/launcher/](../scripts/launcher/) 下。

| 入口 | 用途 |
| --- | --- |
| [启动个人助理.bat](../启动个人助理.bat) | 自动选择启动模式，按需检查依赖和构建产物 |
| [桌面快捷方式.bat](../桌面快捷方式.bat) | 输入 `1` 创建、`2` 删除、`3` 查看状态，按回车确认 |
| [开发模式启动.bat](../scripts/launcher/开发模式启动.bat) | 用开发服务器启动，便于调试 |
| [生产模式启动.bat](../scripts/launcher/生产模式启动.bat) | 从构建结果启动桌面端 |
| [检查运行环境.bat](../scripts/launcher/检查运行环境.bat) | 查看 Node、依赖、离线组件和构建结果 |

三种启动模式共用 [launch.bat](../scripts/launcher/launch.bat)。默认通过 [隐藏启动脚本](../scripts/launcher/launch-hidden.vbs) 调用 [图形启动器](../scripts/launcher/run-gui-launch.ps1)。需要看终端输出时，在仓库根目录运行 `.\启动个人助理.bat --console`。两条路径最终都进入 [launch.cjs](../scripts/launcher/launch.cjs)。如果手动创建的快捷方式指向原来的开发、生产或环境检查脚本，请更新目标路径。

首次使用新版批处理时，启动器会复用旧桌面目录下的便携 Node、依赖与离线资源，切换当前检出的旧版 `node_modules` 联接。请完整退出旧版本，预留两份资料与环境的空间。旧目录保留，清理前核实其他检出的联接和旧版使用情况。直接运行 `npm run dev` 不执行启动器的依赖准备。位置文件 `profile-location.json` 由主进程维护，启动器只读取当前目录的界面偏好。

安装版从 `时屿.exe` 启动，应用问题可在当前资料目录的 `logs/app.log` 定位。排查源码启动器时才需要看 `.launcher/logs/launch-YYYYMMDD.log`。交接时摘录相关阶段和首个错误，先去掉路径里的个人信息、Token、Cookie 和私有内容。

## 项目配置

编辑器从根目录 [tsconfig.json](../tsconfig.json) 发现项目。日常类型检查用 `npm run typecheck`，它依次检查主进程、渲染端、共享解析代码与启动器。所有专项配置在 [config/](../config/)。

| 配置 | 负责的范围 |
| --- | --- |
| [base](../config/tsconfig.base.json) | 通用规则和 `@main`、`@renderer`、`@shared` 别名。Android 和 iOS 的 esbuild 命令也直接引用它 |
| [node](../config/tsconfig.node.json) | 主进程、预加载、共享代码、工具配置和非渲染端测试 |
| [web](../config/tsconfig.web.json) | React 界面、共享代码和 `renderer-*` 单元测试 |
| [mobile](../config/tsconfig.mobile.json) | 在浏览器类型环境中检查 `src/shared/`。Kotlin 和 Swift 由各自平台编译 |
| [launcher](../config/tsconfig.launcher.json) | 检查 `scripts/launcher/` 下的 CommonJS 脚本 |
| [test](../config/tsconfig.test.json) | `npm run test:node` 对非渲染端用例及相关源码做额外的 CommonJS 类型检查 |
| [web.build](../config/tsconfig.web.build.json) | 可选的渲染端 TypeScript 单独输出，目录为 `.web-build/` |

[Electron Vite](../electron.vite.config.ts)、[Vitest](../vitest.config.ts) 和 [Playwright](../playwright.config.ts) 保留在根目录，供各工具自动发现。`npm run build` 由 Electron Vite 生成 `out/`。修改路径别名时也要核对 Vite 与 Vitest 的 `resolve.alias`。

## 构建 Windows 安装程序

1. 在 Windows x64 的独立开发目录中安装 npm 依赖。构建机需要 Visual Studio 的 x64 C++ 可再发行运行库，默认在 `VC/Redist/MSVC/14.*/x64/Microsoft.VC*.CRT` 查找，也可用 `PA_VC_CRT` 指定该目录。
2. 准备[媒体清单](../scripts/launcher/media-spec.json)所列的嵌入式 Python 3.11 和语音文件。已有合格环境可直接设 `PA_MEDIA_SOURCE` 指向包含 `.media-env` 和 `models` 的父目录。新构建机可先设置绝对路径 `PA_SHARED_DIR`，在 PowerShell 中运行 `./scripts/launcher/bootstrap-media.ps1`。该脚本仅在构建机准备资源。
3. 运行 `npm run package -- --publish never`。构建钩子仅复制运行时白名单和清单内的模型，校验文件大小及哈希，在受限 PATH 下测试导入和 FFmpeg。校验失败时中止打包。离线组件来源见 [notices](../scripts/installer/notices/README.txt)。
4. 在没有同名快捷方式或已有安装的测试账户上，运行 `release/时屿 Setup <版本> x64.exe`。检查中文、空格路径、桌面选项、快捷方式目标和无控制台启动。设置 `PA_TEST_EXECUTABLE` 为安装后的 `时屿.exe` 绝对路径，运行 `npm run e2e -- tests/e2e/ai-connection.spec.ts --workers=1`，验证真实安装版使用隔离资料的切换流程。验证离线图片和语音后卸载，检查快捷方式、程序目录移除且用户资料保留。

## 代码入口

桌面端从 [主进程](../src/main/index.ts) 创建窗口并[装配服务](../src/main/app-context.ts)。界面从 [main.tsx](../src/renderer/main.tsx) 挂载 [App.tsx](../src/renderer/App.tsx)，由[导航状态](../src/renderer/stores/navigation-store.ts)选择[页面](../src/renderer/pages/)。主导航在 [Sidebar](../src/renderer/components/Sidebar.tsx)，工具和设置入口在 [MorePage](../src/renderer/pages/MorePage.tsx)。

需要跨进程改动时，从页面里的 `window.pa` 调用追到 [preload](../src/preload/index.ts)、[IPC 契约](../src/shared/ipc-contracts.ts)和[主进程处理器](../src/main/ipc/handlers.ts)。部分功能会在自己的主进程模块注册处理器。从 [`src/main/index.ts`](../src/main/index.ts) 可以追到注册点和应用生命周期。

| 任务 | 从这里开始 |
| --- | --- |
| 个人主页与完成记录 | [导航头像](../src/renderer/components/Sidebar.tsx)、[个人主页](../src/renderer/pages/ProfilePage.tsx)、[完成数据](../src/main/services/completions.ts)、[本地合并与三维展示](../src/renderer/profile/)、[像素世界](../src/renderer/profile/world/)、[成就星图](../src/renderer/profile/atlas/) |
| 首页、简约封面、待办和随想 | [HomePage](../src/renderer/pages/HomePage.tsx)、[ClassicHomeCover](../src/renderer/components/home/ClassicHomeCover.tsx)、[首页组件及布局](../src/renderer/components/home/)和[主题样式](../src/renderer/styles/) |
| 周日程和冲突 | [WeekPage](../src/renderer/pages/WeekPage.tsx)、[周视图组装](../src/main/services/week-view-assembler.ts)、[日程服务](../src/main/services/schedule-service.ts)、[共享时间工具](../src/shared/time-kit.ts) |
| 待办排期、天气和提醒 | [待办建议](../src/renderer/context/ErrandSuggestion.tsx)、[空档规则](../src/shared/context/errand-slots.ts)、[路线](../src/shared/context/travel.ts)、[天气查询](../src/main/web/weather.ts)、[天气提醒](../src/renderer/context/Weather.tsx)、[临时邀约](../src/main/gather/)、[护盾与节奏](../src/main/reminder/shield.ts)、[隐私与来源](../src/renderer/components/settings/DataSettings.tsx) |
| AI 对话和模型配置 | [对话编排](../src/main/services/conversation-orchestrator.ts)、[上下文装配](../src/main/services/context-assembler.ts)、[AI 配置及模型解析](../src/main/ai/)和[服务商实现](../src/main/providers/) |
| 监控站 | [四区概览](../src/renderer/pages/MonitorPage.tsx)、[本地检索](../src/renderer/pages/station-search.ts)、[订阅与公众号编辑](../src/renderer/components/StationSourceEditor.tsx)、[来源校验、保存与邮箱验证](../src/main/connectors/connector-service.ts) |
| 邮件监测 | [发件人、检索与 AI 开关](../src/renderer/components/EmailMonitor.tsx)、[只读收信与检索](../src/main/connectors/connector-service.ts)、[正文提取和摘要校验](../src/main/connectors/email-ai.ts)、[邮件整理指令](../src/main/providers/email-model.ts) |
| 网站监听 | [监控站网站面板](../src/renderer/components/WebsiteMonitor.tsx)、[调度和基线](../src/main/connectors/website-monitor.ts)、[隔离浏览器](../src/main/connectors/website-browser.ts)、[本地加密](../src/main/connectors/website-vault.ts) |
| 复盘和近期焦点 | [复盘日记书](../src/renderer/components/home/ReviewBook.tsx)、[AI 复盘服务](../src/main/services/daily-review.ts)、[近期焦点](../src/renderer/components/home/FocusCloud.tsx) |
| 专注模式、小浮窗和提醒 | [FocusPage](../src/renderer/pages/FocusPage.tsx)、[主进程专注计时](../src/main/focus-timer.ts)、[提醒调度和通知](../src/main/reminder/)、[提醒设置](../src/renderer/components/settings/NotifySettings.tsx) |
| 本地存储、同步和手机端 | [应用服务装配](../src/main/app-context.ts)、[桌面存储](../src/main/storage/)、[同步服务和 Mobile API](../src/main/sync/)、[移动端工程](../mobile/) |
| 设置与存储管理 | [设置分区](../src/renderer/components/settings/sections.ts)、[存储界面](../src/renderer/components/settings/StorageSettings.tsx)、[主进程操作](../src/main/ipc/storage.ts)、[启动前校验与迁移](../src/main/storage/profile-location.ts) |
| Android 与 iOS 主应用 | [MainActivity](../mobile/android-assistant/app/src/main/java/com/personalassistant/mobile/MainActivity.kt)、[ShiyuApp](../mobile/ios-assistant/Sources/ShiyuApp.swift)、[电脑与手机交换范围](mobile-sync-audit.md)、[iOS 构建说明](ios.md) |
| 安卓截图与通知排程 | [使用、权限和验证](android.md)、[识图和通知监听](../mobile/android-assistant/app/src/main/java/com/personalassistant/mobile/capture/)、[共享离线解析](../src/shared/parse/capture.ts)、[配对电脑解析](../src/main/sync/mobile-capture.ts) |
| Windows 启动和打包 | [安装向导](../installer/windows/setup.nsh)、[离线资源构建](../scripts/installer/)、[electron-vite 配置](../electron.vite.config.ts)、[打包配置](../package.json) |
| 星云启动、托盘小窗与悬浮球 | [星云模板](../src/shared/ui/nebula-splash.html)、[启动器](../scripts/launcher/lib/splash-nebula.cjs)、[小窗文档与交互](../src/main/mini/)、[窗口和拖放](../src/main/index.ts)。用 `npm test -- splash-theme desktop-window-lifecycle`，构建后用 `npm run e2e -- tests/e2e/desktop.spec.ts -g 三主题桌面小窗` 核对三主题和独立皮肤。 |

改 IPC 时同步接口类型、preload 方法和主进程参数校验，复用现有 Zod schema 和错误返回格式。日程、对话等主进程记录主要存于 `userData/data.json`，待办、随想、复盘和部分布局还使用渲染端 `localStorage`。改持久化字段、日期规则或存储键时，验证已有记录能打开、新记录能保存、重启后能恢复。检查不同窗口或入口是否读到同一份状态。

## 并行开发与交接

按[会话恢复规则](../AGENTS.md)读取[当前检查点](../PROGRESS.md)和[待办](../TODO.md)。每阶段结束或中断前按下方模板更新检查点，长期信息按入口指引分文件维护。

1. 开工先核对 `git status --short --branch` 和 `git rev-parse --short HEAD`。在任务里记下目标、可观察的验收条件、负责人或会话，以及预计会改的目录。接已有改动时，先读 diff 和交接记录，确认当前 HEAD 和未提交文件的位置。
2. 独立任务各用一个分支和 checkout。下面的例子从远端 `main` 创建一个独立 worktree。`origin` 对应上游时可直接用，个人 fork 的 checkout 先用 `git remote -v` 核对上游对应的远端名。Codex 中创建 worktree 时，也可用客户端为任务分配的目录。

   ```powershell
   git fetch origin
   git worktree add -b codex/fix-reminder '../personal-assistant-fix-reminder' origin/main
   ```

3. 多人会改同一文件时，先约定接口和整合顺序。例如提醒设置会同时涉及 UI、IPC 和通知逻辑，可以先定共享类型，再分头实现。由一位负责人整合并在合并后的版本上走一遍完整场景。已有同一任务分支的接手者继续使用该分支，保留前一位留下的有效改动。
4. 提交前看 `git diff` 和 `git diff --cached`，按文件暂存本任务改动。用小提交或草稿 PR 交接可审查的进度，记录具体验证命令和结果。未提交的改动要写明 checkout 路径，让同机接手者知道到哪里读取。跨设备交接时，把双方可访问的分支、提交或 PR 一并写入记录。

仓库附带 Windows Git 自动同步。启用后，定时任务可在 `main` 自动暂存、提交并推送改动，已安装的提交钩子也能在 `main` 提交后推送。多人协作时优先用任务分支。可在安装了该脚本的普通 checkout 里用 `npm run git:auto-status` 查看状态。任务交接和 PR 只需要脱敏的日志、截图和测试数据，真实资料留在本机。

### 可复制的交接模板

```markdown
任务目标和验收条件：<用户需要看到的结果，如何复现或验收>
工作位置：<分支、当前提交 SHA、checkout 路径或 PR 链接>
当前进度：<已完成的部分、未提交文件和所在位置>
关键改动与决定：<文件或入口、采用的方案和原因>
验证记录：<命令、结果；手动步骤和结果；尚未验证的场景及原因>
下一步或阻塞：<具体到可执行的下一步，或所缺的权限/信息>
```

把这份记录和相关文件一起给下一位开发者或模型。接手时先复核记录中的提交和验证结果，沿验收条件继续做。某项检查失败时，附上能重现的命令和实际错误，标明它是在修改前还是修改后出现的。

## 验证与提交

[`package.json`](../package.json)定义了可执行的命令。代码提交前运行 `npm run typecheck`、`npm test`、`npm run build`。修改范围明确时，可先跑相关单测，再跑完整检查。

| 命令 | 检查内容 |
| --- | --- |
| `npm run typecheck` | 主进程、渲染端、移动端使用的共享 TypeScript 和启动器脚本 |
| `npm test` | `tests/unit/` 和 `tests/integration/` 下的 Vitest 测试 |
| `npm test -- launcher-shared profile-location desktop-window-lifecycle` | 共享依赖、资料迁移、校验失败与启动。构建后用 `npm run e2e -- tests/e2e/storage-settings.spec.ts` 在临时资料下检查三主题、清缓存、取消及重启切换，选择器和资源管理器使用测试替身。 |
| `npm test -- offline ai-failure-text` | 不接入外部服务的日常解析与失败提示。实测 OCR、语音及 Electron 输入框见[离线测试](offline-ai.md)，使用合成输入和隔离目录。 |
| `npm run test:node` | 按 [测试配置](../config/tsconfig.test.json) 检查类型，再由 Vitest 运行该范围的用例，排除 `tests/unit/renderer-*.spec.ts` |
| `npm run test:watch` | 开发时按改动重新运行 Vitest 用例 |
| `npm run test:cov` | 使用 Vitest V8 生成终端和 `coverage/` 报告，统计范围与行覆盖率阈值见 `vitest.config.ts` |
| `npm test -- tests/integration/reminder.spec.ts` | 定向运行提醒集成测试，路径可换成相关测试 |
| `npm test -- ai-connection ai-config-service ai-config-store ai-draft` | 走真实服务商请求构造、模拟 HTTP 响应，检查授权头、返回解析、密钥隔离、保存及切换，无需真实账号 |
| `npm run e2e -- tests/e2e/ai-connection.spec.ts` | 构建后用独立 Electron 资料测试三主题、配置、模型选择、重启和对话。网络响应在主进程模拟，不代表厂商账户已实测 |
| `npm run build` | 构建 `out/` 下的主进程、preload、渲染端产物 |
| `npm run e2e -- tests/e2e/desktop.spec.ts` | 先运行 `npm run build`，再在可运行 Electron 的桌面环境执行这个命令 |
| `npm test -- achievements profile-art profile-world profile-atlas` | 完成状态与时间、记录去重、三维生成、跨日分层、像素世界的单条映射与分岛、星图分类。构建后运行 `npm run e2e -- tests/e2e/profile.spec.ts` 检查头像、点选、回放、剖切、四季天气、主题切换和重启恢复 |
| `npm run package` | 变更影响 Windows 安装包时验证，产物位于 `release/` |

页面改动应从用户实际使用的入口复现，例如在简约模式点击封面卡片、切换面板并滚动，顺带检查小窗口和空数据状态。定时器和提醒改动应检查触发时间、重复提醒、关闭与恢复，以及受影响的应用内和系统通知。AI 逻辑优先复用 [`tests/helpers/`](../tests/helpers/) 的测试替身和数据，再记录真实模型调用是否实测。启动器改动用实际 `.bat` 和日志验证。

日程辅助功能定向验证可运行 `npm test -- context-travel renderer-context web-access renderer-weather privacy-sandbox gather shield`。构建后运行 `npm run e2e -- tests/e2e/context-assistant.spec.ts`，使用独立资料、模拟天气、高德测试响应、手填路线和本机回环邀请，不需要真实密钥或对外发消息。可选的 `PA_TEST_SCREENSHOTS` 指向仓库外的截图目录。地图、个人日历订阅和好友投递的真实联网结果需单独核对。

提交前复核变更，避免暂存 `.launcher/`、`.app-data/`、`out/`、凭据、真实对话与资料、生成的安装包。改变启动方式、模块入口或协作过程时，把本文和相关 README 段落随改动一起更新。

监控站用 `npm test -- station-search monitor-station connectors weread website privacy-sandbox`。构建后运行 `npm run e2e -- tests/e2e/monitor-station.spec.ts tests/e2e/desktop.spec.ts -g 监控站 --trace=off`，检查三主题、宽窄窗口、搜索、编辑和原有监控流程。可设置 `PA_TEST_SCREENSHOTS` 到仓库外的截图目录。

网站监听另在 Windows 上运行 `npm run e2e -- tests/e2e/website-monitor.spec.ts`，测试在独立内存会话里提供模拟校园站点，临时隔离应用资料与本地加密目录。助手 AI 用测试配置切换文字模型，在 Electron 的 `net.fetch` 拦截模拟服务请求，核对发送内容及重复检查次数。禁止用真实会话录制跟踪文件或提交登录资料。验证实际站点时请由本人手动完成认证，检查记录仅写结果。
