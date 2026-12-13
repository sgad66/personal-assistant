# 开发进度

## 最新检查点

- 2026-12-14 北京时间 · main / caeecd1 接手情境助手 C1–6，需求见 MEMORY，验收按 TODO 和 D11。已有专注视频、播放器、测试与交接记录的暂存及未暂存改动，保留，不手动提交、推送或运行同步。
- C1–2 已实现 travel 规则、可选高德、IPC、日程批量移动与提醒。npm test -- tests/unit/context-travel.spec.ts tests/integration/context-travel.spec.ts tests/integration/schedule.spec.ts 共 21 项通过，高德用 mock。C3-A 沙盒与云脱敏 8 文件 78 项通过。C4 临时服务、网页和面板已写，C5 护盾和节奏规则已写。
- 00:26 首页待办、顺路卡与情境入口已接。C3-B 来源/确认 8 文件 71 项通过，本地 OCR 合成图测得文字框。C4 第一次 HTTP、UI 4 项通过，游客页桌面和窄屏实测填报至 .ics。C5 服务及面板 65 项通过。各模块仍在专项收尾。
- 下一步完成 DelayPanel 和 context.css，类型、构建、全量及隔离 Electron，Browser plugin not available，使用 Playwright。暂无阻塞。

## 近期里程碑

- `caeecd1` 与后续暂存 · 专注 F29–33 三主题人物视频，定向 83、全量 977、构建、类型及隔离 Electron 18 景与窄屏通过。
- `7240aa9` · 首页 N6–7 余辉扩至 7.4 倍半径。构建、类型、960 测试及隔离 Electron 多视角、窄屏与午夜通过，预览在 %TEMP%/pa-nebula-expiry-qa。
- `7240aa9` · 专注页 F25–28 星云与午后画室重制，双版片源、帧率与循环验证、竖屏测试见该提交检查点。
- `e55ba7a` · 星云首页 N4–5 退场光效，三视角、窄屏及减弱动态验证见该提交的检查点。
- `7ba04fd` · 专注四景有无人双版视频，窗帘、星环、星云及超新星。
