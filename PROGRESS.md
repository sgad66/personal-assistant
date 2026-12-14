# 开发进度

## 最新检查点

- 2026-12-14 北京时间 · personal_assistant / main，基线 1054338。插件市场 MK1–4、使用指南 G1–2、模块定位 GP1–3 完成，按要求一并提交并推送 origin/main。恢复时用 `git log -1 --oneline` 和 `git ls-remote origin refs/heads/main` 核对提交及推送结果。
- 验收入口见 ARCHITECTURE「插件市场」、PageHelp 和 D21–22。八类插件、9 个内置示例、社群分享和开发文档已接入。37 类指南保留文字首屏，按当前可用模块高亮，关闭还原滚动和焦点。修复切页动画导致的定位遗漏和小浮窗遮挡。
- `npm run typecheck`、`npm run build`、`npm test`（148 文件 1149 项）通过。隔离 Playwright 市场等 11 项、桌面回归 6 项通过，调整快速切页用例类型后复测指南 2 项通过。隔离 Electron 核对 37 类指南，抽验三种主题、两种导航、窄屏、310×154 浮窗和 8 页快速切换。日志见 %TEMP%/pa-guide-position/ 与 %TEMP%/pa-market-*。未穷举自定义布局和数据组合。市场用模拟更新，未发布外部服务。
- 2026-12-14 09:42 北京时间 · 学习陪伴片 FILM-2 头部阶段。src/score.py 600 帧表演，geometry.py / draw.py 离屏渲染，portrait.py / eyes.py 头颈、视线和眼睑。python src/portrait.py、python work/heads.py 成功，40 个姿态图见 work/heads*.jpg，修正闭眼遮瞳与双线见 work/eye2.jpg。下一步分件双臂、翻页与环境，检查运动；未出片。FILM-1 静帧见 review/layout.png。 位置 personal-assistant-main / main / b5f8db9（基准 1c63e38）。接手时有邮件收尾和记录，保留并行变更。本轮仅 StudyRoom/ 与开发记录，未手动提交推送，大型工程素材仅本机。
- 2026-12-14 09:40 北京时间 · 入口调整 C1–4，personal-assistant-main / main / b5f8db9（起点 1c63e38，e7398b9 并行邮件，b5f8db9 自动提交 C1–2 与天气服务初版）。C1–3 见 D11、C3 与架构「日程与待办辅助功能」。npm test -- context-travel renderer-context renderer-shield 15 项、web-access renderer-weather 10 项及 build 通过，公开城市两接口返回 200。typecheck 先后发现 findGap 返回、ShieldPanel 测试 props 推断，已改待复验。C4 更新测试、README 与指南。npm run typecheck、全量 1135 测试通过，真实北京查询经打包 weather.ts 返回有效数据。npm run e2e -- tests/e2e/context-assistant.spec.ts 高德通过，待办确认和缓冲标记后截图超时。准备加 Electron 遮挡参数重测第 2 项，日志 %TEMP%/pa-context-e7398b9/。保留并行素材和记录，未手动提交推送。

## 近期里程碑

- ff18a0d · 监控插件 v1 和老番茄示例已推送，实测公开接口、类型、构建、1144 项测试及监控站桌面 3 项通过。
- 1c63e38 起 · 邮件 E1–3 与高德 M1–3 完成，D16、D11。含本地邮件收尾。类型、构建、1131 测试及两组各 2 项桌面测试通过。未用真实账号或 Key，日志见 %TEMP%/pa-{station-mail,amap}-e18c78c/。
- e18c78c · 录入排障 A1–8 完成。类型、构建、1126 项测试、17 项桌面测试与 3 项 OCR 测试通过。对照见 %TEMP%/pa-input-0199ae5/compare.html。
- 3ccddb7 · F37–38 专注 UI 和收尾测试已同步，三主题 54 状态及 24 组对照见该提交检查点、D18 和 %TEMP%/pa-focus-ui-a688a0/compare.html。
- ce2027f · 产品方向梳理。校园实验可串联原通知、执行和交付，可探索新版通知差异与基于实耗的空档推演。仅为建议，待选定方向后从 `DeliveryCheck.tsx` 和 `focus-progress.ts` 评估。
