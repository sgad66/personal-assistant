# 开发进度

## 最新检查点

- 日期：2026-12-15 13:27 北京时间（Asia/Shanghai）。GH-LATEST 已完成：本地最新版应用源码已更新至 GitHub `sgad66/personal-assistant` 的 `main`，包含桌面、安卓及 iOS 修改。验收依据为提交前检查全部通过、推送成功和远端 SHA 核对一致。
- 工作位置：`C:/Users/shfgh/Desktop/personal-assistant-main`，分支 `main`。接手基准 `2196ed3`，247 项文件变化提交为 `550adcd`；以 ours 策略接入远端 `95db387` 历史，生成 `d2f6f7e`。应用源码树与 `550adcd` 完全一致，双方提交历史均保留。收尾仅更新本检查点与 TODO，后续提交号以 `git log -1` 为准。
- 推送证据：`git push origin main:main` exit 0，远端从 `95db387` 更新至 `d2f6f7e`；`git ls-remote origin refs/heads/main` 与本地 origin/main 均为 `d2f6f7e94bd7980e5ec05e763602bbc78ee8c128`。`git diff --exit-code 550adcd d2f6f7e` exit 0。
- 本轮验证：`npm run typecheck`、`npm run build` 均 exit 0；`npm test -- --maxWorkers=3 --minWorkers=1` exit 0（176 文件、1654/1654 项）；安卓 `gradlew.bat --offline :app:testDebugUnitTest :app:assembleDebug` exit 0（45 项、零失败）。日志在 `.git/upload-{typecheck,tests,build,android}.log`。`git -c core.whitespace=cr-at-eol diff --cached --check` 通过，普通检查的告警来自已有 CRLF。
- 上传范围：桌面连接与离线解析、启动与三主题小窗、Windows 安装器、安卓设置/监控/截图/通知/黑洞、iOS 工程及配套素材、测试与文档。常见私钥/API Token 扫描无命中；暂存新改文件无构建缓存或私人路径。安装包继续留在本地 `release/`，本轮上传的是源码。此前独立桌面/iOS 分支及 iOS Release 保留，自动同步仍关闭。
- 保留的本机改动：仅 `mobile/android-assistant/.idea/deploymentTargetSelector.xml`（设备选择状态），未提交。已删除的历史 IDE 缓存随快照移除；真实资料、密钥、SDK 路径及构建缓存按忽略规则排除。未改应用运行逻辑。
- 未验证范围：本轮未重复真实账号、付费 API、安卓/iOS 真机及安装器验收；此前证据见下方里程碑与对应文档。
- 阻塞与在途：无。后续开放项见 TODO.md，本次无待开发步骤。若会话突然中断，先核对 `git status --short --branch`、`git log -1 --oneline` 和远端 main；源码推送已确认，勿重复发布或启用自动同步。
## 近期里程碑

- IOS · 2026-12-15：独立分支 `codex/shiyu-ios-20261215` / `a92738c`；Actions Run `49432558926` 的 iOS 模拟器测试与 arm64 Release 打包通过，IPA 已在 `shiyu-ios-latest` Release。本机 `release/时屿-1.1.0-ios.ipa` SHA-256 `3C586EB6F174E4C2F1D22E6159D83C2CF1BE08C48D1228A951D7A76B039192D5`。未实测实体 iPhone 自签；入口见 docs/ios.md。
- CAP / 安卓 · 2026-12-15：截图、通知筛选、纯透明小黑洞、设置和底部监控站完成；安卓单测 45/45、设备测试 3/3，模拟器图文拖入与选区解析通过。已交付 `release/时屿-1.1.0-android.apk`，SHA-256 `5EC00364021538A23F94353916FED8D3CB7FD26A3348BCDBC5BAB1858E9679B3`。未测实体真机及真实微信/QQ；入口见 docs/android.md。
- API / WIN · 2026-12-15：连接设置及 Windows 安装器完成；独立桌面分支 `codex/shiyu-desktop-20261215` / `74763ed` 已推送。类型、构建、1654 项 Vitest、8 项 Python、源码离线 E2E 4/4、真实安装版 E2E 5/5 均通过。含中文空格路径安装、无控制台直启与卸载保留资料已验收；未签名的 `release/时屿 Setup 1.1.0 x64.exe` SHA-256 `B1C8DB71312DC1DF920A219685898B8580345A420C55147F4DD0FA89A6B19ED2`。日志在 Local/Temp/pa-connection-2196ed3-0037/；决定见 API、WIN-2–3。
- SKY / SY · 2026-12-15：时屿命名、经典云纹、星云启动、三主题小窗与悬浮球完成，三主题 E2E、60 组尺寸字体复测通过；设计与截图见 Codex visualizations/2026/12/14/01a27540-8e87-7160-b720-d750cabce896/。决定见 D26–29。
- OFF · 2026-12-15：无 Qwen/API 的本地文字、图片和语音改进完成，类型、构建、1580 项测试、6 项 Python、6 项 Electron 验证通过。对照和边界见 docs/offline-ai.md；未测真人方言、实拍与手写。后续开放项统一见 TODO.md。
