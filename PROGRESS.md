# 开发进度

## 最新检查点

- 2026-12-14 01:52 北京时间 · F37–38，personal-assistant-main / main / 241d24e。任务及验收见 TODO。保留 F36 与并行录入会话改动。独立 Electron 资料实屏记录在 %TEMP%/pa-focus-ui-a688a0/before，复测用同目录 `node shots.cjs after`，需先构建。三主题重复时长，步骤和历史挤压设置，计时操作无主次，复盘按钮换行。下一步调整 FocusPage、FocusReview、focus 样式与测试。当前仅改开发记录，无阻塞，未提交推送。

- 2026-12-14 01:55 北京时间 · 录入排障，personal-assistant-main / main / 241d24e。A1 验收见决策 A1，定向 54 项、类型/构建/三主题隔离缩窗通过。A2a 在 shared/time-kit.ts 增强文本规格、时间范围和非法时间判断，尚待验证。%TEMP%/pa-input-0199ae5 内 probe.cjs 与 before-parse.log 有 65 条基线；fetch-models.ps1 已校验临时 llama 与轻量权重，VL 在下载，查 fetch-models.log。计划运行 node model.cjs baseline 对本机轻量模型实测，结果看 model-baseline.log。保留并行专注代码，部分更改由自动同步收录，未手动提交推送。
- 2026-12-14 01:47 北京时间 · F36 完成，personal-assistant-main / main。接手 c157862 的合并由并行会话完成。已核对 0199ae5 到 241d24e 的专注变更，自动同步后 main 和 origin/main 均为 241d24e，含并行录入改动。本轮未手动提交或推送，收尾记录仅在本地 TODO、PROGRESS。
- D9 经典和星云人物静止，环境继续动。`src/renderer/assets/focus/loops/{classic,nebula}` 12 对有人影片与海报和 `FocusScenes.tsx` 与 7240aa9 一致。更新 renderer-focus-page 和 focus-scenes 工具方位断言。像素角色、动作和收尾未改动。F35 已取消，旧试片仅留缓存。
- `npm test -- renderer-focus` 84 项、`npm test -- --maxWorkers=4 --minWorkers=1` 143 文件 1054 项、`npm run typecheck`、`npm run build`、`npm run e2e -- tests/e2e/focus-scenes.spec.ts` 和专注 diff 空白检查通过。隔离桌面验证人物开关、暂停恢复、浮窗和窄屏。未测安装包。
- %TEMP%/pa-f36-37bb6eff 下 motion.log、pixel.log 记录解码与构建校验。12 景共 3648 帧，每 0.25 秒采样，人物区域特征点位移 P95 最高 0.895px，均有环境变化。27 段视频和 16 张海报构建前后 SHA256 一致，像素六景和五段收尾均有动作。F36 无阻塞或在途操作，后续见 TODO。

## 近期里程碑

- 0199ae5 · 合并 35a906c 的周日程反馈、监控站、交付检查、专注接续和复盘。类型、构建与 1054 项测试通过。
- ea6a6a0 · 字体预设 T1–3，入口见 D17。三主题、窄屏、浮窗及重启验证见 c157862 的检查点。
- c39f420 · 星云专注页根据人物场景调整工具位置，F35 生成参数和恢复入口见该提交检查点。
- 01d4a36 · 关闭主窗口且已关闭托盘常驻时退出应用。
- 65b23a6 · 按钮主题改造、情境助手和第三版专注静态参考图。各模块测试、证据位置和未测范围见该提交检查点。
