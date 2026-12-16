# 开发进度

## 最新检查点

- 2026-12-16 北京时间（Asia/Shanghai），personal_assistant / main。按要求先拉取、再推送。git pull --ff-only origin main 将 af922d9 快进到 fc6dd39。恢复本地变更时仅 PROGRESS.md 有冲突，已合并本地进度与远端教程记录。原有 stash 保留。
- 移动核查见近期里程碑。材料提交 a67a284 包括 01–06 Word 与同名 PDF、索引、计时脚本、[团队准备清单](docs/contest-preparation.md)和相关协作记录。保留原模板选项与配色。07、报名私件和应用逻辑未改。
- %TEMP%/shiyu-contest-af922d9 的 verify.py placed 已核对 52 页与链接，计时脚本三组断言通过。拉取后 12 份文件与审校稿逐字节一致。共享 Node 22.14.0 下 npm run typecheck、npm test -- --maxWorkers=5 --minWorkers=1（176 个文件、1654 项通过）、npm run build 通过。日志见该目录的 publish。git diff --check 以 cr-at-eol 检查原有 CRLF 文件。
- 直连 GitHub 中断，改用系统代理单次执行 git push origin main，git ls-remote 核实远端为 a67a284。无在途操作或阻塞，本次交接提交仅更新本文件。未开展真机和学生试用。06 的交互记录、截图、个人收获与下次改进留空，后续仅凭真实记录补充。

## 近期里程碑

- MOB · 2026-12-16，[移动核查](docs/mobile-sync-audit.md)及 MOB-1/2 已推送 85839fc。100 项 Vitest 和 45 项 JVM 测试通过，未验真机。隔离脚本与日志见 %TEMP%/shiyu-sync-audit-af922d9。
- TOUR · 2026-12-15，18 章桌面教程与 Windows 1.1.1 已发布，代码 82923c3，安装、下载校验、测试及限制见 fc6dd39。
- MAT · 2026-12-15，初赛材料 01–06 和索引已推送 86727d6，验证记录见 af922d9，学生试用和真实设备验证待补。
- AT · 2026-12-15，桌面个人主页四视图演示和退出恢复已推送 002f42b，验证与交接见 16f00c1，保留原 stash。
- GH-LATEST · 2026-12-15：桌面、安卓、iOS 源码推送至 main d2f6f7e，验证记录见 23a8e89。
