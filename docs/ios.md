# 时屿 iOS 端（IPA）使用与构建说明

适用于 `mobile/ios-assistant/`（时屿 iOS 原生 SwiftUI 工程，最低系统 iOS 16.0，支持 iPhone 与 iPad）。

## 功能概览

- **四栏主界面**：星云日程（含全周日程表、小行星带、视角切换、演示星系、快捷录入）、目标（进度条与里程碑勾选）、监控站（GitHub / RSS / 公开网页 SHA-256 变化监测 + 电脑监控站互通 + 最近黑洞采集）、设置（小黑洞偏好、五套字体风格与四档字号缩放、跨网电脑互联、二次确认清空全部本地数据且重启不回填示例）。
- **无卡片纯透明小黑洞（图片与文字）**：
  - 应用内屏幕边缘悬浮一颗无卡片边框、真 RGBA 透明的纯小黑洞，支持拖动吸附左右屏边、原生拖放文字/图片、点按吸入剪贴板、长按选图。
  - **系统分享扩展（「分享 → 时屿黑洞」）**：在微信、QQ、Safari、相册、备忘录等任意应用中截屏或选中文字，点击「分享 → 时屿黑洞」，透明浮出纯小黑洞（无卡片外壳），把截图或文字碎片拖入黑洞触发吞噬动画即可离线提取日程并写入日程库，或一键交由已配对电脑 AI 解析。
  - **快捷指令 / 轻点背面 / 操作按钮（AppIntents）**：内置「剪贴板喂给时屿小黑洞」「文字喂给时屿小黑洞」「选图喂给时屿小黑洞」，可在 iOS「设置 → 辅助功能 → 触控 → 轻点背面」或操作按钮中一键触发。
- **桌面同源 AI 与离线能力**：
  - 离线通过 `JavaScriptCore` 运行从 `src/shared/parse/capture.ts` 打包的 `capture.js`，图片文字识别采用 iOS 原生 `Vision` 框架（离线中英文 OCR）。
  - 跨网电脑互联沿用与桌面端及安卓端字节级一致的 HMAC-SHA256 CTR + HMAC 端到端加密协议（EMQX / HiveMQ / Ntfy 中继自动切换），在「电脑互联」填入桌面配对码即可调用电脑当前配置的 AI 并同步日程与监控站。
- **iOS 平台边界说明**：由于 iOS 沙盒限制，不支持在其他应用上层常驻第三方全局悬浮窗或后台读取微信/QQ 通知，推荐使用「分享 → 时屿黑洞」与「轻点背面 / 快捷指令」作为跨应用快捷入口。

## 安装 `.ipa`

交付包位于 `release/时屿-1.1.0-ios.ipa`（同步发布于 GitHub Release `shiyu-ios-latest`）。该包为未签名的 `arm64` Release IPA（内含主程序 `Shiyu.app` 与分享扩展 `ShiyuShareExtension.appex`），可通过以下任一方式自签安装到 iPhone / iPad：

- **AltStore / SideStore / Sideloadly**：直接导入 `.ipa` 并使用个人 Apple ID 签名安装（主应用 + 分享扩展共占 2 个 App ID，满足免费账号 3 个上限）。
- **TrollStore**：直接永久安装。
- **Xcode**：在 Mac 上执行 `cd mobile/ios-assistant && xcodegen generate` 打开 `Shiyu.xcodeproj`，选择自己的 Team 后直接真机运行或 Archive 导出。

## 构建与测试

工程由 XcodeGen（`mobile/ios-assistant/project.yml`）管理，并配套 GitHub Actions 流水线 `.github/workflows/build-shiyu-ios-ipa.yml`（`macos-latest`）：

1. 使用 `esbuild` 将 `src/shared/parse/capture.ts` 打包为 `mobile/ios-assistant/Resources/capture.js`。
2. 运行 `xcodegen generate` 生成 `Shiyu.xcodeproj`。
3. 在 iOS 模拟器上运行 `xcodebuild test` 执行 `ShiyuCoreTests`（覆盖加密协议、MQTT 编解码、`JavaScriptCore` 桌面同源解析、监控站解析、冲突检测与数据清空）。
4. 编译 `arm64` Release 包并打包输出 `Shiyu-1.1.0-ios.ipa`。
