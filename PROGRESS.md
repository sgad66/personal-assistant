# 开发进度

## 最新检查点

- 2026-12-14 15:41 北京时间 · 网站 AI，personal-assistant-main / main / 0b9e51d（起点 f68e27e，含并行关键词筛选）。WS-AI1–3 完成。目标为每站按需复用助手文字模型，语义筛选、摘要、凭据隔离与本机回退，见决定 WS-AI 及架构。自动提交 0b9e51d，后续模型名称、改网址重置、长文附件节选和标签修正留在 website-ai、website-monitor、website-notices、WebsiteMonitor、对应单测和桌面测试及文档。npm run typecheck、npm run build、npm test -- --maxWorkers=4 --minWorkers=1（1191 项）、npm run e2e -- tests/e2e/website-monitor.spec.ts（2 项）及 diff --check 通过。证据见 %TEMP%/pa-web-ai-2e0fbb4/{type3,build2,all1,desktop3}.txt。桌面已验证模拟登录、切换文字模型、摘要、隐私和窄窗，未使用真实账号或在线模型。无在途或阻塞，实际启用入口为重启后在监控站点「设置助手 AI」。本轮未手动提交或推送。

- 2026-12-14 15:17 北京时间 · 双功能合并，personal-assistant-main / main / 2e0fbb4（起点 230a368）。INT-1–3 已完成，189f035 合入 18b3ef8，2e0fbb4 合入 dd14409，两分支均已通过 git merge-base --is-ancestor 核验。入口见架构「日程与待办辅助功能」，新增跨功能旧确认卡保护测试。类型、构建、全量 1187 项和 diff --check 通过，桌面 7/8 含两个功能均通过，UI-N2 与原版对照相同。见 %TEMP%/pa-integrate-230a368/{type2,build2,all2,desktop2,baseline}.txt。无本任务在途或阻塞。保留并行网站筛选和原工作区，两个合并已在本地提交，未手动推送。

- 2026-12-14 10:48 北京时间 · 学习陪伴片 FLIP-1 完成，FLIP-2 已初步贯通。StudyRoom/src 下 python -m turn.check 120 帧通过，手指接触误差 <1e-6。新建 surface、knit、hand、render、stage 等，袖 29008 顶点，手 6475 顶点，指蹼共边；python -m turn.stage 已出 work/turn/test*.png。首版接肩有圆形拼接痕迹，改用衣身与锁骨联动并让发丝盖住袖子，work/turn/yoke*.png 改善。待迭代捏页手型、腕部、袖褶及纸页边缘，补多姿势绘制、最终验证和视频。无在途操作。 位置 personal-assistant-main / main / 0c95736（重构基准 3c87e80）。接手时已有前轮 StudyRoom 及并行网站开发，保留并行变更。本轮仅 StudyRoom/ 与开发记录，未手动提交推送，大型工程素材仅本机。

## 近期里程碑

- f68e27e · 北邮关键词变更即检查，显示读取量与近期标题。独立桌面认证与完整回归已在 WS-AI3 复核通过。
- 230a368 · 北邮登录重试收尾。真实认证页可切换扫码和密码，模拟登录和监控站桌面测试通过。详见决策 WS 和该提交检查点。
- 2d99b29 · 整合插件市场、页面指南、邮箱错误提示和网站监听。邮箱待实际重连，见 MAIL-1。
- d53c58d · 个人成就和时间地质。回放、剖切、三主题、窄窗和重启已验证，见 AT。
- 041e656 · 专注护盾入口 C5，桌面联调见 230a368 检查点。
