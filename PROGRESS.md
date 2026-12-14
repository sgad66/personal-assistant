# 开发进度

## 最新检查点

- 2026-12-14 北京时间 · 邮箱截图续查，main / 1051706。新截图命中权限提示，但前版 disabled 匹配过宽，不能单凭该提示断言学校封禁 IMAP。收窄 email-errors.ts 仅明确 IMAP disabled 才报服务限制，LOGIN disabled 归认证拒绝，临时不可用归重试；两项回归新增，npm test -- tests/unit/email-errors.spec.ts tests/integration/connectors.spec.ts --no-cache --maxWorkers=2 --minWorkers=1 全部 14 项通过，diff --check 通过。前轮类型和构建已过，本轮仅正则与提示、测试变更。未实际连接用户邮箱、未访问凭据、未提交推送，保留并行合并状态。下一步 MAIL-1：同配置在独立邮件客户端做对照，区分账号服务限制和助手兼容问题。无在途操作。


- 2026-12-14 北京时间 · 邮箱错误诊断，main / 1051706。用户确认使用授权码且 IMAP 已开；新增 email-errors.ts 分类结构化认证、响应码、网络和安全策略错误，connector-service 两个入口传完整异常，固定中文提示不回显响应或凭据；新增 email-errors.spec.ts 四例。未更改认证配置，未使用真实凭据。接手已有并行合并，保留冲突索引及他人改动，未提交或推送。四项测试和连接器八项通过，build 通过；首轮测试缓存写入 EPERM，改 --no-cache 跑全量。typecheck 与 build 通过；全量 --no-cache 结果 1156 通过、16 失败：13 项本机网络 EACCES、1 项连接测试超时、launcher-shared 符号链接 EPERM、local-ai 标题期望差异。四项新增及连接器八项均通过，未扩大修复无关模块。无在途操作。后续入口 TODO MAIL-1。


- 2026-12-14 15:04 北京时间 · 网站监听 WS7–8，personal-assistant-main / main / e8fb9c5（起点 1051706）。已完成。并行合并 2d99b29 后 e8fb9c5 自动保存主体，工作树补 website-browser、网站桌面测试与交接。原因和方案见决策 WS 认证。独立资料实测真实认证页连续两次显示二维码、扫码连接 101、切换密码输入控件可用、取消无会话。学校横幅有加载失败，未输入实际账号，认证后用模拟站。%TEMP%/pa-ws-login-1051706/ 下 again、build4、type4、site4、final 通过（构建、类型、网站 12 项、监控站桌面 5 项）。重试补丁前全量 npm test -- --maxWorkers=4 --minWorkers=1 通过 1176 项。Git 排除会话，diff --check 通过。无阻塞和在途，旧版从托盘退出重启，监控站打开网站登录。 保留并行交接，无手动提交推送。

- 2026-12-14 北京时间 — 用户要求 push GitHub；personal-assistant-main / main / 7947220。接手时存在 PROGRESS.md、TODO.md 及网站模块 website-browser.ts、website-rules.ts、shared/website.ts 未提交改动，已查看普通与暂存 diff（暂存为空），保留进行中的网站工作。git fetch origin 失败：.git/FETCH_HEAD Permission denied；git push origin main 失败：本机代理 127.0.0.1 无法连接；单次禁用代理重试 push 失败：无法解析 github.com。未修改代理配置、未提交、未成功推送、未合并或强推，无在途操作。此前记录双方 main 分叉，网络与元数据写权限恢复后须先 fetch 核对并保留双方变更，再验证提交与推送。

- 2026-12-14 北京时间 · personal_assistant / main，基线 1054338。插件市场 MK1–4、使用指南 G1–2、模块定位 GP1–3 完成，按要求一并提交并推送 origin/main。恢复时用 `git log -1 --oneline` 和 `git ls-remote origin refs/heads/main` 核对提交及推送结果。
- 验收入口见 ARCHITECTURE「插件市场」、PageHelp 和 D21–22。八类插件、9 个内置示例、社群分享和开发文档已接入。37 类指南保留文字首屏，按当前可用模块高亮，关闭还原滚动和焦点。修复切页动画导致的定位遗漏和小浮窗遮挡。
- `npm run typecheck`、`npm run build`、`npm test`（148 文件 1149 项）通过。隔离 Playwright 市场等 11 项、桌面回归 6 项通过，调整快速切页用例类型后复测指南 2 项通过。隔离 Electron 核对 37 类指南，抽验三种主题、两种导航、窄屏、310×154 浮窗和 8 页快速切换。日志见 %TEMP%/pa-guide-position/ 与 %TEMP%/pa-market-*。未穷举自定义布局和数据组合。市场用模拟更新，未发布外部服务。

- 2026-12-14 11:21 北京时间 · 个人成就 AT · personal-assistant-main / main / d53c58d（起点 cb20a83），保留并行 StudyRoom 与交接记录。AT1–3 完成。入口、双视图与统计规则见 ARCHITECTURE、DECISIONS 的 AT 和 README 个人主页。既有自动同步 0c95736、17be968、9a54b49、d53c58d 含主体，工作树补 renderer/profile 下 mesh、strata、renderer、两项着色器、profile-art 测试及交接。npm run typecheck、npm run build、npm test -- --maxWorkers=4 --minWorkers=1（1152/1152）、npm run e2e -- tests/e2e/profile.spec.ts 通过，隔离实测切换、点选、头像、回放、剖切、撤销、三主题、窄窗和重启。%TEMP%/pa-atlas-cb20a83/{type6,build6,all6,e2e6,preview6,capture6,decode}.log，含实机图及 14 秒 MORPH-STRATA.mp4，336 帧解码通过。未访问实际资料，缺失时间或已清理记录参见使用说明。无在途或阻塞。已运行的旧版需从托盘退出重启，点击导航栏头像。 未手动提交推送。

- 2026-12-14 10:48 北京时间 · 学习陪伴片 FLIP-1 完成，FLIP-2 已初步贯通。StudyRoom/src 下 python -m turn.check 120 帧通过，手指接触误差 <1e-6。新建 surface、knit、hand、render、stage 等，袖 29008 顶点，手 6475 顶点，指蹼共边；python -m turn.stage 已出 work/turn/test*.png。首版接肩有圆形拼接痕迹，改用衣身与锁骨联动并让发丝盖住袖子，work/turn/yoke*.png 改善。待迭代捏页手型、腕部、袖褶及纸页边缘，补多姿势绘制、最终验证和视频。无在途操作。 位置 personal-assistant-main / main / 0c95736（重构基准 3c87e80）。接手时已有前轮 StudyRoom 及并行网站开发，保留并行变更。本轮仅 StudyRoom/ 与开发记录，未手动提交推送，大型工程素材仅本机。
- 2026-12-14 10:21 北京时间 · 入口调整 C5 完成，personal-assistant-main / main / 041e656（接手时 3c87e80，已有自动同步并行网站与素材）。侧边栏和专注页共用 `components/ShieldSwitch.tsx`，保留盾牌设置入口。变更见 Sidebar、FocusPage、topbar-layout、context-assistant 桌面测试及 README、架构、需求和本检查点。npm run typecheck、npm run build、npm test -- --maxWorkers=4 --minWorkers=1 全部 1144 项、npm run e2e 的待办排期及从选中周 2 项通过。隔离 Electron 复查按键恢复、切页同步、374×349 及另五种尺寸和完整重启，日志 %TEMP%/pa-shield-041e656/{types,build,tests,desktop,restart}.log 及 shots。仅本地保存，未手动提交推送，保留并行工作。无阻塞或在途操作，原实例从托盘退出后重启可用。

## 近期里程碑

- ff18a0d · 监控插件 v1 和老番茄示例已推送，实测公开接口、类型、构建、1144 项测试及监控站桌面 3 项通过。
- 3c87e80 · C1–4 完成，入口及日程建议见 D11、C3。类型、构建、1144 项及桌面 6 项通过。北京天气实查，恶劣天气及高德模拟，见 %TEMP%/pa-context-e7398b9/。
- 1c63e38 起 · 邮件 E1–3 与高德 M1–3 完成，D16、D11。含本地邮件收尾。类型、构建、1131 测试及两组各 2 项桌面测试通过。未用真实账号或 Key，日志见 %TEMP%/pa-{station-mail,amap}-e18c78c/。
- e18c78c · 录入排障 A1–8 完成。类型、构建、1126 项测试、17 项桌面测试与 3 项 OCR 测试通过。对照见 %TEMP%/pa-input-0199ae5/compare.html。
- 3ccddb7 · F37–38 专注 UI 和收尾测试已同步，三主题 54 状态及 24 组对照见该提交检查点、D18 和 %TEMP%/pa-focus-ui-a688a0/compare.html。
