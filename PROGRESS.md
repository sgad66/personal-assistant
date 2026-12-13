# 开发进度

## 最新检查点

- 2026-12-14 00:55 北京时间 · main / 65b23a6。F35 审图通过，用户选本机生成。已核对自动同步差异。%LOCALAPPDATA%/pa-focus-video/f35 下 Wan2.2 TI2V 5B、UMT5 Q4_K_M 与 VAE 均验 SHA256，sd-cli 786ac39 Vulkan 识别独显。loop.dgl --check 通过。render.py 正依次生成 tea.avi、typing.avi，896×512、81 帧、20 步，首尾均约束到审阅图。恢复先看 tea.log、typing.log、进程与视频，勿重复开任务。待审片、编码、在专注页验收，尚未替换媒体。
- 2026-12-14 00:43 北京时间 · main / 01b75f9，按钮 B1–4 完成，入口与策略见 ARCHITECTURE、D13。codex/theme-buttons-dec13 独立开发后按增量归入 32 个文件，5 个交叠文件保留情境逻辑，逐文件核对。未改专注背景或暂存，未手动提交。
- 主目录 npm run build、typecheck、npm test（138 文件 1014 项）和 desktop.spec.ts 3 项通过。隔离 Electron 合并副本 e2e 9 项、三主题双布局 630 组检查及主目录 45 张巡检图通过，含 374×349、键盘连点、轴心与减弱动态。证据 %TEMP%/pa-button-review-13。未测实体触屏、未打包。无按钮在途任务，其他工作见下。
- 2026-12-14 00:33 北京时间 · main / 8c0189d。专注 F34 已按反馈生成耳侧双叶发夹及带柄杯。端杯与打字审阅 PNG 在 TODO F35 所列目录，文件名 tea-v3、typing-v3。目视核对肘弯、杯柄、发夹位置与落键，System.Drawing 解码均为 1672×941。端杯下方三指收拢较紧，打字近侧手指弯曲幅度接近。此阶段为静态审图，连续动作待 F35，用户反馈前停在审图。仅写审阅图和开发记录，保留并行工作。
- 2026-12-14 北京时间 · main / 01b75f9 情境助手 C1–6，验收见 README 及 D11–12。caeecd1 接手，已核对至 8c0189d、01b75f9 两次自动同步，含原专注视频、并行 F34 及本轮功能、测试。未手动提交或推送。
- 情境进度 C1–5 从更多与日程可用。地图、模型提取与好友确认用替身，RapidOCR 对合成图实测文字框。邀约在本机 Edge 验证游客填报到 ICS。未验证真实云端、高德密钥、本地 1.5B、好友实发、跨设备订阅或 Windows 通知。
- 情境验证 npm run typecheck、npm run build、顺路与联动定向 12 项、npm run e2e -- tests/e2e/context-assistant.spec.ts tests/e2e/desktop.spec.ts 共 3 项通过。Browser plugin not available，使用 Playwright 隔离 Electron，经典 1320×880、像素 1180×844、星云 390×844，证据在 %TEMP%/pa-context14。
- 情境验证 00:40 末轮 npm test -- --maxWorkers=6 --minWorkers=1 共 138 文件 1014 项全过。按钮并行改动后复跑情境 e2e 通过，截图见 %TEMP%/pa-context14/joint。git -c core.whitespace=cr-at-eol diff --check 通过。README 与开发指南补齐入口、演示与联网说明。C1–6 完成，无在途操作或阻塞。

## 近期里程碑

- `caeecd1` 与后续暂存 · 专注 F29–33 三主题人物视频，定向 83、全量 977、构建、类型及隔离 Electron 18 景与窄屏通过。
- `7240aa9` · 首页 N6–7 余辉扩至 7.4 倍半径。构建、类型、960 测试及隔离 Electron 多视角、窄屏与午夜通过，预览在 %TEMP%/pa-nebula-expiry-qa。
- `7240aa9` · 专注页 F25–28 星云与午后画室重制，双版片源、帧率与循环验证、竖屏测试见该提交检查点。
- `e55ba7a` · 星云首页 N4–5 退场光效，三视角、窄屏及减弱动态验证见该提交的检查点。
- `7ba04fd` · 专注四景有无人双版视频，窗帘、星环、星云及超新星。
