import { ALL_WIDGET_IDS, WIDGET_META } from '../home-layout'
import type { Topic } from './page-guides'

// Each selector is scoped to the current page or the dialog containing the help button.
type Location = [selector: string, title: string, body: string]
const install: Location[] = [
  ['.station-import > .station-actions .btn-primary', '选择或确认插件', '先选择文件。看到预览后，核对名称、来源和权限再确认。'],
  ['.station-example', '预览示例', '先看一个完整的示例，了解监控插件需要填写哪些信息。'],
  ['.station-preview strong', '核对权限', '查看插件会读取哪些信息。监控插件还需核对完整网址。'],
  ['.plugin-code summary', '检查源码', '展开查看文件内容，只安装你信任的插件。']
]
const editEvent: Location[] = [
  ['.drawer-edit-fields > label:first-child input', '日程标题', '写下要做的事，方便在周日程里找到它。'],
  ['.drawer-deadline-toggle', '只设截止时间', '有截止时间但还没确定开始时间时，勾选这里。'],
  ['.drawer-edit-row', '安排时间', '核对日期和时间。普通日程的结束时间需晚于开始时间。'],
  ['.drawer-edit-fields input[placeholder*="会议室"]', '地点', '填入目的地，方便稍后规划路线。'],
  ['.drawer-edit-fields textarea', '备注', '补上议程、链接或需要准备的材料。']
]

export const locations: Record<Topic, Location[]> = {
  home: [
    ['.quick-capture-field, .px-input-bar, .home-capture-toggle, .nebula-capsule', '快速录入', '输入「明天下午三点在图书馆开组会」，再点右侧的发送按钮。收起时先点录入入口。'],
    ['.capture-add', '附件与快捷模板', '从加号添加材料，或选一条常用模板再修改。'],
    ['.quick-field-actions, .px-input-actions, .nebula-capsule .nebula-icon-btn[title*="语音"]', '更多输入方式', '点麦克风说出安排。发送前核对识别出的文字。'],
    ['.classic-clock-actions button:first-child, [data-view="focus"]', '近期焦点', '查看近期关注的问题，选择一个焦点继续追问。'],
    ['.classic-clock-actions button + button', '明日启动包', '打开后查看为明天准备的安排和起步建议。'],
    ['.tile-week, [data-view="week"]', '周日程', '查看这周的时间分布，展开后可以按天核对安排。'],
    ['.tile-assignments, [data-view="assignments"]', '待办事项', '把还没定时间的事放在这里，完成后逐项勾选。'],
    ['.tile-thoughts, [data-view="thoughts"]', '随想', '写下灵感或临时笔记，稍后可以回来继续整理。'],
    ['.tile-review', '复盘日记书', '回顾当天的安排，写手记或查看 AI 复盘。'],
    ['.home-layout-edit', '编辑首页', '调整时钟、录入框的位置和各板块的顺序。'],
    ['.px-solar-wrap', '昼夜预览', '拖动日晷滑块预览不同时间的天空。'],
    ['.nebula-date-row', '切换日期', '用日期两侧的箭头查看前一天或后一天。'],
    ['.nebula-belt-toggle', '小行星带', '在这里展开和收起待办。'],
    ['.nebula-views', '星云视角', '切换观察角度，或近看下一条安排。'],
    ['.classic-home-expanded-head button', '返回封面', '回到首页封面后，可以打开其他板块。'],
    ['.home-week-panel .week-pager, .home-week-panel header', '本周时间轴', '按日期和时间查看安排。'],
    ['.assignment-heading', '待办管理', '在这里调整排序，或打开顺路安排。'],
    ['.assignment-form:not(.thought-form) input', '填写事项', '填写内容，再核对时间和其他信息。'],
    ['.thought-toolbar', '随想格式', '选中文字后，用这里的按钮调整格式。'],
    ['.thought-editor', '记录随想', '在这里写想法，保存后在随想列表中查看。'],
    ['.review-book-header', '复盘日期', '选择要回顾的日期，查找当日记录。'],
    ['#review-ai-title', 'AI 复盘', '根据当天记录生成回顾，检查哪些安排仍需跟进。'],
    ['#review-book-note', '我的手记', '在这里写下当天的感受和下一步打算。'],
    ['.review-book-navigation', '日记翻页', '用左右箭头切换日期。'],
    ['.focus-actions', '整理焦点', '在这里生成或更新近期焦点，查看可以继续的操作。'],
    ['.plugin-widgets', '首页组件', '由已启用的首页插件生成，可在插件市场管理。']
  ],
  agent: [
    ['.composer', '对话输入框', '贴入通知或直接描述你的需求。发送后，在对话中核对识别结果。'],
    ['.composer-tools', '语音和图片', '录一段语音，或上传一张通知截图。'],
    ['.composer-submit', '发送', '核对输入后点这里提交。默认按 Enter 发送，Shift + Enter 换行。'],
    ['.prompt-chips', '日程示例', '选择接近需求的示例，试试用自然语言安排时间。'],
    ['.decision-card header, .decision-card h3', '核对安排', '检查识别出的日期、时间和地点，确认前可以继续补充。'],
    ['.agent-new-chat-btn', '新对话', '开启新话题，旧对话仍会保留。'],
    ['.agent-history-btn', '历史对话', '查找以前讨论的内容，选择一条继续。'],
    ['[aria-label="本周日程"]', '本周日程', '打开本周日程，核对刚刚添加的安排。'],
    ['[aria-label="连接设置"]', '连接设置', '配置文字、图片和语音服务，查看隐私选项。'],
    ['[data-plugin="ai"]', 'AI 工具', '运行已安装的文字工具，结果可先填入输入框。']
  ],
  week: [
    ['.week-pager', '切换周', '用左右箭头前后翻周，点「本周」回到当前周。'],
    ['.week-controls .view-switch', '切换视图', '概览看分布，列表逐项核对，时间轴查找空档。'],
    ['.week-create-wrap > button', '新建日程', '选择录入方式，再填标题、时间和地点。'],
    ['.week-pulse .pulse-stats', '本周节奏', '查看安排总时长、工作空档和重叠情况。'],
    ['.overview-head, .day-head, .timeline-col-head', '按天查看', '查看当天的安排。点击事项反馈完成情况，右键可以打开详情。'],
    ['.week-buffer', '节奏缓冲', '查看忙碌时段和可调整的安排。改期需要你确认。'],
    ['.weather-button', '天气提醒', '设置城市，查看天气可能影响的日程。'],
    ['[data-plugin="import"]', '插件导入', '选择数据文件，核对后逐条加入日程。'],
    ['[data-plugin="review"]', '复盘分析', '使用已安装的插件分析正在查看的一周。']
  ],
  goals: [
    ['.page-top-actions [aria-expanded]', '新建目标', '写清要完成的结果、截止时间和希望跟进的频率。'],
    ['.goals-examples', '目标示例', '从相近的目标开始，改成自己的计划。'],
    ['.goal-composer textarea, .goal-composer input', '目标内容', '补充具体要求，便于拆出可执行的步骤。'],
    ['.goal-cadence-options', '跟进频率', '选择何时提醒你检查进度。'],
    ['.goals-summary', '目标概览', '查看正在进行的目标和下次跟进时间。'],
    ['.goal-checklist li', '更新进度', '完成一步后在对应条目上勾选。'],
    ['.goal-actions', '管理目标', '核对计划后确认，或对已有目标进行跟进、暂停和调整。'],
    ['.page-top-actions .btn-quiet', '去对话', '需要先理清思路时，可以在对话中讨论目标。']
  ],
  focus: [
    ['.focus-task input', '专注事项', '写下这段时间要做的事。'],
    ['.focus-durations', '专注时长', '选择预设时长，也可以自己填写分钟数。'],
    ['[aria-label="添加步骤"]', '拆分步骤', '为这次专注设定一个可以完成的小步骤。'],
    ['.focus-options button', '选择已有任务', '从待办、日程或上次记录中选取当前任务。'],
    ['.focus-custom .focus-primary', '开始专注', '确认事项和时长后，从这里开始计时。'],
    ['.focus-timer-controls', '计时操作', '暂停、继续、记下进度或结束本次专注。查看指南不会暂停计时。'],
    ['[aria-label="切换到置顶浮窗"]', '置顶浮窗', '切到其他应用时，保留一个小计时器。'],
    ['.focus-tools', '场景和环境音', '调整当前背景和声音。'],
    ['.focus-end .focus-primary', '结束专注', '确认结束前先核对进度。想继续计时就选择继续专注。']
  ],
  friends: [
    ['.fr-identity', '我的状态与连接', '查看自己的身份和连接情况。'],
    ['.fr-connect', '好友连接', '先设置昵称和可访问的本机地址，再和好友交换名片。'],
    ['.fr-welcome .fr-secondary', '我的名片', '将自己的名片分享给信任的好友。'],
    ['.fr-tool[title="添加好友"], .fr-welcome .fr-primary', '添加好友', '在这里粘贴对方发来的完整名片。'],
    ['.fr-invite', '多人邀约', '发起活动，收集大家合适的时间和地点。'],
    ['.fr-search', '查找好友', '用昵称、备注或状态查找联系人。'],
    ['.fr-compose', '好友会话', '先核对收件人，再发消息或日程邀请。']
  ],
  community: [
    ['.fw-search', '搜索帖子', '输入关键词、插件名称或作者。'],
    ['.fw-filters', '分类筛选', '按内容类型浏览，也可以查看自己的收藏。'],
    ['.fw-sort', '帖子排序', '选择最新发布或热度最高的帖子。'],
    ['.fw-toolbar .fw-primary', '发布帖子', '填写标题和正文，可以附带图片、插件或配置。'],
    ['.fw-menu > button', '更多操作', '查看已导入的配置，或管理本机社群内容。'],
    ['.fw-config-title', '查看附件', '展开核对配置或源码，确认内容可信再导入。'],
    ['.fw-actions', '互动与详情', '点赞、评论、收藏，或查看完整帖子。'],
    ['.fw-comment-form', '发表评论', '在这里输入回复，核对内容后再发表。']
  ],
  station: [
    ['.station-toolbar', '分类和搜索', '切换分类，或按 Ctrl+F 在本机记录中查找来源和动态。'],
    ['.station-websites .station-add', '网站监听', '点加号添加通知列表。在已有网站下点「添加主题」，共用登录和检查频率。'],
    ['.station-box[aria-label="仓库与订阅"] .station-add', '仓库与订阅', '点加号添加 GitHub 仓库或公开订阅地址。'],
    ['.station-wechat .station-add', '微信公众号', '点加号输入公众号全称，在账号旁查询最新推文。'],
    ['.station-email > .station-foot', '邮件监测', '连接邮箱后可指定发件人、检索收件箱，并开启 AI 整理新邮件。'],
    ['[data-guide="market"]', '插件市场', '查找和管理监控插件，也可复制开发文档交给 AI。'],
    ['.station-plugin-actions > .btn-ghost', '导入监控插件', '选择 .monitor.js 文件，核对来源和权限后确认。'],
    ['.station-box[aria-label="我的插件"] h2', '我的插件', '第一次监测会建立对照结果。以后可在这里查看新动态。'],
    ['[data-guide="interval"]', '监控设置', '选择检查频率与提醒方式。手动模式只在点击时查询。'],
    ['.station-global > .btn-primary', '立即监测', '手动检查已启用的来源，结果显示在各自板块。'],
    ['[data-plugin="workflow"]', '自动化', '查看监控插件新动态带来的日程草稿，逐条确认或忽略。']
  ],
  more: [
    ['[data-entry="plugins"]', '插件市场', '发现和管理插件，复制开发文档或导入自己的文件。'],
    ['[data-entry="board"]', '自定义看板', '选择要展示的组件，调整卡片顺序和宽度。'],
    ['[data-entry="memory"]', '长期记忆', '维护想让助手记住的习惯、事实和偏好。'],
    ['[data-entry="settings-general"]', '通用设置', '切换界面主题、字体、导航位置和输入习惯。'],
    ['[data-entry="settings-notify"]', '提醒与打扰', '设置日程提醒、监控频率和防打扰。'],
    ['[data-entry="settings-vision"]', '桌面识别', '管理后台监听、识别记录和截图存档。'],
    ['[data-entry="settings-ai"]', 'AI 与连接', '配置模型、联网和消息来源。'],
    ['[data-entry="settings-devices"]', '手机互通', '连接同一网络中的安卓手机。'],
    ['[data-entry="settings-social"]', '好友互联', '管理昵称和本机连接地址。'],
    ['[data-entry="settings-data"]', '数据与隐私', '查看隐私选项与本地记录管理。'],
    ['[data-entry="tour"]', '新手教程', '从这里重看跨页面的入门操作。']
  ],
  plugins: [
    ['.plugin-nav nav', '插件来源', '切换内置目录、已安装插件和本机社群。'],
    ['.plugin-search', '搜索插件', '输入名称或用途，查找想要的插件。'],
    ['.plugin-filters', '类型筛选', '按监控、交付检查等类型缩小范围。'],
    ['.plugin-card footer', '安装与管理', '安装前先看权限。已安装的插件可以在这里使用、暂停或卸载。'],
    ['.page-top .plugin-actions .btn-ghost', 'AI 开发文档', '选择类型，把协议和示例复制给自己的 AI。'],
    ['.page-top .plugin-actions .btn-primary', '导入插件', '从本机选择生成好的插件，预览后再安装。'],
    ...install
  ],
  board: [
    ['.board-actions', '自定义看板', '进入编辑模式，选择组件和布局。调整后点「完成」。'],
    ['.layout-presets', '预设布局', '选择一套预设，快速安排看板。'],
    ['.widget-library .library-head', '组件库', '在这里查找尚未显示的组件。'],
    ['.widget-edit-bar', '整理组件', '拖动手柄调整顺序，也可以切换宽窄或隐藏卡片。'],
    ['.board-empty-actions', '添加第一个组件', '打开组件库，或恢复默认看板。'],
    ...ALL_WIDGET_IDS.map((id): Location => [
      '[data-widget="' + id + '"] .panel-head, [data-widget="' + id + '"] h2', WIDGET_META[id].title, WIDGET_META[id].description
    ])
  ],
  memory: [
    ['.memory-form select', '记忆类型', '先选偏好、习惯、事实等类别。'],
    ['.memory-form input', '新增记忆', '写下希望对话中参考的内容，最多 200 字。'],
    ['.memory-form button', '添加', '保存后会出现在下方列表中。'],
    ['.memory-entry', '核对记忆', '检查记忆内容、类型和来源。'],
    ['.memory-actions', '置顶与删除', '置顶常用记忆，过期的记录可以移除。']
  ],
  general: [
    ['.theme-style-grid', '界面主题', '选择经典、像素或星云，立即查看新的外观。'],
    ['.font-preset-grid', '界面字体', '预览字形后选择适合自己的字体。'],
    ['[aria-label="导航栏位置"]', '导航栏位置', '在顶部居中和左侧竖排之间切换。'],
    ['.orb-skin-select', '悬浮球皮肤', '选择桌面悬浮球的外观。'],
    ['[aria-label="发送消息快捷键"]', '发送快捷键', '指定用 Enter 还是 Shift + Enter 发送消息。'],
    ['[aria-label="切换关闭到托盘"]', '关闭到托盘', '开启后，关闭主窗口仍会在后台运行。'],
    ['[aria-label="切换开机自启动"]', '开机启动', '选择是否随系统启动应用。']
  ],
  notify: [
    ['[aria-label="监控站监测频率"]', '监测频率', '选择只在点击时检查，或选择自动检查的间隔。'],
    ['[aria-label="监控站通知方式"]', '更新通知', '选择电脑弹窗、应用内提示或仅在站内查看。'],
    ['[aria-label="主动发消息频率"]', '防打扰', '调整助手主动联系你的频率。'],
    ['[aria-label="日程提醒方式"]', '日程提醒', '设置日程到点时的提醒方式。'],
    ['[aria-label="截止事项提醒频率"]', '截止提醒', '单独设置截止事项的提醒间隔。'],
    ['[aria-label="切换每日回顾与关怀消息"]', '主动关怀', '管理每日回顾和关怀消息。']
  ],
  vision: [
    ['[aria-label="切换后台桌面监听"]', '后台桌面监听', '开启后会定时读取桌面。处理私人信息时可在这里关闭。'],
    ['[aria-label="扫描间隔"]', '扫描间隔', '选择多久检查一次画面。'],
    ['[aria-label="切换自动安排日程"]', '自动安排', '决定有明确时间的未来事项是否自动加入日程。'],
    ['.monitor-actions', '手动扫描', '检查当前画面后，再选择是否立即识别。'],
    ['.settings-card:last-child .settings-head', '原始截图存档', '查看保存在本机的原图，按需清理。']
  ],
  ai: [
    ['.settings-card .settings-row .btn-primary', '管理连接', '配置文字、图片和语音服务，检查对应模型与密钥。'],
    ['[aria-label="切换实时联网搜索"]', '联网能力', '选择是否允许实时搜索和读取网页。'],
    ['[aria-label="切换启用内置本地 AI"]', '本地 AI', '管理内置引擎的启用状态。'],
    ['.local-ai-tier-head', '本地模型', '核对模型大小和用途，再选择要下载的版本。'],
    ['[aria-label="本地图片解析策略"]', '图片解析策略', '选择本地识图时如何使用 OCR 和视觉模型。'],
    ['.connector-list', '消息接入', '连接邮箱、飞书或订阅来源，查看连接状态。']
  ],
  devices: [
    ['.settings-row:has([aria-label="切换手机互通"])', '开启手机互通', '确认电脑和手机连接同一 Wi-Fi，再开启局域网互通。'],
    ['.settings-card .btn-primary', '添加手机', '在手机上扫码或输入新的配对码。'],
    ['.sync-pair-meta', '配对信息', '检查地址和有效时间，只向自己的设备展示配对码。'],
    ['.sync-device-list', '已配对手机', '核对设备列表，移除不再使用的手机。']
  ],
  social: [
    ['.social-fields label:first-child', '我的昵称', '填写好友看到的名字。'],
    ['.social-fields label + label', '本机地址', '跨设备时填写对方可以访问的局域网或虚拟局域网地址。'],
    ['.social-panel .btn', '连接开关', '开启后到好友页面交换名片。需要改地址时先关闭。']
  ],
  data: [
    ['.storage-location', '存储管理', '查看资料目录与空间占用。更改位置后，下次启动时迁移并校验，原件会保留。'],
    ['.settings-card .settings-row:first-of-type .btn', '隐私沙盒', '检查图片、语音与文字的处理范围。'],
    ['.settings-row + .settings-row .btn-secondary', '回看来源', '到对话中核对识别依据和确认卡。'],
    ['.settings-row .btn-ghost', '重置本地记录', '这里会清除本机资料。先备份，再核对需要重置的范围。']
  ],
  trip: [
    ['.ctx-stack > .ctx-row .ctx-link', '校园示例', '没有自己的路线时可先预览示例，不会写入日程。'],
    ['.ctx-grid select, .ctx-plan > .btn', '选择目的地', '先给日程补上地点，再选择要去的地方。'],
    ['.ctx-choice', '路线方式', '选择手填路线或高德步行。使用联网查询前先核对城市。'],
    ['.ctx-pair', '填写路线', '补全起点和途经地点，核对步行时间。'],
    ['.ctx-plan h3', '顺路方案', '核对沿途能办的事情和预计出发时间。'],
    ['.ctx-review', '出发提醒', '检查安排，确认后才加入日程。']
  ],
  gather: [
    ['.gather-base', '活动信息', '填写活动名称等基本信息，也可以从示例开始。'],
    ['.gather-times', '候选时间', '提供几组可行的时间，方便收集大家的回复。'],
    ['.gather-venue', '地点与费用', '填写候选地点、人均预算和补充说明。'],
    ['.gather-panel .btn-primary', '确认操作', '先检查活动内容，再按当前步骤生成邀请或确认方案。'],
    ['.gather-share', '分享邀请', '发送邀请链接后，保持应用和邀请开启。'],
    ['.gather-options', '比较方案', '核对参加者的回复和推荐结果，再决定是否定稿。']
  ],
  shield: [
    ['.shield-panel .shield-toggle', '自动保护', '开启后按专注和日程状态收起普通通知。'],
    ['.shield-status', '当前保护状态', '查看是否正在保护，以及暂时收起的通知数量。'],
    ['.shield-actions', '手动控制', '临时保护、暂停或恢复都在这里操作。'],
    ['.shield-panel summary', '通知范围', '展开查看哪些通知会被收起，哪些仍会送达。'],
    ['.shield-link', '专注摘要', '保护结束后从这里回看错过的更新。']
  ],
  buffer: [
    ['.shield-toggle', '改期建议', '开启后，忙碌时可收到弹性事项的改期建议。'],
    ['.shield-load', '日程负荷', '查看这两天安排的时长，判断是否需要调整。'],
    ['.ctx-card summary', '固定与弹性日程', '展开后标记允许移动的安排，会议或考试请保留原时间。'],
    ['.shield-move', '核对改期方案', '对照原时间和建议时间，检查相邻安排。'],
    ['.shield-actions', '决定是否改期', '确认后才会调整日程，也可以保留原计划。']
  ],
  weather: [
    ['form.ctx-card input', '提醒城市', '填写所在城市或区县，再核对查询范围。'],
    ['form.ctx-card .ctx-actions', '管理天气提醒', '在这里开启、更换城市或停用提醒。'],
    ['.ctx-plan .ctx-row', '最新天气', '查看天气信息和更新时间，必要时刷新。'],
    ['.weather-event', '受影响的日程', '打开具体安排检查是否需要修改。']
  ],
  post: [
    ['[name="title"]', '帖子标题', '写一个能说明分享内容的标题。'],
    ['.fw-editor-head select', '分类', '选择帖子所属分类。插件和普通配置使用不同的附件入口。'],
    ['.fw-format', '正文格式', '选中文字后可以加粗、添加下划线或插入列表。'],
    ['.fw-body-editor', '填写正文', '说明用途、使用方法和需要注意的地方。'],
    ['.fw-editor .fw-row:has(> .fw-secondary)', '图片和插件', '选择图片，或添加本机的监控插件与应用插件。'],
    ['.fw-json-tools', '附加配置', '选择 JSON 配置前检查是否包含私人信息。'],
    ['.fw-editor .fw-primary', '发布帖子', '核对正文和附件后再发布。帖子仅保存在本机。']
  ],
  plugin: [
    ['.station-import > .station-actions .btn-ghost', '复制开发文档', '把开发文档和监测需求一起交给 AI，生成 .monitor.js 文件。'],
    ...install
  ],
  connection: [
    ['.api-tabs', '选择通道', '文字、图片和语音可分别接入不同厂商。切换时保留正在编辑的内容。'],
    ['.api-form select', '选择服务商', '按通道列出可选服务。选择本机处理无需密钥。'],
    ['.api-model', '选择模型', '可获取模型列表，也可直接填写模型 ID。服务商列出的模型未必都支持当前通道。'],
    ['.api-test-row', '测试连接', '仅使用内置样例，可能消耗服务商额度。不会保存修改。'],
    ['.api-privacy', '隐私沙盒', '开启后日常截图、录音和敏感消息在本机处理。'],
    ['.settings-footer .btn-primary', '保存并使用', '一次保存三项，下一次请求使用新配置。']
  ],
  imports: [
    ['.fw-empty', '已导入配置', '从社群导入配置后，会出现在这里。已安装插件请到插件市场查看。'],
    ['.fw-config-title', '查看配置', '点名称展开 JSON，检查内容。'],
    ['.fw-config-actions', '复制或应用', '可保存一份副本，或者再次应用配置。']
  ],
  newEvent: [
    ...editEvent,
    ['.drawer-actions .btn-primary', '创建日程', '确认时间和内容后保存，再回对应日期检查。']
  ],
  feedback: [
    ['.week-feedback .drawer-title', '核对事项', '确认这是你想反馈的日程。'],
    ['.week-feedback fieldset', '完成状态', '根据实际进度选择状态。'],
    ['.week-feedback textarea', '补充说明', '可以记下进展、遇到的问题或下一步。'],
    ['.week-feedback .drawer-actions', '保存反馈', '提交反馈或查看详情。仅保存反馈不会自动改期。']
  ],
  history: [
    ['.history-drawer-new', '新对话', '开始新的话题，保留之前的对话。'],
    ['.history-item-main, .history-empty', '历史记录', '从这里选择想继续的会话。'],
    ['.history-item-delete', '移除对话', '删除前请核对标题，确认后才会移除。']
  ],
  delivery: [
    ['.delivery-source', '任务要求', '导入文件或展开原文，先确认任务要求是否完整。'],
    ['.delivery-editor textarea', '核对原文', '粘贴或修改要求，也可以选中原文补充遗漏的清单项。'],
    ['.delivery-tasks .delivery-heading', '任务清单', '逐条对照原文核验，完成后再勾选。'],
    ['.delivery-row', '关联提交物', '从单项的更多操作关联文件，核对内容后再确认。'],
    ['.delivery-notes .delivery-heading', '提交前查漏', '可对照提交稿或让 AI 核对文字，图片和实际附件仍需自己检查。'],
    ['.delivery-receipt', '提交回执', '实际提交并收到确认后再勾选。']
  ],
  layout: [
    ['.home-layout-options', '时钟和输入框', '分别选择居左或居中。'],
    ['.home-layout-order', '模块顺序', '拖动卡片或用方向键交换位置，第一项是默认板块。'],
    ['button[type="submit"]', '保存布局', '确认顺序后保存并返回首页。']
  ],
  node: [
    ['form input', '焦点标题', '用一句话概括你要继续关注的问题。'],
    ['form textarea', '焦点详情', '补充背景、进展和想继续做的事情。'],
    ['.focus-actions', '保存或取消', '保存后可以继续追问。想放弃本次输入请点取消。']
  ],
  float: [
    ['.focus-timer-title', '当前任务', '在空白处拖动浮窗。'],
    ['.focus-toggle', '暂停或继续', '与主窗口的计时同步。'],
    ['[aria-label="记下进度"]', '记下进度', '回到主窗口记录下一步。'],
    ['[aria-label="恢复专注界面"]', '返回大窗口', '恢复完整的专注界面。']
  ],
  review: [
    ['.focus-review > label:first-child input', '当前步骤', '写清本次专注具体完成的动作。'],
    ['#focus-note', '记录进度', '留下中断位置，方便下次继续。'],
    ['#focus-resource', '资料位置', '填写资料名称、页码或关联本机文件。'],
    ['.focus-review input[placeholder*="第三组"]', '下一步', '写一件下次开始时能直接做的事。'],
    ['.focus-review label:has(input[type="checkbox"])', '确认完成', '只有确实完成才勾选，并核对实际用时。'],
    ['.focus-review .focus-primary', '保存记录', '保存进度，按当前选择继续或退出专注。']
  ],
  event: [
    ['.drawer-time', '日程时间', '检查日期、起止时间和时长。'],
    ['.drawer-fields', '地点与来源', '查看这项安排的补充信息。'],
    ['.drawer-detail-head', '详细内容', '阅读备注和准备事项。'],
    ['.drawer-shot-head', '原始截图', '有记录时可从这里回看原始通知。'],
    ...editEvent,
    ['.drawer-actions', '事项操作', '在这里编辑或保存。需要删除时请核对标题和时间后再确认。']
  ],
  profile: [
    ['.art-me', '头像与昵称', '点这里修改头像、昵称和外观。'],
    ['.art-tabs', '视图切换', '切换作品，保留当前筛选。像素主题可以打开「像素世界」，星云主题可以打开「成就星图」。'],
    ['.art-demo, .art-empty button', '演示成就', '用示例记录体验作品变化，退出演示后恢复个人记录和筛选。'],
    ['.art-stats', '完成统计', '按类别查看数量。点类别只显示该类，点总数恢复全部。'],
    ['.world-climate', '季节与天气', '预览四季和不同天气。选「自动」恢复按月份换季和天气轮换。'],
    ['.atlas-key', '星图图鉴', '查看五种星体的含义，点选胚星查看对应目标的进度。'],
    ['.art-modes', '观察与回放', '切换实体、解剖和时间等观察方式。']
  ]
}
