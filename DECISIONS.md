# 有效技术决策

## D1 · 开发交接（2026-12-13）

用户要求跨会话恢复且应用行为不变。使用项目根目录的 Markdown 和 [AGENTS.md](AGENTS.md) 阶段写回规则，不引入运行时代码、依赖、钩子或定时任务。Git 提交与工作树状态用于校准记录。突然断电或无预警中止只能恢复到已落盘的工作。

## 现有实现约束

以下是从当前源码核实的选择和影响，未推定历史讨论过程。路径从 `src/` 起算。

| 编号 | 选择与影响 | 核对入口 |
| --- | --- | --- |
| D2 | 窗口开启上下文隔离、禁用 Node 集成。通过 preload 暴露有限 API，扩展跨进程能力时同步核对通道、桥接、主进程校验与测试。 | `main/index.ts`、`preload/index.ts`、`shared/ipc-contracts.ts` |
| D3 | 默认复用桌面“个人助理共享”下的 `data/`，方便跨源码目录保留资料。主数据由 DataStore 以临时文件替换 `data.json`，好友节点独用 sql.js 的 `social.sqlite`，部分界面状态存 localStorage。迁移、备份和清理要分别核对。 | `main/shared-storage.ts`、`main/storage/data-store.ts`、`main/social/runtime.ts` |
| D4 | 应用对话组合滚动摘要、近期消息、相关记忆、目标及后续日程，按预算裁剪。删除消息等操作需检查旧摘要是否失效。 | `main/services/context-assembler.ts`、`conversation-summary-service.ts`，回归见 `tests/integration/context.spec.ts` |
| D5 | 主进程向主窗口和浮窗广播同一计时，时长上限由共享常量控制。用起始时长和剩余时间计算进度，日程从点击时起算，暂停不消耗进度。像素主题在室内切景时保留已匹配的事项动作。山道与室内切换或事项未匹配时采用所选场景动作，避免桌椅出现在山路上。 | `main/focus-timer.ts`、`shared/focus-timer.ts`、`renderer/focus/` |
| D6 | 经典与星云复用部分组件，像素风格有独立分支。通用组件用 `usesClassicComponents` 判断，星云场景仍有独立渲染。引导定位使用可见性检查，避免固定定位元素被 `offsetParent` 误判。 | `renderer/stores/preferences-store.ts`、`renderer/components/onboarding/OnboardingTour.tsx` |
| D7 | AI 凭据优先使用 Electron safeStorage，不可用时可能回退到仅作 Base64 包装的 PlainFileVault。好友私钥在系统加密不可用时会报错。两条路径的保密保证不同。 | `main/index.ts`、`main/ai/credential-vault.ts`、`main/social/runtime.ts` |
| D8 | 目标页先预览计划，确认才保存。对话建议存为待确认草稿，避免切换页面后丢失。确认后步骤固定顺序，以勾选数占比四舍五入，全部完成才停止。未配置模型或生成失败时明确提示模板来源。旧无步骤目标按原逻辑处理，避免重算历史记录。 | `main/services/goal-service.ts`、`shared/goals/plan.ts` |
| D9 | 三套专注页共用计时与操作，经典用暖金衬线、大圆角和细线，像素用点阵数字、阶梯边与分段进度，星云用细字、渐变和轨道刻度。人物与画面共用构图和时钟，动作按种子与时间取样，避免暂停漂移。日常动作限制单帧跨度，结束伸展按窗口可见时间推进，避免掉帧时长时间举手。手和工具共用接触点，握法切换保留单一实心手型，按远手、翻页、上身、近手、前景顺序遮挡。人物开关沿用本地场景偏好，纯色时不加载人物。 | `renderer/focus/`、`renderer/styles/focus-*.css` |
| D10 | 自查沿用 pa-home-assignments-v1。重新拆解保留勾选、关联与手动项，查漏独立于任务和回执。旧摘录与 AI 引文按上下文排除目录、原理和他人汇总，分条保留个人要求的连续原文，定位允许空白差异。混合要求拆开后不套用整句判定。提交稿纯文字由用户主动提供，稿件与结果仅在本次弹窗展示。实际附件、截图、提交状态由用户核对。仅对 DeepSeek 关闭拆解和查漏的思考以保留输出额度。 | DeliveryCheck、delivery-notes、delivery-model、llm-provider |
| D12 | 监控站默认手动、仅站内更新。页面按来源分区，普通 RSS 和仓库共用动态筛选，公众号 RSS 和全称账号共用推文展示，沿用 wechat 标识，无需迁移。connectors.json 保留频率、通知、最近整站检查时间、未读标识和公众号最新文章。定时或整站检查只用已登录账号，首次建立基线，每批合并提醒，站内模式不转收件箱。进入可见页面按标识清红点，独立于 PR 已读。GitHub 分页取开放 PR，按链接与更新时间记录本站已读，默认分支仅查最新提交。微信读书用全称匹配公众号，目录及原文身份检查通过后才保存账号到 connectors.json，每次查询刷新目录和详情。同篇已核实时间按账号复用，无法核实时标注目录时间。共享登录仅用系统加密写入 weread-session.enc，无法加密时只保留在内存。取消扫码与退出不删除登录，主动断开或授权失效时清除。不操作桌面微信或读取第三方看板。 | monitor-source、connector-service、weread、weread-session |
| D11 | pa-focus-progress-v1 按会话保存剩余毫秒和累计专注。复用 D5 的 durationMs。同名步骤至少两条确认记录，最多取最近五条的中位数。 | focus-progress、ReviewBook |
| W1 | 桌面周视图按 eventId 记录反馈。完成沿用管家 completedEvents，部分完成、未完成和说明存本机 concierge.eventFeedback。清除恢复为未反馈。与原备注、提醒和改期独立，说明不发给复盘模型。 | schedule-service、concierge/inbox、WeekFeedback |
