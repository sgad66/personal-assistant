# 开发进度

## 最新检查点

- 2026-12-14 01:00 北京时间 · main / c39f420。字体 T1–3 已完成。在 codex/font-presets / 65b23a6 独立开发，按差异整合至主目录，保留 01d4a36 的退出与托盘偏好及 c39f420 的并行工作。未手动暂存、提交或推送。入口见 ARCHITECTURE，策略见 D14。
- 实际入口为更多 → 通用 → 外观 → 界面字体。Playwright 在隔离 Electron 中验证键盘切换、即时生效、重启恢复与跟随主题。DirectWrite 核对四款中西文字形，三主题含 390×844 和 374×349 窄窗。专注浮窗、桌面小窗、独立皮肤的悬浮球随字体生效，小窗旧调用和无效值回退通过。截图及字形记录在 %TEMP%/pa-fonts-dec14-qa。
- 主目录 npm run typecheck、npm run build、npm test -- --maxWorkers=4 --minWorkers=1（139 文件、1019 项）及 npm run e2e -- tests/e2e/font-presets.spec.ts tests/e2e/desktop.spec.ts（4 项）全部通过。空白检查通过。实测为本机 Windows，未制作安装包。字体无在途任务。
- 其他未完成事项见 TODO。以下为并行 F35 启动记录，接手前先查实际进程和文件。

- 2026-12-14 01:31 北京时间 · main / f5edc7d。F35 本机生成。缓存 %LOCALAPPDATA%/pa-focus-video/f35。Wan2.2 TI2V 5B、UMT5、VAE 与 sd-cli 已校验散列。Vulkan 大块解码失败后改用 CUDA，render-split.py 将采样与解码分开，已有 .latent 可单独解码。tea.avi 成功解码 81 帧 896×512。tea-detail.jpg 查到啜饮时唇接近拇指，末 4 帧提亮。该试片留在缓存。接着用本机 FLUX.2 klein 生成可信的中间啜饮姿势，见 sip-pose.py、sip.log。typing-sample.log 正在生成第二景，待解码。恢复先查进程和文件。布局与 e2e 见 c39f420。typecheck、专注 47 项、全量 1019 项通过。待编片、检查循环和专注页验收。

## 近期里程碑

- c39f420 · 星云专注页根据人物场景调整工具位置，F35 生成参数和恢复入口见该提交检查点。
- 01d4a36 · 关闭主窗口且已关闭托盘常驻时退出应用。
- 65b23a6 · 按钮主题改造、情境助手和第三版专注静态参考图。各模块测试、证据位置和未测范围见该提交检查点。
- caeecd1 · 专注 F29–33 三主题人物视频。
- 7240aa9 · 星云首页退场余辉和专注页画室、星云场景。
