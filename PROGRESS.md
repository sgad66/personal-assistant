# 开发进度

## 最新检查点

- 2026-12-15 北京时间。独立 worktree tour-release-1215，分支 codex/tour-release-1215，基准 a6a7b0d。教程源码 82923c3 已快进推送 main；原安卓 checkout 的未提交改动保留。
- TOUR-1 完成。18 章目录、逐页教学、跳过和回看通过类型检查、1654 项 Vitest、构建与 2 项源码桌面 E2E。高亮会随前一元素加载变动重新定位。入口见 ARCHITECTURE，取舍见 DECISIONS / TOUR。
- TOUR-2 完成。锁定的 electron-builder 26.18.0 生成 `release/final/时屿 Setup 1.1.1 x64.exe`，391601416 字节。白名单离线组件自检通过。在隔离中文空格路径安装，版本 1.1.1.0，2 项真实安装版 E2E 通过，卸载退出码 0。未签名，本次未重跑独立 OCR/语音识别操作。
- GitHub Latest 为 windows-v1.1.1，指向 82923c3。附件 SHA-256 与本地一致（e5a00ebb06ba908788f51dd833eae1be2b4c98d0f2fd32d3ebe88346e89135f5）。匿名首页已包含直接下载链接，匿名分段请求返回 206、MZ 和预期总长度，未完整拉回文件。无在途与阻塞。

## 近期里程碑

- AT · 2026-12-15，桌面个人主页四视图演示和退出恢复已推送 002f42b，验证与交接见 16f00c1，保留原 stash。
- GH-LATEST · 2026-12-15：桌面、安卓、iOS 源码推送至 main d2f6f7e，验证记录见 23a8e89。
- IOS · 2026-12-15：独立分支 `codex/shiyu-ios-20261215` / `a92738c`；Actions Run `49432558926` 的 iOS 模拟器测试与 arm64 Release 打包通过，IPA 已在 `shiyu-ios-latest` Release。本机 `release/时屿-1.1.0-ios.ipa` SHA-256 `3C586EB6F174E4C2F1D22E6159D83C2CF1BE08C48D1228A951D7A76B039192D5`。未实测实体 iPhone 自签；入口见 docs/ios.md。
- CAP / 安卓 · 2026-12-15：截图、通知筛选、纯透明小黑洞、设置和底部监控站完成；安卓单测 45/45、设备测试 3/3，模拟器图文拖入与选区解析通过。已交付 `release/时屿-1.1.0-android.apk`，SHA-256 `5EC00364021538A23F94353916FED8D3CB7FD26A3348BCDBC5BAB1858E9679B3`。未测实体真机及真实微信/QQ；入口见 docs/android.md。
- API / WIN · 2026-12-15：连接设置及 Windows 安装器完成；独立桌面分支 `codex/shiyu-desktop-20261215` / `74763ed` 已推送。类型、构建、1654 项 Vitest、8 项 Python、源码离线 E2E 4/4、真实安装版 E2E 5/5 均通过。含中文空格路径安装、无控制台直启与卸载保留资料已验收；未签名的 `release/时屿 Setup 1.1.0 x64.exe` SHA-256 `B1C8DB71312DC1DF920A219685898B8580345A420C55147F4DD0FA89A6B19ED2`。日志在 Local/Temp/pa-connection-2196ed3-0037/；决定见 API、WIN-2–3。
