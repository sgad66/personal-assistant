# 时屿 iOS 使用与构建

[返回首页](../README.md) · [iOS 主工程](../mobile/ios-assistant/) · [下载未签名 IPA](https://github.com/sgad66/personal-assistant/releases/tag/shiyu-ios-latest) · [手机同步范围](mobile-sync-audit.md)

时屿使用 SwiftUI，支持 iOS 16 及以上的 iPhone 和 iPad。工程的部署版本见 [project.yml](../mobile/ios-assistant/project.yml)。

## 录入与查看

- 在「星云日程」切换视角、查看周表或快速录入。用「目标」管理里程碑，在「监控站」检查 GitHub、RSS 和公开网页。在「设置」调整字体、字号和小黑洞偏好。
- 在应用内把图片或文字拖入小黑洞，也可以点按读取剪贴板、长按选图。在其他应用中用「分享 → 时屿黑洞」传入文字或截图，核对识别结果后加入日程。也可用快捷指令。iOS 端没有跨应用常驻悬浮窗或微信、QQ 后台通知监听。
- 离线识图使用 Vision。日程解析通过 JavaScriptCore 运行从[共享规则](../src/shared/parse/capture.ts)打包的 `capture.js`。分享扩展先在本机识别，主应用与扩展的共享存储仍需在签名真机上验证。

## 连接电脑

在桌面「更多 → 手机互通 → 跨网互联」取得配对码，在手机的电脑互联设置中填写。主应用可以向已连接的电脑请求图文解析。

**手机新建的安排保存在手机上。** 当前源码中，iOS 拉取日程时可能跳过电脑记录，电脑监控站摘要接口也存在路径不匹配。请在目标设备上核对实际记录。详见[已核查功能和限制](mobile-sync-audit.md#电脑与手机能交换什么)。

## 安装 IPA

[GitHub 发布页](https://github.com/sgad66/personal-assistant/releases/tag/shiyu-ios-latest)提供 `Shiyu-1.1.0-ios.ipa`。这是未签名的 arm64 包，包含主应用和分享扩展。安装前需要为两者签名。使用 Mac 开发时，可在 Xcode 中为两个目标选择自己的开发团队，检查 App Groups 配置并在设备上验证分享流程。

## 构建与测试

[GitHub Actions 工作流](../.github/workflows/build-shiyu-ios-ipa.yml)在 macOS 上依次打包解析器、生成工程、执行模拟器测试、构建和归档 IPA。下面的命令供已安装 Node.js、XcodeGen 和 Xcode 的 Mac 在仓库根目录运行。首次使用全新检出时先执行 `npm ci`。

```sh
npx --no-install esbuild src/shared/parse/capture.ts --bundle --minify \
  --tsconfig=config/tsconfig.base.json --target=safari16 \
  --global-name=Shiyu --outfile=mobile/ios-assistant/Resources/capture.js
cd mobile/ios-assistant
xcodegen generate
open Shiyu.xcodeproj
```

在 Xcode 里选择模拟器执行 `ShiyuCoreTests`。工作流打包产物位于 `mobile/ios-assistant/build/Shiyu-1.1.0-ios.ipa`。只运行上述命令会生成并打开工程。
