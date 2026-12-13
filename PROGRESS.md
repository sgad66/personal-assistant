# 开发进度

## 最新检查点

- 2026-12-13 23:19 北京时间 · main / 70f1429。专注页两画室重制 F25–28，验收见 TODO。接手时另有首页 N4–5 在途，保留其代码、测试与记录。已核对 3025b06..HEAD、暂存及工作树，专注相关路径无未提交改动。
- F27 完成播放逻辑与单测，`npm test -- tests/unit/renderer-focus-page.spec.ts` 40 项通过。旧片 1664×936 / 24fps / 10s，隔离 Electron 在 10% 强度下四版均为 6fps，无解码丢帧。Browser plugin not available，构建后运行 `node "$env:TEMP/pa-studio-qa/sample.cjs" after` 复测。
- F25–26 由 %TEMP%/pa-motion13 源重建，星云、窗帘分别在 %TEMP%/pa-studio-gas、pa-studio-cloth。23:25 核对 8 个星云相位与窗帘帧图，三维气尘沿光线积分，云柱可出现及消散，调回暖色边光。窗帘已能鼓出。准备编码两版 16 秒星云，10 秒窗帘编码在途。先查进程、日志和帧数，再替换仓库资产。
- 2026-12-13 23:23 北京时间 · main / 70f1429，星云首页 N4–5 完成。从 3025b06 干净工作树接手，核对自动同步包含部分光效，工作树含 nebula-scene、planet-expiry、planet-expiry-light、nebula-orbit 测试和记录。并行 F25–28 改动保留。无手动提交推送。
- 依 MEMORY、D10 复核高光汇聚、星芒、单圈前后明暗、轨道反光及 16 颗星尘的错峰余辉。npm test -- tests/unit/nebula-orbit.spec.ts tests/unit/nebula-input.spec.ts 22 项、最终 npm test 129 文件 958 项、npm run typecheck、npm run build、git diff --check 相关路径均通过。
- %TEMP%/pa-nebula-expiry-qa/light.cjs 隔离 Electron / Playwright 默认、俯视、侧视、390×844 和减弱动态均通过，控制台无错误或警告。实测 10px 收束、0.82 倍半径、850ms 移除，旧位置不可点，下一颗可打开，未完成卫星保留。已导出新版 GIF、原速 MP4、左旧右新半速对比并校验解码。未测安装包及其他硬件，首页无阻塞或在途操作。

## 近期里程碑

- `7ba04fd` · 专注四景有无人双版视频，窗帘、星环、星云及超新星。
- `a2092f6` 至 `27f257b` · 专注页整景视频、正对画板的坐姿、树下休息与窗口取景验证。
- `5017340` 至 `76e53bd` · 三主题专注界面、原创伙伴、人物动作与遮挡验收。
- `727cddd` 至 `5017340` · 沉浸式专注场景和进度联动，改进书页和风吹草叶。
- `fac8ebc` 至 `1a45a12` · 目标计划拆解、编辑确认、按步骤跟进与进度条。
