# 开发进度

## 最新检查点

- 2026-12-14 01:42 北京时间 · 录入排障 A1–3，personal-assistant-main / main / 0199ae5。核实合并差异，保留并行 F36 改动。仅已改三份记录。下一步 A1 复用近期构建，独立资料跑 `npm run e2e -- tests/e2e/desktop.spec.ts`，截图、日志和脚本放仓库外 %TEMP%/pa-input-0199ae5。无在途测试，尚未验证。Browser plugin not available，采用仓库 Playwright。
- 2026-12-14 01:45 北京时间 · F36，personal-assistant-main / main / 0199ae5。接手 c157862，原有合并由并行会话完成，已核对 diff，保留专注接续与复盘。验收见 TODO、D9，用户已明确像素人物保留动作，像素代码和素材未动。
- 已恢复 `src/renderer/assets/focus/loops/{classic,nebula}` 12 对片源与海报、`FocusScenes.tsx` 工具方位。`git diff 7240aa9 --` 上述路径为空。更新 renderer-focus-page 和 focus-scenes 位置断言。%TEMP%/pa-f36-37bb6eff/motion.log 记录 OpenCV 解码 3648 帧，间隔 0.25 秒采样，人物区域特征点位移 P95 最高 0.895px，12 景均有环境变化。F35 原试片仅留缓存，无需续作。
- `npm test -- renderer-focus` 6 文件 84 项、`npm run build`、`npm run typecheck`、`npm run e2e -- tests/e2e/focus-scenes.spec.ts` 通过。正在运行 `npm test -- --maxWorkers=4 --minWorkers=1`，中断时查上述目录 all.log。接下来检查构建中的像素角色和影片散列。无阻塞，改动与开发记录在工作树，未提交或推送。

## 近期里程碑

- 0199ae5 · 合并 35a906c 的周日程反馈、监控站、交付检查、专注接续和复盘。类型、构建与 1054 项测试通过。
- ea6a6a0 · 字体预设 T1–3，入口见 D17。三主题、窄屏、浮窗及重启验证见 c157862 的检查点。
- c39f420 · 星云专注页根据人物场景调整工具位置，F35 生成参数和恢复入口见该提交检查点。
- 01d4a36 · 关闭主窗口且已关闭托盘常驻时退出应用。
- 65b23a6 · 按钮主题改造、情境助手和第三版专注静态参考图。各模块测试、证据位置和未测范围见该提交检查点。
