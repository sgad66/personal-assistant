# 有效技术决策

## D1 · 开发交接（2026-12-13）

用户要求跨会话恢复且应用行为不变。使用项目根目录的 Markdown 和 [AGENTS.md](AGENTS.md) 阶段写回规则，不引入运行时代码、依赖、钩子或定时任务。Git 提交与工作树状态用于校准记录。突然断电或无预警中止只能恢复到已落盘的工作。

## ORG · 仓库入口

根目录保留编辑器与工具自动识别的 `tsconfig.json`、Electron Vite、Vitest、Playwright 配置。专项 TS 配置归入 `config/`，路径按新文件位置解析，保留别名和输出位置。移动端仍以同一份基础配置打包解析器。启动器 JS 校验纳入 `npm run typecheck`。批处理用同一个脚本选择图形或控制台启动，保留原有自动入口和快捷方式目标。历史比较文件放在 `docs/archive/`，补丁按原字节保存。

## MAT · 赛题一材料

用同一名学生在大学一天中的决定串联产品体验。对比已公开的同类能力，用试用设计检验学生能否说明调整理由、减少重复输入、复用同伴方法。模型整理、用户反馈、实际效果分别举证，区分本机社群、好友互联和文件分享，避免将合成数据或自动化测试写成用户收益。

## FILM · 学习陪伴片

固定机位适合多角度原画和分件骨骼，书页和窗帘单独算空间曲面，转头使用不同角度的脸部原画。保留无人物和无桌空景，供后续走动与遮挡。避免改动 D9 所述线上资源，素材和大文件仅本地保存，单独提供工程包。

翻书重构停用 `left.py`、`left_cels.py` 和 `paper.py` 的旧动作。原来先按时间推进书页再将平面手型贴到页边，腕肘没有共同的骨长和角度约束。改为手指闭合后控制书页，松手再切到纸张回落。保留原画与已确认静帧，不把旧版当成验收结果。

## 现有实现约束

跨来源合并在对话中提示，确认后在 pa-home-assignments-v1 建立或补充一条待办。收集箱和随想继续提供原记录。匹配要求不同来源与可识别的事项名或共同的明确时刻，有冲突的日期不合并。带时间的原文保留为来源，待办截止由用户确定。

短时建议优先选较早截止的可行待办。按当前设备筛除到场和电脑操作，优先用已保存的、能立刻做的下一步，否则只给可估时的本机规则步骤。建议内容标为私有对话上下文。

老师原话由用户录入，按报告类型复用为可勾选的个人检查。已知报告类型从任务标题或文件名识别，其他类型由用户填写。规则与原话仅在本机保存，重拆要求和 AI 查漏沿用原有数据范围。

以下是从当前源码核实的选择和影响，未推定历史讨论过程。路径从 `src/` 起算。

| 编号 | 选择与影响 | 核对入口 |
| --- | --- | --- |
| D2 | 窗口开启上下文隔离、禁用 Node 集成。通过 preload 暴露有限 API，扩展跨进程能力时同步核对通道、桥接、主进程校验与测试。 | `main/index.ts`、`preload/index.ts`、`shared/ipc-contracts.ts` |
| D3 | 源码版和安装版共用 `%LOCALAPPDATA%/时屿数据`。运行环境与位置配置留在本机，资料由设置选择。首次升级保留桌面原件，手动迁移在下次完整启动时复制，逐文件校验 SHA-256 后切换。新盘离线时停止打开，避免写入空账号。网站凭据沿用原有本机标识。主数据由 DataStore 以临时文件替换 `data.json`，好友节点独用 sql.js 的 `social.sqlite`，部分界面状态存 localStorage。迁移、备份和清理要分别核对。 | `main/shared-storage.ts`、`main/storage/data-store.ts`、`main/social/runtime.ts` |
| D4 | 应用对话组合滚动摘要、近期消息、相关记忆、目标及后续日程，按预算裁剪。删除消息等操作需检查旧摘要是否失效。 | `main/services/context-assembler.ts`、`conversation-summary-service.ts`，回归见 `tests/integration/context.spec.ts` |
| D5 | 主进程向主窗口和浮窗广播同一计时，时长上限由共享常量控制。用起始时长和剩余时间计算进度，日程从点击时起算，暂停不消耗进度。像素主题在室内切景时保留已匹配的事项动作。树下与室内切换或事项未匹配时采用所选场景动作，避免桌椅出现在树下。 | `main/focus-timer.ts`、`shared/focus-timer.ts`、`renderer/focus/` |
| D6 | 经典与星云复用部分组件，像素风格有独立分支。通用组件用 `usesClassicComponents` 判断，星云场景仍有独立渲染。引导定位使用可见性检查，避免固定定位元素被 `offsetParent` 误判。 | `renderer/stores/preferences-store.ts`、`renderer/components/onboarding/OnboardingTour.tsx` |
| D7 | AI 凭据优先使用 Electron safeStorage，不可用时可能回退到仅作 Base64 包装的 PlainFileVault。好友私钥在系统加密不可用时会报错。两条路径的保密保证不同。 | `main/index.ts`、`main/ai/credential-vault.ts`、`main/social/runtime.ts` |
| API | v2 配置按厂商与 HTTPS 源复用凭据，单独保存通道地址和模型。旧记录按原绑定匹配，无法确定自定义来源时需重新输入。模型列表只供挑选。测试仅由用户触发，文字核对 JSON，图像与语音核对内置数字样本，不读取用户资料、不切换当前配置。隐私沙盒仍决定正式请求的流向。 | `shared/ai/endpoint-guard.ts`、`main/ai/config-service.ts`、`connection-test.ts` |
| WIN-2 | Vitest 每个测试文件使用独立临时根目录，退出后恢复环境并仅删除该次创建的目录，避免集成测试长期积累零散文件。 | `vitest.config.ts`、`tests/helpers/isolated-temp.ts` |
| WIN-3 | Windows x64 用 electron-builder 26.18.0 与 NSIS 工具包 1.2.1，避开旧模板读取安装目录时偶发退出。按当前账户安装，向导检查路径、可写性及同名已有文件。只复制清单内的模型、运行库和校验过的 Python 轮子文件。安装版直接启动 GUI，识别子进程隐藏，个人资料与程序分开保存，兼容原桌面资料。 | `installer/windows/`、`scripts/installer/`、[构建与验收](docs/development.md#构建-windows-安装程序) |
| D8 | 目标页先预览计划，确认才保存。对话建议存为待确认草稿，避免切换页面后丢失。确认后步骤固定顺序，以勾选数占比四舍五入，全部完成才停止。未配置模型或生成失败时明确提示模板来源。旧无步骤目标按原逻辑处理，避免重算历史记录。 | `main/services/goal-service.ts`、`shared/goals/plan.ts` |
| D9 | 三套专注页共用计时与操作，经典用暖金衬线、大圆角和细线，像素用点阵数字、阶梯边与分段进度，星云用细字、渐变和轨道刻度。经典与星云采用 7240aa9 的整景片和海报，人物静止时仍能看见环境变化。星云工作台和咖啡馆人物在左，工具靠右。布料、行星、星云另配空景片。两画室 48fps，非零强度映射至 30～60fps，其他片 0.8～1.2 倍，默认 55 原速。像素用透明视频保留室内跨景动作，计时结束收手并伸展一次，树下保持坐姿。暂停、后台、静态偏好停播，解码失败回退到海报或像素绘制。人物开关沿用本地偏好，纯色不加载人物。 | `renderer/focus/`、`renderer/styles/focus-*.css` |
| D10 | 今日真实行星到期退出交互，减弱动态时立即隐藏。全天分轨后筛选以避免邻星跳位，历史日期、示例和演示可回看。核心、星芒和光环错峰提亮，反光沿弯曲轨道传播。星尘沿投影切线减速，单独计时到 1600ms。850ms 后只供画布绘制，避免延迟移除标签和转移卫星，不写日程或待办。 | `renderer/nebula/planet-expiry.ts`、`planet-expiry-light.ts`、`NebulaHome.tsx` |
| D11 | 取消延误推演及报备接口。保留弹性标记供节奏缓冲，旧日程缺省固定，低优先级弹性才可建议改期。顺路优先用已存路线，其他地点待办按截止顺序匹配未来 7 天 08–21 时的空档，异地预留 10 分钟。点击确认才创建，保留待办勾选。仅明确查询时调用高德，离线可用自填路线，估值需注明依据。高德 Key 保存仅用系统加密，IPC 只返回配置状态。仅无本机记录时读 PA_AMAP_KEY，避免解密失败时切换账户。 | `shared/context/`、`renderer/context/`、`main/services/amap-key.ts`、`main/services/schedule-service.ts` |
| C3 | 天气须设置城市并允许联网，15 分钟刷新一次。只向 Open-Meteo 发城市名和城市坐标，不上传日程。大雨、冻雨雪、雷暴等代码或阵风 ≥62 km/h、≥37°C、≤−15°C 时，在本机筛选进行中及未来 6 小时日程，按日、城市、天气和相关日程去重，过期或失败不触发。用户选择后到详情自行改期。 | `main/web/weather.ts`、`renderer/context/Weather.tsx` |
| D12 | 沙盒默认开启，原始媒体本机识别，失败不自动上云，其他云文字请求按规则遮盖。来源只标注实际命中，变更卡重验令牌和原记录。邀约使用限时临时 HTTP，仅本机或可信局域网，偏好在内存处理，定稿导入或订阅。护盾与缓冲分别选开，只统计来源数，不额外复制通知正文。 | `main/ai/privacy-sandbox.ts`、`main/gather/`、`main/reminder/shield.ts` |
| UI-M | 整站监测与设置放在顶部，各类来源在标题旁添加，单条查询和管理就近放置。移除、卸载和清除登录沿用原位确认，减少误操作。保留各类表单草稿，窄窗优先保留分类和搜索入口。 | MonitorPage、StationControls、monitor-page.css |
| D13 | 经典用纸色和墨绿，像素用硬边与逐格反馈，星云用浅蓝。激活时优先响应文字旁的功能图标，按 SVG 部件做转动、描线、聚焦、滑动等动作，保持文字与点击区稳定。连点只重放当前部件，兼容键盘和减弱动态。专注及浮窗复用点击逻辑，保留独立图形和背景。 | `renderer/components/button-motion.ts`、`renderer/styles/` |
| D14 | 自查沿用 pa-home-assignments-v1。重新拆解保留勾选、关联与手动项，查漏独立于任务和回执。旧摘录与 AI 引文按上下文排除目录、原理和他人汇总，分条保留个人要求的连续原文，定位允许空白差异。混合要求拆开后不套用整句判定。提交稿纯文字由用户主动提供，稿件与结果仅在本次弹窗展示。实际附件、截图、提交状态由用户核对。仅对 DeepSeek 关闭拆解和查漏的思考以保留输出额度。 | DeliveryCheck、delivery-notes、delivery-model、llm-provider |
| D15 | pa-focus-progress-v1 按会话保存剩余毫秒和累计专注。复用 D5 的 durationMs。同名步骤至少两条确认记录，最多取最近五条的中位数。 | focus-progress、ReviewBook |
| D16 | 监控站默认手动、仅站内更新。页面按来源分区，普通 RSS 和仓库共用动态筛选，公众号 RSS 和全称账号共用推文展示，沿用 wechat 标识，无需迁移。connectors.json 保留频率、通知、最近整站检查时间、未读标识和公众号最新文章。定时或整站检查只用已登录账号，首次建立基线，每批合并提醒，站内模式不转收件箱。邮件与消息接入共用一个 IMAP 账号和 UID 进度。监控站邮箱默认只读信封，原消息接入仍每两分钟收信和正文入箱，弹窗只提示数量。筛选、检索和可选正文整理见 MAIL、MAIL-AI。进入可见页面按标识清红点，独立于 PR 已读。GitHub 分页取开放 PR，按链接与更新时间记录本站已读，默认分支仅查最新提交。仅标准 GitHub API 仓库事件在直连网络失败后用 Electron 系统网络重试一次，兼容系统代理。每页直连 7 秒、总计 20 秒，重试不带凭据且拒绝重定向。HTTP 错误不重试，RSS 与插件仍用原公共网络校验。微信读书用全称匹配公众号，目录及原文身份检查通过后才保存账号到 connectors.json，每次查询刷新目录和详情。同篇已核实时间按账号复用，无法核实时标注目录时间。共享登录仅用系统加密写入 weread-session.enc，无法加密时只保留在内存。取消扫码与退出不删除登录，主动断开或授权失效时清除。不操作桌面微信或读取第三方看板。 | monitor-source、connector-service、weread、weread-session |
| WS | 网站用独立内存分区，禁用 Node 和 preload，后台限同源只读。通常升级 HTTPS。北邮 my 门户的 HTTPS 会关闭连接，仅经本人确认的指定 HTTP 列表允许例外，门户禁止脚本、表单和写请求，登录只允许跳转至北邮 HTTPS 统一认证。改源不迁移凭据。记录和目标站 Cookie 经系统加密存于本地用户目录，不进共享资料、同步、Git 和日志。加密不可用不写入。登录数据不进 AI。网站窗口可见时阻止助手采集。各站独立计时，整站手动检查及通知沿用 D16。首轮建基线，待办须核对确认。 | `main/connectors/website-*` |
| WS-AI | 默认仍在本机处理。每站主动开启后，按调用读取助手当前文字连接。先脱敏，只传关注词与候选标题，摘要只传必要文本节选，疑似登录内容留在本机。语义筛选只能补充已有匹配，按通知标识缓存判断，切换开关或关键词时重筛。单条摘要不发布提醒，不进对话，不接受模型提供的链接或操作。模型异常回退本地。 | `website-ai.ts`、`website-model.ts`、`privacy-sandbox.ts` |
| WS 认证 | 北邮内嵌登录页或扫码脚本携带临时 Cookie 会返回 400。仅对认证域登录框、同目录静态文件及两个扫码脚本的 GET 隔离 Cookie，保留提交、动态接口与回调的会话。扫码连接仅限前台北邮认证页和指定加密地址。取消后重试使用新分区，恢复已加密的门户 Cookie，保留仅存于内存的登录。验收须验证扫码和密码入口及重开。 | `website-browser.ts`、`website-rules.ts` |
| WS 筛选 | 同一规范化列表网址共用站点 ID、登录、轮询、正文与助手开关、已见记录。旧关键词和 AI 缓存归入首个主题。各主题独立执行关键词或语义筛选，统一全半角和空白，兼容省略「年」和「的通知」。改关键词时重新检查已有标题，保留已推送历史。每主题最多 3 条已有预览、共 20 条记录。重叠命中只读一次详情、存一条带主题标记的通知并计一次新增。最近 3 条列表标题另存于加密记录。 | `website-monitor.ts`、`website-notices.ts`、`WebsiteMonitor.tsx` |
| MON | 四类内置监控在宽窗双列概览，可选单类放大，插件另列。检索只筛本机已有来源和内容，先匹配来源再匹配同一条动态，不触发请求，切换分类保留表单。用 Ctrl+F 进入搜索，保留 Ctrl+K 打开对话。 | `MonitorPage.tsx`、`monitor-page.css`、`station-search.ts` |
| MON 编辑 | 公众号全称参与身份核验，只改本地备注。订阅同地址修改保留进度，更换地址或事件需确认并建立独立记录，阻止覆盖已有来源。邮箱更新授权码只读验证已连接的同一账号，成功后保留 UID、收信方式与摘要，失败或断开时放弃替换。 | `connectors.editSource`、`StationSourceEditor.tsx`、`connector-service.ts` |
| MAIL | 发件人按完整地址忽略大小写匹配，空名单为全部。先过滤再保留最近 20 封，未命中仍推进 UID，原消息接入另计入箱量。手动检索收件箱用单独的只读连接按发件人或主题查最近 20 条命中，不落盘、不推进进度、不触发提醒。卡片按可用宽度排列收件箱操作、监测设置与账号管理。断开确认跟随影响说明，避免紧邻查信按钮。 | `connector-service.ts`、`shared/connectors.ts`、`EmailMonitor.tsx` |
| MAIL-AI | 每邮箱明确开启后，仅整理本轮保留的匹配新信。只读正文文本，屏蔽疑似登录信息并脱敏，复用助手当下文字通道，不进对话、不执行邮件指令。模型在后台串行返回类别、要点、行动和原文期限，正文不存监控站。隐私跳过、模型失败和完成都不额外通知。 | `email-ai.ts`、`monitor-excerpt.ts`、`email-model.ts` |
| D17 | 字体偏好独立于主题，默认继承每个主题原有字族。四种可选方案组合本机中西文字体，样本和实际界面复用相同字族。代码与配置编辑保留等宽。 | `shared/ui/font-presets.css`、`renderer/font-presets.ts` |
| D18 | 专注预览以时间与事项为主，自定义分钟和步骤按需显示。待办、续做和日程用原生对话框，避免列表把计时挤出画面。计时中以暂停和继续为主，浮窗入口移到左上，星云以轨道表达进度，保留无障碍进度值。 | `renderer/pages/FocusPage.tsx`、`renderer/styles/focus-*.css` |
| D19 | 监控插件 v1 用带 JSON 清单的单个 .monitor.js。宿主只请求声明的公开 HTTPS 地址，拒绝跳转。QuickJS WASM 在独立 worker 中编译与运行，限制内存和时间，只传入响应文本和 URL，输出按记录契约校验。插件独立保存在 connectors.json，共用 D16 的调度、未读和通知。首轮建立基线，按 ID 比较标题和链接，失败保留旧结果。 | monitor-plugin、monitor-worker、connector-service |
| D20 | 社群沿用本地帖子存储。监控插件附件只存单文件源码，和 JSON 配置互斥。按 ID 导出已安装插件时只取清单字段与代码，避免带出结果和状态。选择时在 QuickJS 编译，浏览不运行，安装沿用 D19 的确认和校验。跨设备可保存文件后自行转交。 | forum、connector-service、MonitorPluginImport |
| D21 | 统一市场复用 D19 的运行隔离和 D20 的本地社群。保留监控文件格式，新脚本按固定类型接收最小输入，主题仅允许颜色。使用者逐条确认日程，AI 工具只能生成输入文字。市场不自动下载更新或发布。 | plugins、extensions、connector-service |
| TOUR | 首次启动和手动回看共用可选章节目录；教程借用实际页面展示入口，退出恢复原导航，沿用已有跳过标记。 | OnboardingTour、Spotlight |
| D22 | 小问号首屏仍展示本页原说明。位置引导只查找当前页面或所在弹窗可见的控件，按实际位置高亮，退出还原滚动。复用新手教程的画面，分开处理导航与完成标记，避免切页或丢失草稿。 | PageHelp、Spotlight、guide-locations |
| D23 | 5f3e0db 只收录了部分离线记录实现。沿用 95db387 的记录校验和独立消息端口，对接当前待办存储。导入保留原编号，重放不重复创建。已有目标只允许改状态，按创建时相同的分钟精度和默认时间比较。未给这组内部模块新增网络入口。 | shared/record-sync、main/sync/library、record-bridge |
| D24 | 缩窗换行时，旧滚动事件可能早于尺寸变化回调。只有向上翻阅并离开底部才暂停跟随，滑回底部恢复。按对话栏实际宽度收起按钮文字，保留可访问名称。 | AgentPage、topbar-layout、desktop.spec |
| D25 | 外部样式表阻塞渲染入口。页面加载完成后首次使用像素主题时再取可选字体，慢网或断网先用本地回退字体。 | renderer/index.html、renderer/main.tsx、desktop.spec |
| D26 | 产品改名只改显示名。先记录旧资料位置并确定共享路径，再设 Electron 名称。中文默认 User-Agent 会使隔离会话加载报 ERR_UNEXPECTED，请求头保留 personal-assistant。沿用包标识、注册表键、脚本路径和同步协议，兼容旧资料与快捷方式。 | main/index、shared/message-catalog、scripts/launcher |
| D27 | 云纹只放在 classic 工作区和首页卡片的背景层，避开个人作品、专注和浮窗。用本地透明图，空卡片保留颜色，有列表时降低对比度。保留封面湖景、导航按钮与原有滚动布局。 | renderer/styles/classic-clouds.css、desktop.spec |
| D28 | 启动器在构建前读本地 HTML 和星球图，应用构建时内联同一份内容，避免两套动效跑偏或 data: 窗口找不到图片。星环粒子按斜轨道投影，彗尾跟实际进度，不延长开屏。无 Electron 时 WPF 保留原生提示与操作。 | shared/ui/nebula-splash.html、electron.vite.config、scripts/launcher |
| D29 | 小窗与侧边球共用当日日程，排除反馈已完成的项目，区分截止时间与进行中。到点在本地重算，跨天、重新打开或数据变化才重读。当天空白时补充本周总量，球上不显示零。独立皮肤仅影响球及悬停面板，保留原生可点击区域。 | main/mini、main/index |
| W1 | 桌面周视图按 eventId 记录反馈。完成沿用管家 completedEvents，部分完成、未完成和说明存本机 concierge.eventFeedback。清除恢复为未反馈。与原备注、提醒和改期独立，说明不发给复盘模型。 | schedule-service、concierge/inbox、WeekFeedback |
| AT | 个人页在本机按完成状态汇总，撤销后随来源移除。旧记录缺少时间时标明未知，不以截止时间代替。日程与同源待办按关联 ID 去重。根据时长和任务数估计难度，允许单独调整，避免回写业务记录。仅记录明确完成的独立专注步骤，关联待办的实耗归入对应待办。 | renderer/profile、main/services/completions |
| AT 视图 | 两套三维视图共享筛选和记录标识，由记录实时生成网格。地形按顶点保留历次沉积高度和对应记录，回放时后来的峰体不会遮掉先前的地表。用 WebGL 2 绘制，缺少 WebGL 2 时用 Canvas 线框。按系统减弱动画设置跳过自动开场。头像缩放为 WebP 后随个人偏好存入本机 localStorage，演示使用独立的内存状态，允许试调自评和材质，退出后丢弃。个人数据刷新不重置演示时间轴。 | renderer/profile、pages/ProfilePage |
| AT 像素 | 按完成记录 ID 确定一次地形或动物，规模和难度决定大小及神话生物概率。按时间分配山脊、草地和天空的位置，放满续岛，筛选重新排布。沿用原记录和自评，撤销、回放、改名无需维护额外存档。回看按记录月份换季，当前按本机月份，天气本地轮换。 | profile/world/world.ts |
| AT 动效 | 实体先让银核长大，随后从球面挤出液滴，银核渐小。用同一截面的颈缩、脱离、绕行和展宽把液滴变成环带，同步更新法线与记录锚点。实体、解剖、时间共用网格，在当前形态上插值，时间视图保留后续轮廓并依次提亮。地貌、剖切、俯视用当前角度沿短弧过渡，剖面逐步后移到地形深度的 61%，中途拖动可接管视角。时间轴、线框、点选和 WebGL 共用形态和截面进度。 | profile/morph、strata、Exhibit、renderer |
| AT 帧率 | 由 requestAnimationFrame 驱动，按实际时间推进。固定最小间隔会在 60 Hz 等屏幕上跳帧。布局不变时复用未出现和已成形的环带，WebGL 只上传到最后一处变化的顶点。首帧、布局变化及重建缓冲区时完整计算，确保倒拖和点选一致。 | profile/Exhibit、mesh、morph、renderer、strata |
| AT 星图 | 沿用完成记录的自评。轻松小事为微光，挑战或目标为星体，挑战且突破为奇点，其余为晶核。未完成目标用相同 goal: 前缀关联进度，在时间轴和统计之外绘制，只向页面增加百分比，不额外读取目标正文。 | profile/atlas、main/services/completions |
| A1 | 对话确认、改期和回执统一显示实际截止点或跨天两端日期。单独改截止时间时以新时刻为截止点，保留展示区间长度。确认请求处理完才允许再次确认或切换会话，失败保留原勾选。 | `formatScheduleTime`、conversation-orchestrator、agent-store |
| A2 | 同一份通知的日期、起止时间与备注分开提取，同名字段重复时保留独立记录。每条只用自身原文和明确的日期表头计算时刻，签到提前量不充当时长，非法日期和时刻先澄清。只有时间时追问事项，沿用原补充流程，避免时间本身变成标题。星期紧接钟点时分开读取，提醒里的查看内容与触发日期分开，明确写出“分别”或两个完整时段才分配并列标题。本地轻量模型可精简标题、补全原文地点与备注，查询、改期、取消和周期目标依照明确意图，普通问答单独处理。 | `shared/parse/`、`time-kit.ts`、parse-orchestrator |
| A3 | 图片保留原始 OCR 文本与位置。同一行有时间或字段名时跨列合并，普通分栏保留断行。文字和语音提问与原图分开处理，状态栏、文件列表、交易时戳及取消通知不参与日程和收集箱录入。点名未命中时不添加。文字、文件及截图共用否定判断，图片可以点名课程或指定序号，模型只接收所选原文，溯源沿用原图索引。视觉模型只负责读图与答疑，单靠生成式转录得到的安排先确认，识图异常复用本机 OCR 和坐标。 | `scripts/media.py`、`shared/parse/image.ts`、本地视觉通道 |
| A7 | 本地语音在归一化后检查分帧功率谱平坦度，跳过极短片段、静音和持续均匀白噪声，保留含低音量语音结构的录音。引擎或语音资源缺失时优先提示本机组件，空白输入提示重新采集，两个情形均不改用云服务。 | `scripts/media.py`、`local-media.ts`、`failure-text.ts` |
| A4 | 多图按选择顺序暂存，沿用 IPC 每条最多 6 个部分的限制，窄窗按三列排。PNG 在识别分辨率内不转 JPEG。来源框随图片缩放并按原图及同名行次定位。 | `InputBar.tsx`、`chat-attachment.ts`、`SourceProof.tsx`、`source-evidence.ts` |
| A5 | 明确询问日历或空档时，本地文字通道按需取完整有效日程，按日期、星期、时段或未来连续天数查交集，点名未找到时不展示无关事项。仅截止项按截止点展示。查询空档时合并交叠时段，排除已过的时间和仅截止项。单说周末先问具体日期。周期目标支持每天、工作日（周一至周五）、单个星期几和 15–1440 分钟整数间隔。未明确是否每周、多日组合、受限时段先澄清。普通日程沿用提前 10 分钟的规则，对话明确提到提醒时告知计划通知时间，准点闹钟、倒计时请求说明限制。保留云端和普通对话原有的近期摘要范围。 | `readLocalSchedule`、`isLocalCalendarQuestion`、`tests/integration/context.spec.ts` |
| A6 | 未启用 Qwen 时，日期差、时长、算式、折扣、均分和同类单位换算只接受能完整解析的有限输入。按本机时区处理日期，不执行表达式代码或发起联网请求。统一处理语音转写的数字刻钟、中文年月日和相对时长，录音占位在本轮回复时更新为转写，随图提问的气泡不拼入 OCR 全文。 | `daily-answer.ts`、`time-kit.ts`、`offline-daily` |
| CF | 优先事项保留所选时段，另一项保留时长，在优先事项结束后搜索 7 天内每天 08–21 时的空档，和相邻安排间隔至少 10 分钟。多个重叠项时可一起保留已有时段并移动本次安排。已开始、仅截止、关联出行和同步冲突项不作为自动移动对象。建议绑定一次确认凭证，确认时查验原日程和空档。双项变更在日程仓库一次写入，同时更新提醒。 | `conflict-slots.ts`、`schedule-service.ts`、`conversation-orchestrator.ts` |
| SCAN | 桌面扫描在入箱和解析前排除文件元数据，混合画面仅重解析剩余正文。默认由已接入的文字模型复核去重后的候选，只提交脱敏标题和时间，模型只能选序号。复核失败或连接切换可重扫，不直接写入。关闭复核或无可用模型沿用本机筛选。历史只列出桌面监听生成、仍有效且未完成的疑似文件行，详情确认后才删除。 | `monitor-service.ts`、`assistant-review.ts`、`shared/monitor/`、`VisionSettings.tsx` |
| CAP | 安卓配对解析用独立 ParseOrchestrator，沿用当前模型和隐私沙盒，避免聊天记录、待确认命令与附件重试互相影响。离线通过 Gradle 从同一份 TS 构建规则，WebView 仅执行包内脚本，禁止网络和文件访问。小黑洞悬浮窗默认关闭；渲染真 RGBA 透明黑洞贴图，无卡片外壳、无矩形背景，支持边缘常驻纯小黑洞（可拖移吸附、接收跨应用拖放文字/图片、点按经透明无历史桥接 Activity 读取剪贴板、长按选图）、选区菜单 `ACTION_PROCESS_TEXT`（「时屿黑洞」）及系统分享（图片/纯文本）。授权照片后额外监听 MediaStore 新截图，缩略图浮出 14 秒后收起，拖入才通过一次性内存凭据交给主界面识别。在线模式（「仅手机 / 传文字 / 传图片」）放于设置和结果页，默认传脱敏文字，仅用户明确选择传图片才发压缩图。通知仅处理授权后选中来源及名单，自动写入要求明确、无冲突，使用在线结果时需与本地识别时间一致。通知原文只在内存，去重用摘要，独立保存绝对时间以防前台旧快照覆盖。 | shared/parse/capture、candidates、main/sync/mobile-capture、安卓 capture/、ui/HorizonScene |
| MA-SET-MON | 安卓底部导航扩展为「星云日程 / 目标 / 监控站 / 设置」四栏。字体方案（五种字体 + 四档字号缩放）与监控源分别存 DataStore 独立键，经 `LocalAppAppearance` 与 `LocalDensity` 传至星云画布、`BasicTextField` 及周日程表。删除所有本地数据时取消未完成加载/写入任务、断开跨网中继，并显式写入 `nebulaSeeded = true` 的空状态而非删除键，防止重启后回填示例数据；默认保留字体设置并支持勾选同时还原。监控站支持手机端直连公开 GitHub、RSS/Atom/JSON Feed 与公开网页正文 SHA-256 基线比对，配对电脑后经 `MobileApi` 的 `/api/v1/monitor/*` 同步桌面公众号、邮箱、网站监听与插件状态。 | `mobile/android-assistant` (`SettingsScreen.kt`、`MonitorScreen.kt`、`LocalStore.kt`、`Theme.kt`)、`src/main/sync/mobile-api.ts` |
| IOS | iOS 端完整复刻四栏应用并适配苹果平台边界：禁止全局悬浮窗与读取微信/QQ 通知，改为应用内纯透明边缘小黑洞（支持拖拽吸附、拖放图/文、点按剪贴板、长按选图）、透明无卡片 Share Extension（「分享 → 时屿黑洞」，支持图片与纯文本，内嵌 `ShiyuShareExtension.appex` 与 `shiyu://` 深链）以及 `AppIntents`（支持轻点背面/操作按钮/快捷指令）。离线解析通过 `JavaScriptCore` 运行与桌面同源的 `capture.js`，识图采用 iOS 原生 `Vision`（免第三方大体积模型），跨网加密与桌面/安卓共用 HMAC-SHA256 CTR + HMAC 协议。Windows 侧经独立分支推送 GitHub Actions `macos-latest` 编译未签名 `arm64` `.ipa` 并执行模拟器 XCTest，交付给 AltStore/SideStore/Sideloadly/TrollStore/Xcode 自签安装。 | `mobile/ios-assistant/`、`.github/workflows/build-shiyu-ios-ipa.yml`、`docs/ios.md` |
