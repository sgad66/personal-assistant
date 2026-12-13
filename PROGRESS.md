# 开发进度

## 最新检查点

- 2026-12-13（北京时间）· 沉浸式专注实施。验收及依赖见 [F1–F5](TODO.md)。
- main / 727cddd，初始 92b015f 工作树干净。git diff --stat 92b015f HEAD 确认外部自动同步已收录计时、插画、环境音、角色、测试和记录，未手动提交。
- F1 已完成，主进程与共享类型新增 durationMs 和 focusProgress，计时、专注页和生命周期定向 24 项、Node 类型检查通过。F2/F3 的环境音与像素同伴独立测试分别通过 4、7 项。同伴测试已更名为 renderer-focus-companion 以适配 DOM 类型。六张 1672×941 本地插画已转 WebP，约 2 MB。
- F2–F4 已接入 renderer/focus、FocusPage 与样式，补齐前端时长参数、Electron 用例和 README。4 个专注单测文件 20 项、npm run typecheck 通过。
- F5 首次 npm run build、npm run e2e -- focus-scenes.spec.ts 通过，隔离 Electron 已验证浮窗暂停与恢复、六种插画、三主题及窄窗口。修正起始秒数、零亮度绘制、画室裁切、像素画布读回和首屏间距后，renderer-focus-page 19 项通过。
- 准备重跑构建、类型检查、全量测试及 Electron，用实际 1 分钟自习室检查最终笔记和完成状态。视觉检查目录为本会话的 visualizations 工作区。无阻塞。

## 近期里程碑

- `fac8ebc` 至 `1a45a12` · 目标计划拆解、编辑确认、按步骤跟进与进度条。
- `025acb1` · 三主题首页与布局、引导及设置优化，包含星云画布相对坐标、像素昼夜渐变、专注时长校验和回归测试。`QuickCapture.tsx` 相对前一提交忽略行尾后无差异。
- `3645897` · 经典首页封面、每日回顾本、桌面专注计时和悬浮窗口。
- `455e5d8` · 好友主题界面与联系人状态。
- `410331c`、`f40bca6` · 恢复首页编辑、随想、待办、导图及星云交互。合并范围与当时的构建测试见 [合并记录](docs/merge-f08c8176.md)。
