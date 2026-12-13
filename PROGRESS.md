# 开发进度

## 最新检查点

- 2026-12-13 23:35 北京时间 · main / e55ba7a。首页 N6 已实现 D10，核对 70f1429..HEAD 自动同步及工作树，保留并行专注页和 H1。N7 定向 24 项、npm test 129 文件 960 项、build、typecheck 通过。%TEMP%/pa-nebula-expiry-qa/trail.cjs 隔离 Electron 三视角、窄窗、减弱动态及午夜通过，849→850ms 星尘连续，卫星移交正常。预览发现个别亮星在 1400ms 已太小，已调高三颗远飘亮星的最小尺寸，随后重建、复测、导出。无阻塞。
- 2026-12-13 23:34 北京时间 · main / e55ba7a。专注页 F25–28 两画室重制完成。接手 70f1429，已核对自动同步含经典片源、播放逻辑及单测，星云四文件、专注 e2e 及记录在工作树。保留并行首页改动。无手动提交推送。
- F25–26 有人与无人双版 WebM 和 WebP 已替换并核验哈希。%TEMP%/pa-studio-gas/render.py 以体积密度、吸收和边光生成消散的星云（16s），pa-studio-cloth/film-v4.cjs 模拟受风纱帘（10s），中部横向行程约 171px、下摆滞后约 1s。FFmpeg 解码 2496 帧无相邻重复，四条循环接缝亮度差均低于普通帧差 P95。
- F27–28 运行 `npm test -- tests/unit/renderer-focus-page.spec.ts` 40 项、npm run typecheck、npm test（129 文件 958 项）、npm run build 通过。首轮竖屏切 650×660 读到旧坐标，重测 12 轮 5 种尺寸未遮挡。保持原边界，等待控件更新后 `npm run e2e -- tests/e2e/focus-scenes.spec.ts --repeat-each=2` 两轮通过。
- Browser plugin not available，%TEMP%/pa-studio-qa 下 sample.cjs、speeds.cjs 实测隔离 Electron 1600×900 与 390×844。10% 强度四版由 6 升至 33.2–33.3fps，人物版 1% / 默认 / 满档约 30 / 48 / 60fps，采样无丢帧。暂停、零强度、系统减弱动态、循环、控制台与请求正常。已核验并排预览 studio-10.mp4，未测其他硬件和安装包。专注无阻塞及在途，后续见 TODO。

## 近期里程碑

- `e55ba7a` · 星云首页 N4–5 退场光效，三视角、窄屏及减弱动态验证见该提交的检查点。
- `7ba04fd` · 专注四景有无人双版视频，窗帘、星环、星云及超新星。
- `a2092f6` 至 `27f257b` · 专注页整景视频、正对画板的坐姿、树下休息与窗口取景验证。
- `5017340` 至 `76e53bd` · 三主题专注界面、原创伙伴、人物动作与遮挡验收。
- `727cddd` 至 `5017340` · 沉浸式专注场景和进度联动，改进书页和风吹草叶。
