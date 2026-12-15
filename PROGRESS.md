# 开发进度

## 最新检查点

- 2026-12-15 北京时间（Asia/Shanghai），personal_assistant / main 23a8e89。AT 演示，验收为桌面四视图均可播放样例，退出恢复个人数据与筛选。此前拉取后工作区干净，原改动保留在 stash 0cee8be，不恢复。
- 已推送至 GitHub `sgad66/personal-assistant` 的 `main`。首次直连重置，核实远端仍为 23a8e89 后通过系统代理重试，`git push origin main:main` 成功，`git ls-remote origin refs/heads/main` 核对功能提交为 `002f42b`。后续仅更新本检查点，最新提交以 git log -1 为准。
- 入口 src/renderer/pages/ProfilePage.tsx，演示共用 36 条样例与 1 个进行中目标。调整详情、材质、时间和类别仅本次有效。同步修改 profile/{collection,ProfileDialog,atlas/StarAtlas}、styles/profile.css、components/{page-guides,guide-locations}、tests/e2e/profile.spec.ts 与开发记录。决定见 AT 视图。
- npm run typecheck、build、独立 E2E 类型检查、git -c core.whitespace=cr-at-eol diff --check 通过。npm test -- --maxWorkers=3 --minWorkers=1 通过 176 文件 1654 项，之后仅调整演示状态文字和 E2E。Browser plugin not available，使用 Playwright Electron 与独立资料，npm run e2e -- tests/e2e/profile.spec.ts --trace=off 最终 2/2 通过。覆盖个人主页空数据与有记录、四视图播放和时间轴、示例调整与退出恢复、跨主题重启、1280×820 和 390×844 等窗口，无页面错误。日志 %TEMP%/pa-sync-204a1ad/ach-final.log，截图 ach-final-images/。
- 排查中修正搜索框 Escape 只清除文字的用例，解决经典主题帮助遮挡。后台桌面回放曾超时，限制测试窗口后台节流，自动回放等待上限改为 25 秒，用例各 240 秒，未改实际动画速度。未测真实账户或安装包，无阻塞与在途命令。后续如需复核，从个人主页「演示」或空数据「预览演化」进入。

## 近期里程碑

- GH-LATEST · 2026-12-15：桌面、安卓、iOS 源码推送至 main d2f6f7e，验证记录见 23a8e89。
- IOS · 2026-12-15：独立分支 `codex/shiyu-ios-20261215` / `a92738c`；Actions Run `49432558926` 的 iOS 模拟器测试与 arm64 Release 打包通过，IPA 已在 `shiyu-ios-latest` Release。本机 `release/时屿-1.1.0-ios.ipa` SHA-256 `3C586EB6F174E4C2F1D22E6159D83C2CF1BE08C48D1228A951D7A76B039192D5`。未实测实体 iPhone 自签；入口见 docs/ios.md。
- CAP / 安卓 · 2026-12-15：截图、通知筛选、纯透明小黑洞、设置和底部监控站完成；安卓单测 45/45、设备测试 3/3，模拟器图文拖入与选区解析通过。已交付 `release/时屿-1.1.0-android.apk`，SHA-256 `5EC00364021538A23F94353916FED8D3CB7FD26A3348BCDBC5BAB1858E9679B3`。未测实体真机及真实微信/QQ；入口见 docs/android.md。
- API / WIN · 2026-12-15：连接设置及 Windows 安装器完成；独立桌面分支 `codex/shiyu-desktop-20261215` / `74763ed` 已推送。类型、构建、1654 项 Vitest、8 项 Python、源码离线 E2E 4/4、真实安装版 E2E 5/5 均通过。含中文空格路径安装、无控制台直启与卸载保留资料已验收；未签名的 `release/时屿 Setup 1.1.0 x64.exe` SHA-256 `B1C8DB71312DC1DF920A219685898B8580345A420C55147F4DD0FA89A6B19ED2`。日志在 Local/Temp/pa-connection-2196ed3-0037/；决定见 API、WIN-2–3。
- SKY / SY · 2026-12-15：时屿命名、经典云纹、星云启动、三主题小窗与悬浮球完成，三主题 E2E、60 组尺寸字体复测通过；设计与截图见 Codex visualizations/2026/12/14/01a27540-8e87-7160-b720-d750cabce896/。决定见 D26–29。
