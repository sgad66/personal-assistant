# 开发进度

## 最新检查点

- 2026-12-13 23:00 北京时间 · main / 7ba04fd。星云首页 N1–N3 完成。接手 83630d6 有专注页三份记录变动，已保留并行工作。核对自动同步含 NebulaHome、planet-expiry、nebula-scene、nebula.css 及 nebula-orbit 测试。之后本任务只整理交接记录，无手动提交推送。
- 按 MEMORY 和 D10 验收。修复近看标签闪现、窄屏居中标签横跳及午夜换日截断。npm test -- tests/unit/nebula-orbit.spec.ts tests/unit/nebula-input.spec.ts 20 项、npm test 129 文件 954 项、npm run typecheck、npm run build 和相关路径 git diff --check 均通过。
- 隔离 Electron / Playwright 最终 9 组通过，含双侧标签、俯视、侧视、近看、390×844、最后一颗、零点、减弱动态。实测左右位移各 10px、300ms 半径比 0.82、850ms 卸载，旧位置点击无效，下一颗可打开且未完成卫星保留。短窗初测遇窗口超时、字体请求中断，等字体就绪再重载复测，最终各组无页面错误或加载失败。实际渲染导出 planet-expiry.gif 和 MP4 并校验解码。未测安装包，无阻塞或在途操作，后续独立事项见 TODO。

- 验收脚本、日志和帧图留在仓库外 %TEMP%/pa-nebula-expiry-qa，自动审批策略阻止整目录清理。隔离用户资料已回收。

- 2026-12-13 22:59 北京时间 · main / 7ba04fd。专注视频任务从 83630d6 干净工作树开始，已核对自动同步 7ba04fd 含素材、播放逻辑、单测和并行星云首页改动。此后专注页仅改 focus-scenes.css、tests/e2e/focus-scenes.spec.ts 和交接记录，无手动提交推送。
- F21–23 完成。补绘窗景及绿植后布料，三维网格模拟窗帘并修正花盆遮挡。星环、尘柱与超新星分层渲染。气柱抽样位移 18–28 px，超新星径向速度中位约 6 px/s。两套视频与海报已在 loops/，制作脚本在 %TEMP%/pa-motion13/{cloth,study,dust,nova}。
- F24 完成。接入空景并移除旧画布窗帘、行星。seam.cjs 严格解码 8×240 帧（1664×936、24 fps、每片 10 秒），首尾全图与局部亮度差均低于片内相邻帧差 P95。隔离 Electron 实测 8 片循环、暂停、人物开关与静态模式，修复竖窗裁掉动态主体的问题，改为全宽取景。桌面及 390×844、430×640、610×800 零错误警告，见 %TEMP%/pa-motion13/{desktop-check,final-portrait}/check.log。
- npm test -- renderer-focus 64 项、npm test 950 项通过。窄窗调整后 npm run typecheck、npm run build、npm run e2e -- tests/e2e/focus-scenes.spec.ts、git diff --check 83630d6 相关路径通过。构建产物 16 片与源文件哈希一致。已导出同屏预览和四个独立 MP4。未测安装包或其他硬件，专注任务无阻塞、无在途操作。

## 近期里程碑

- `7ba04fd` · 专注四景有无人双版视频，窗帘、星环、星云及超新星。
- `a2092f6` 至 `27f257b` · 专注页整景视频、正对画板的坐姿、树下休息与窗口取景验证。
- `5017340` 至 `76e53bd` · 三主题专注界面、原创伙伴、人物动作与遮挡验收。
- `727cddd` 至 `5017340` · 沉浸式专注场景和进度联动，改进书页和风吹草叶。
- `fac8ebc` 至 `1a45a12` · 目标计划拆解、编辑确认、按步骤跟进与进度条。
