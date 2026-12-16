# 开发进度

## 最新检查点

- 2026-12-16 北京时间，shiyu-release-1216，main 基准 372e422，接手干净。上线反馈 W01–04、A01–02 修复完成，随本次提交发布到 origin/main。恢复时用 git ls-remote origin refs/heads/main 与 git rev-parse HEAD 核对推送结果。
- 电脑端调整共享日期和标题解析、联网判断、会话日期纠错及前台提醒刷新。npm ci、npm run typecheck、npm run build、npm test -- --maxWorkers=3 --minWorkers=1（178 个文件、1669 项）通过。隔离资料的 Electron 窗口验证了非闰年日期纠正、保留时刻地点、标题中的提醒和闰年日程。
- Android 快捷输入在保存前确认同日期、时段和标题的重复安排。首页全周入口每次都打开七天模式。Gradle 8.14.3 离线 :app:assembleDebug :app:testDebugUnitTest 通过，47 项 JVM 测试。未在安卓真机复测，未重发安装包。其余事项见 [待办](TODO.md)。

## 近期里程碑

- README · 2026-12-16，baa9953 补充首页功能、亮点与两张示例成就截图，详细用法见 [使用指南](docs/usage.md)。
- ORG · 2026-12-16，14fc2f6 整理 TypeScript 配置、批处理、构建路径及历史材料，入口见 [开发指南](docs/development.md)。
- STORE · 2026-12-16，b7c4b8c 增加桌面存储管理与迁移。用户启动后已验证切换，保留原目录，设计见 [D3](DECISIONS.md)。
- MAT / MOB · 2026-12-16，初赛材料更新与移动核查同步完成，提交 a67a284、623eca0，交接见 docs/contest-preparation.md。
- MOB · 2026-12-16，[移动核查](docs/mobile-sync-audit.md)及 MOB-1/2 已推送 85839fc。100 项 Vitest 和 45 项 JVM 测试通过，未验真机。隔离脚本与日志见 %TEMP%/shiyu-sync-audit-af922d9。
