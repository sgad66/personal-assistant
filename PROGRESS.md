# 开发进度

## 最新检查点

- 2026-12-16 北京时间（Asia/Shanghai）。Desktop/sophomore_1/personal_assistant，main，基准 623eca0。接手已有 STORE、ORG、README 本地改动。按用户要求提交并推送，验收为本地分支与 GitHub main 一致，工作区干净。
- 已分组核对 76 个新旧路径。历史补丁及两份合并记录原样归档，两个启动入口留在根目录。仓库内未加入用户资料。提交和入口见下方里程碑。
- 本地 npm run typecheck、npm run build、npm test -- --maxWorkers=3 --minWorkers=1（177 个文件、1662 项）及独立资料下的 storage-settings.spec.ts 通过。快捷方式入口调整后 6 项启动器测试和菜单实测通过。首次复查类型的退出码未保留，重跑结果为 0。28 份 Markdown 的 353 个本地链接及锚点通过检查，git diff --check 通过。
- Android 与 iOS 共用的解析脚本打包前后哈希一致。Gradle 8.14.3 下载超时，8.13 离线 :app:bundleCapture 通过。未验证移动真机或重发安装包。检查记录见 %TEMP%/shiyu-layout-623eca0。
- 已将 623eca0..baa9953 正常推送至 origin/main。Git 直连超时，单次命令沿用系统代理，未改 Git 配置。git ls-remote origin refs/heads/main、origin/main 与 HEAD 均为 baa9953。核验时仅余 PROGRESS.md，随本条记录另行提交推送。无代码待处理、无在途构建。恢复时用 git status --short --branch 与 git ls-remote 确认最新文档提交，其他事项见 [待办](TODO.md)。

## 近期里程碑

- README · 2026-12-16，baa9953 补充首页功能、亮点与两张示例成就截图，详细用法见 [使用指南](docs/usage.md)。
- ORG · 2026-12-16，14fc2f6 整理 TypeScript 配置、批处理、构建路径及历史材料，入口见 [开发指南](docs/development.md)。
- STORE · 2026-12-16，b7c4b8c 增加桌面存储管理与迁移。用户启动后已验证切换，保留原目录，设计见 [D3](DECISIONS.md)。
- MAT / MOB · 2026-12-16，初赛材料更新与移动核查同步完成，提交 a67a284、623eca0，交接见 docs/contest-preparation.md。
- MOB · 2026-12-16，[移动核查](docs/mobile-sync-audit.md)及 MOB-1/2 已推送 85839fc。100 项 Vitest 和 45 项 JVM 测试通过，未验真机。隔离脚本与日志见 %TEMP%/shiyu-sync-audit-af922d9。
