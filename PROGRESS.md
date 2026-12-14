# 开发进度

## 最新检查点

- 2026-12-14 18:31 北京时间 · 移出移动端工程。personal-assistant-main / main / 2a58017（保留并行邮件、桌面误报、网站主题改动）。已将 `mobile/`（`android-assistant/`、`android-konbini/`、`ios-konbini/`、`android-konbini.zip`）与 `.github/workflows/build-konbini-ipa.yml` 移至桌面 `personal-assistant-mobile/`，并同步更新工作流内路径与 ARCHITECTURE.md；桌面端 `src/main/sync/`、`src/shared/sync/`、`tsconfig.mobile.json` 与 `tests/integration/mobile-api.spec.ts` 原样保留。未手动提交推送。

- 2026-12-14 18:42 北京时间 · 邮件监测完成，范围见 MAIL、MAIL-AI 和架构「邮件」。personal-assistant-main / main / aadd5bf（从 7168cbb 开始，保留并行网站、SCAN、移动端迁出）。自动提交含主功能与测试。工作树还有 app-context、connector-service、email-ai、EmailMonitor、StationControls、WebsiteMonitor、monitor-page.css、renderer-email 与交接文档，已修复关闭 AI 后的队列和状态，未手动提交推送。npm run typecheck、npm run build、diff --check 通过。npm test -- --no-cache --maxWorkers=4 --minWorkers=1 中相关 78 项全过，共 1228 过，16 失败与 685a64c 对照的五个文件逐项一致。隔离 Chromium 中三主题两宽度的 24 个视图无横向溢出，四个桌面用例因 Electron 启动失败未进入页面。临时日志 %USERPROFILE%/AppData/Local/Temp/pa-mail-7168cbb/{all1,type5,build2,render4,desktop2}.txt。未用真实邮箱或在线模型，无在途，剩余联调见 MAIL-1。
- 2026-12-14 18:35 北京时间 · 桌面误报 SCAN-1–4 完成，见 SCAN 和架构「桌面监听」。personal-assistant-main / main / 2a58017（起点 685a64c，保留并行网站、邮件、移动端迁出）。过滤、历史核对已在自动提交中，模型复核、开关、置信度和测试仍在工作树，复用 connectors/monitor-excerpt。npm run typecheck、tsc -p tsconfig.node.json --noEmit、npm run build、diff --check 和七文件 75 项通过。模拟文字框经 scripts/media.py 排版两例通过。npm test -- --no-cache --maxWorkers=4 --minWorkers=1 共 1225 过、16 失败，与起点五个文件逐项一致（本地 HTTP、同步配对和启动器链接权限等）。日志 LocalAppData/Temp/pa-scan-685a64c/{focused5,type6,node7,build5,all2,base1,desktop3}.txt。模型请求用模拟响应，未用真实资料、未手动提交推送，无在途。唯一待验 SCAN-5 见 TODO。
- 2026-12-14 18:17 北京时间 · 同一网址多主题，personal-assistant-main / main / 2a58017（起点 685a64c，接手干净，保留并行 SCAN、MAIL）。WS-T1–3 功能及测试已自动提交 369336b、7168cbb、2a58017，含跨主题预览由 3 增到 6 的修正，见 WS 筛选。未手动提交推送，远端未核实。npm run build、npm test -- station-search website --no-cache --maxWorkers=2 --minWorkers=1（24 项，含 jsdom 联调）和 diff --check 通过。此前全量 1207/1223，16 项与 685a64c 失败列表一致。typecheck 初过，最新报 local-ai-manager.ts:815 TS2345，单独排除并行 renderer-monitor.spec.ts 后 Web 零错误。证据见本机临时目录 pa-web-topics-685a64c/{build2,focused2,all1,type3,web-control,desktop2}.txt。未用真实账号，无在途。待桌面核对见 TODO WS-T3。

## 近期里程碑

- 685a64c · 监控站四区检索、就地编辑与三主题适配。类型、构建、1196 项测试与 7 项桌面用例通过，见 MON。
- 3c9208e · 网站助手 AI、关键词重筛与本机回退。类型、构建、1191 项测试及网站桌面 2 项通过，未用真实账号或在线模型。见 WS-AI。
- 2e0fbb4 · 合入日程和待办辅助功能，见架构与 UI-N2。保留原并行工作。
- 0c95736 · StudyRoom 翻书 FLIP-1 已验 120 帧，FLIP-2 尚在进行。见 TODO 与该阶段检查点。
- 230a368 · 北邮登录重试，模拟登录和监控站桌面测试通过。见 WS。
