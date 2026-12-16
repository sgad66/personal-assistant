# 时屿

**时屿是一款本地优先的 AI 日程助手。** 把班级群里的通知截图拖进对话，核对时间和地点，就能加入周日程。准备课程答辩时，你还可以拆解目标、记录每次专注的进度，交稿前再按老师的要求逐项自查。

**[下载 Windows x64 安装包 · v1.1.1](https://github.com/sgad66/personal-assistant/releases/download/windows-v1.1.1/Shiyu-Setup-1.1.1-x64.exe)**　[项目亮点](#项目亮点) · [使用指南](docs/usage.md) · [运行源码](#从源码开发) · [手机端](#手机端) · [代码入口](#项目结构) · [参赛材料](materials/README.md)

## 基本功能

| 日常场景 | 桌面端功能 |
| --- | --- |
| [把通知变成日程](docs/usage.md#对话) | 发一句话、一段语音或一张截图。一次收到多项安排时，逐条勾选要保留的事项，补齐缺失的信息。 |
| [安排这一周](docs/usage.md#周日程) | 在时间轴、列表和每日概览间切换，查看冲突、设置提前提醒，事后记录完成、部分完成或未完成。 |
| [把目标拆成小步](docs/usage.md#目标) | 让 AI 拟一份计划，自己调整步骤和跟进时间。每勾完一步都能看到进度变化。 |
| [专注后接着做](docs/usage.md#专注模式) | 从日程或待办开始计时，时屿会按任务匹配专注场景。暂停时记下进度、资料位置和下一步，回来后接着做。 |
| [集中查看新消息](docs/usage.md#监控站) | 在监控站查看校园网站、GitHub、RSS、公众号和邮件更新。看到相关的网站通知，可以核对原文后加入待办。 |
| [约同学一起讨论](docs/usage.md#多人邀约) | 在可信局域网分享临时链接。同学用浏览器填写空闲时间、预算和地点偏好，时屿汇总出可行方案。 |
| [回顾一天或一周](docs/usage.md#记忆与日常回顾) | 在复盘日记书里写手记、生成 AI 复盘，对照每一步的预计耗时和实际用时。助手也能按时在对话里发来每日和每周回顾。 |

还可以在[长期记忆](docs/usage.md#记忆与日常回顾)里管理偏好，按自己的习惯搭配[看板组件](docs/usage.md#自定义看板)，或用[插件](docs/usage.md#插件)扩展复盘、数据导入和监控功能。

## 项目亮点

### 为什么空出一小时，却排不下一小时的组会？

> 明天下午三点半到四点半开组会。

假设明天 15:00–16:00 有设计评审，17:00–18:00 要整理资料。收到这条消息后，时屿先问你哪一项要保留原时段。

如果你选择保留评审，16:00–17:00 虽然空着，开完会却没有转场时间。时屿会跳过这段空档，建议 **18:10–19:10** 开会。你可以说「换个时间」，确认后才会写入日程。

### 交稿前，分清要交什么、怎么交

在待办的[交付检查](docs/usage.md#交付检查)里导入实验指导书，点「AI 拆分清单」。文字模型会把「写实验报告」「提交源代码」列成可勾选的任务，把「压缩包按学号命名」「附运行截图」列为注意事项。点一条就能回到原文。写完后还能对照报告正文查漏，附件和提交结果由你核实。

### 下课去取快递，哪趟最顺路？

在待办里记下「去南门驿站取快递」，填好办理时长。时屿会结合已有日程和保存的步行路线，建议哪次出门可以[顺路办完](docs/usage.md#顺路安排)。没有匹配路线时，它会从未来七天的空档里找时间。

### 把完成记录变成一片星空或一座岛

点击头像进入[个人主页](docs/usage.md#个人主页)，可以在「时间地质」里按日期剖开地层，或在「人生造物」里回放作品的生长过程。点选画面中的元素，还能查到它对应的完成记录。

下面两张截图使用同一组 **36 条示例记录**。其中「举办个人作品展」在星云主题里是星图中央的奇点，在像素主题里则让岛上迎来了一条青龙。

| 星云主题 · 成就星图 | 16 位像素主题 · 像素世界 |
| :---: | :---: |
| ![成就星图演示，中央奇点对应举办个人作品展](docs/images/achievement-atlas.png) | ![像素世界演示，举办个人作品展后青龙出现在岛屿上空](docs/images/achievement-world.png) |

### 离线也能录入，识别结果可以追溯

Windows 安装包内置[离线文字解析、图片识别和语音转写](docs/offline-ai.md)，无需 API Key 即可使用。对时间有疑问时，可以打开[日程与来源凭证](docs/usage.md#隐私与来源)核对高亮原文。截图仍在且有识别坐标时，还能看到对应的原图区域。

文字、图片和语音可以分别选择本机或云端服务。使用云端模型前，请在[连接设置](docs/usage.md#接入或切换服务商)核对处理方式。「交付检查」的 AI 查漏会将要求和你提供的稿件文字交给所选模型。

## 在 Windows 上安装

支持 Windows 10 / 11 x64。安装包未签名，可在[发布页](https://github.com/sgad66/personal-assistant/releases/tag/windows-v1.1.1)核对 SHA-256。升级前从系统托盘退出时屿，运行安装程序，之后从桌面或开始菜单打开。

首次使用可以在「今天」输入「明天下午三点在图书馆开组会」，到「对话」核对结果。需要云端模型时再配置[文字、图片或语音服务](docs/usage.md#ai-配置说明)。

> **资料位置**　新装默认使用 `%LOCALAPPDATA%\时屿数据\data`。已发布的 1.1.1 在本机没有资料时可能沿用旧桌面目录。当前源码已加入[存储管理](docs/usage.md#存储管理)，可以查看用量、更改位置和清理网页缓存。

## 从源码开发

**直接运行 Windows 源码版**　下载并解压完整仓库，双击根目录的 [启动个人助理.bat](启动个人助理.bat)。首次启动会检查运行环境，可能需要联网下载依赖和离线组件。[其他启动模式与环境检查](docs/development.md#源码启动器)在 `scripts/launcher/`。

**创建桌面快捷方式**　双击根目录的 [桌面快捷方式.bat](桌面快捷方式.bat)，输入 `1` 后回车。以后双击桌面上的「时屿」即可启动。

**修改桌面代码**　在新检出的仓库根目录使用 Node.js 22+ 和 npm 10+。已用批处理启动过的目录可能共享依赖，请先看[开发环境说明](docs/development.md#本地开发)，避免重复安装覆盖其他版本。

```powershell
npm ci
npm run dev
```

提交前运行 `npm run typecheck`、`npm test` 和 `npm run build`。开发调试建议使用[隔离资料](docs/development.md#本地开发)。[构建安装包](docs/development.md#构建-windows-安装程序)还需要准备离线组件和 Windows 运行库。

## 手机端

在手机上看到改课通知时，Android 用户可以把截图缩略图拖入屏幕边缘的「小黑洞」，iOS 用户可以通过「分享 → 时屿黑洞」送入截图或文字。核对识别结果后，就能在手机周表里查看安排。

| 平台 | 主工程 | 使用与构建 |
| --- | --- | --- |
| Android | [Kotlin · Jetpack Compose](mobile/android-assistant/) | [截图、通知与 APK 构建](docs/android.md) |
| iOS | [SwiftUI](mobile/ios-assistant/) | [安装与签名说明](docs/ios.md) · [未签名 IPA](https://github.com/sgad66/personal-assistant/releases/tag/shiyu-ios-latest) |

在电脑「更多 → 手机互通 → 跨网互联」获取配对码。手机采集的日程目前保存在手机上。Android 可拉取电脑本周日程，iOS 仍有日程同步和监控站接口问题。详见[两端功能与同步范围](docs/mobile-sync-audit.md)。

## 项目结构

桌面端使用 Electron、React 和 TypeScript。从[开发指南的代码入口](docs/development.md#代码入口)可以按功能定位页面、服务和测试。

| 要做什么 | 从这里开始 |
| --- | --- |
| 改桌面界面 | [应用入口](src/renderer/App.tsx) · [页面](src/renderer/pages/) · [组件](src/renderer/components/) |
| 改桌面行为 | [主进程](src/main/index.ts) · [服务装配](src/main/app-context.ts) · [业务服务](src/main/services/) |
| 在界面与主进程之间传递数据 | [预加载桥接](src/preload/index.ts) · [IPC 契约](src/shared/ipc-contracts.ts) · [处理器](src/main/ipc/) |
| 改多端共用的解析规则 | [共享代码](src/shared/) · [手机采集解析入口](src/shared/parse/capture.ts) |
| 检查和打包 | [npm 命令](package.json) · [TypeScript 配置](config/) · [测试](tests/) · [安装脚本](scripts/installer/) |
| 开发插件 | [插件指南](docs/plugins/README.md) · [监控插件](docs/monitor-plugin.md) · [示例](examples/) |
| 参与协作 | [文档目录](docs/README.md) · [开发与验证](docs/development.md) · [模块导航](ARCHITECTURE.md) · [协作约定](AGENTS.md) |

`mobile/` 中的两个 Konbini 工程是独立的小票应用。[StudyRoom](StudyRoom/) 保存独立的学习场景制作源码。历史合并记录与比较补丁见 [docs/archive/](docs/archive/)。

许可协议按 [package.json](package.json) 标注为 MIT。
