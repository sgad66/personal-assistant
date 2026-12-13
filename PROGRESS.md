# 开发进度

## 最新检查点

- 2026-12-14 北京时间 · 产品方向梳理，main / 5510620。已核对交付自查、待办显示专注进度、专注接续和来源凭证入口。建议以校园实验串联原通知、执行和交付，后续可探索新版通知差异与基于实耗的空档推演。当前为建议，待用户选定方向后从 `DeliveryCheck.tsx` 和 `focus-progress.ts` 评估关联方式。仅更新此记录，未运行应用验证。

- 2026-12-14 02:09 北京时间 · F37–38 专注 UI 完成，personal-assistant-main / main，基准 241d24e。定时同步 5510620、ce2027f 已覆盖 D18 三主题预览、计时、工具栏、复盘及测试，main 与 origin/main 均为 ce2027f。去除续做重复标题、窄窗复盘间距和对应测试仍在工作树（FocusPage.tsx、focus-mode.css、renderer-focus-page.spec.ts、TODO 和本记录）。保留并行录入改动，未手动提交推送。
- `npm test -- renderer-focus` 87 项、`npm test -- --maxWorkers=4 --minWorkers=1` 143 文件 1088 项、`npm run typecheck`、`npm run build`、`npm run e2e -- tests/e2e/focus-scenes.spec.ts` 和专注 diff 空白检查通过。隔离 Electron 实测三主题 54 个状态无整页溢出，含自定义、待办、估时、切景、键盘、方窗、浮窗、长标题接续，390×720 确认完成按钮全显。%TEMP%/pa-focus-ui-a688a0/compare.html 可切换 24 组新旧截图，复测用该目录 shots.cjs polish。未测真实麦克风或安装包。专注无阻塞、在途操作或待办，后续入口见 D18。

- 2026-12-14 02:22 北京时间 · 录入排障，personal-assistant-main / main / 3ccddb7。基准 0199ae5，自动同步到 3ccddb7。A1 三主题与 A2 文本链路已验，保留专注改动。A3a/b 见决策，OCR、image.ts、解析/对话编排和管家凭证及相应测试在工作树。Python 3 项、类型、npm test -- concierge privacy-sandbox local-parser 59 项通过，含重启草案与同名高亮。%TEMP%/pa-input-0199ae5 下 test-ocr.ps1 fixed、image-probe.cjs 9 图含 15 行长课表，VL 旧版 3 图均缺字段回退且丢框。下一步改 provider-resolver 视觉分支，node model.cjs vlcheck card table dark、autocheck，复测本机模型与 Electron，全量回归。无在途或手动提交。

## 近期里程碑

- 241d24e · F36 经典和星云恢复人物静止、环境动态，像素继续动。12 对影片与海报同 7240aa9，解码与 1054 项测试见 5510620 检查点。
- 0199ae5 · 合并 35a906c 的周日程反馈、监控站、交付检查、专注接续和复盘。类型、构建与 1054 项测试通过。
- ea6a6a0 · 字体预设 T1–3，入口见 D17。三主题、窄屏、浮窗及重启验证见 c157862 的检查点。
- c39f420 · 星云专注页根据人物场景调整工具位置，F35 生成参数和恢复入口见该提交检查点。
- 01d4a36 · 关闭主窗口且已关闭托盘常驻时退出应用。
