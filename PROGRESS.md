# 开发进度

## 最新检查点

- 日期：2026-12-15 13:26 北京时间（Asia/Shanghai）。任务 GH-LATEST：按用户要求，以本地最新版更新 GitHub main，包含安卓修改；验收为源码检查通过且远端 main 与最终提交一致。
- 工作位置：`C:/Users/shfgh/Desktop/personal-assistant-main`，分支 `main`，基准 `2196ed3`；已 fetch，远端 main 为 `95db387`，双方分叉。接手的桌面、安卓、iOS、安装器、素材、测试及文档修改全部保留。本轮新增上传授权与进度记录；已按路径暂存 247 项文件变化。
- 阶段：GH-1 已核对入口、差异清单与忽略规则。源码候选 1133 项，常见私钥/API Token 扫描无命中；已有 `mobile/android-konbini.zip` 约 93.5 MiB，属于历史跟踪文件。安卓 `.idea/deploymentTargetSelector.xml` 是本机设备选择状态，不上传其修改；已删除的 IDE 缓存随快照移除。真实资料、密钥、SDK 路径及构建缓存按现有规则排除。
- 决定：遵循本次明确授权更新 main，本地内容优先；保留双方历史，通过 ours 合并远端历史后正常推送，避免重写远端提交。此前独立桌面/iOS 分支保留。自动同步继续关闭。
- 验证：`git status --short --branch`、`git log -1 --oneline`、普通与暂存差异、`git fetch origin` 已完成。`git -c core.whitespace=cr-at-eol diff --cached --check` 通过（普通 diff 的告警来自 CRLF）。`npm run typecheck`、`npm run build` 均 exit 0；安卓 `gradlew.bat --offline :app:testDebugUnitTest :app:assembleDebug` exit 0，45 项单测零失败。暂存新改文件无超过 5 MiB 的文件，无构建缓存或私人路径。
- 在途/阻塞：完整桌面测试 `npm test -- --maxWorkers=3 --minWorkers=1` exit 0（176 文件、1654/1654 通过），日志 `.git/upload-tests.log`；其他日志在 `.git/upload-{typecheck,build,android}.log`。所有本轮验证已完成，无运行中测试。下一步 GH-3：提交当前 247 项文件变化、以 ours 合并 origin/main 历史、正常推送、核对远端 SHA。中断后先核对本地提交与 `git ls-remote origin refs/heads/main`，勿盲目重试。
- 未验证范围：本轮不重复真实账号、付费 API、真机及安装器验收。已有验证见下方里程碑与对应文档。

## 近期里程碑

- IOS · 2026-12-15：独立分支 `codex/shiyu-ios-20261215` / `a92738c`；Actions Run `49432558926` 的 iOS 模拟器测试与 arm64 Release 打包通过，IPA 已在 `shiyu-ios-latest` Release。本机 `release/时屿-1.1.0-ios.ipa` SHA-256 `3C586EB6F174E4C2F1D22E6159D83C2CF1BE08C48D1228A951D7A76B039192D5`。未实测实体 iPhone 自签；入口见 docs/ios.md。
- CAP / 安卓 · 2026-12-15：截图、通知筛选、纯透明小黑洞、设置和底部监控站完成；安卓单测 45/45、设备测试 3/3，模拟器图文拖入与选区解析通过。已交付 `release/时屿-1.1.0-android.apk`，SHA-256 `5EC00364021538A23F94353916FED8D3CB7FD26A3348BCDBC5BAB1858E9679B3`。未测实体真机及真实微信/QQ；入口见 docs/android.md。
- API / WIN · 2026-12-15：连接设置及 Windows 安装器完成；独立桌面分支 `codex/shiyu-desktop-20261215` / `74763ed` 已推送。类型、构建、1654 项 Vitest、8 项 Python、源码离线 E2E 4/4、真实安装版 E2E 5/5 均通过。含中文空格路径安装、无控制台直启与卸载保留资料已验收；未签名的 `release/时屿 Setup 1.1.0 x64.exe` SHA-256 `B1C8DB71312DC1DF920A219685898B8580345A420C55147F4DD0FA89A6B19ED2`。日志在 Local/Temp/pa-connection-2196ed3-0037/；决定见 API、WIN-2–3。
- SKY / SY · 2026-12-15：时屿命名、经典云纹、星云启动、三主题小窗与悬浮球完成，三主题 E2E、60 组尺寸字体复测通过；设计与截图见 Codex visualizations/2026/12/14/01a27540-8e87-7160-b720-d750cabce896/。决定见 D26–29。
- OFF · 2026-12-15：无 Qwen/API 的本地文字、图片和语音改进完成，类型、构建、1580 项测试、6 项 Python、6 项 Electron 验证通过。对照和边界见 docs/offline-ai.md；未测真人方言、实拍与手写。后续开放项统一见 TODO.md。
