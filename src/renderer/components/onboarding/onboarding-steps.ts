import type { IconName } from '../Icon'
import type { Page } from '../../stores/navigation-store'

export interface TourStep {
  readonly page: Page
  /** 同一功能在不同主题下可以有不同的入口，优先高亮第一个可见项。 */
  readonly selectors: readonly string[]
  readonly icon: IconName
  readonly title: string
  readonly body: string
  readonly tip: string
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    page: 'home',
    selectors: ['.quick-capture-field', '.px-input-bar', '#main-input-bar', '.home-capture-toggle', '.nebula-capsule'],
    icon: 'pencil',
    title: '记下第一条日程',
    body: '在首页输入「明天下午三点开项目周会」，再点输入框右端的箭头提交。',
    tip: '输入待办、地点或截止时间时，把已知的信息一起写上。'
  },
  {
    page: 'agent',
    selectors: ['.agent-page .composer'],
    icon: 'bubble',
    title: '在对话里核对安排',
    body: '检查识别出的时间和事项。如果安排有变，可以接着说「把周会改到下午四点」。',
    tip: '想接着上次的话题聊，打开「历史对话」。'
  },
  {
    page: 'agent',
    selectors: ['.composer-tools'],
    icon: 'mic',
    title: '发截图，或直接说',
    body: '收到会议通知时，可以上传截图。手边不方便打字，也可以点麦克风录音。',
    tip: 'Windows 安装版内置离线识图和转写。需要切换服务时，打开「连接设置」。'
  },
  {
    page: 'week',
    selectors: ['.week-controls .view-switch'],
    icon: 'week',
    title: '查看一周安排',
    body: '用「概览」看整周，切到「列表」逐日查看。想找一段空闲时间，就打开「时间轴」。',
    tip: '点「新建」可以直接填写日程。'
  },
  {
    page: 'home',
    selectors: ['.tile-assignments', '[data-view="assignments"]', '.nebula-belt-toggle'],
    icon: 'check',
    title: '管理待办和交付检查',
    body: '在「待办事项」记录还未定时间的任务，完成后勾选。有明确提交要求时，从任务打开「交付检查」，导入要求、逐项核对并记录提交结果。',
    tip: '灵感和临时笔记可以写在「随想」里。'
  },
  {
    page: 'goals',
    selectors: ['.goals-page .page-top-actions [aria-expanded]'],
    icon: 'target',
    title: '把目标拆成步骤',
    body: '点「新建目标」，写下想完成的事。查看 AI 拆解的步骤，按需修改，确认后助理会按时跟进。',
    tip: '每做完一步就勾选一次，进度条会同步更新。'
  },
  {
    page: 'goals',
    selectors: ['nav [data-page="focus"]'],
    icon: 'focus',
    title: '专注做一件事',
    body: '打开「专注」，填好事项和时长，点「开始专注」。也可以按当前日程的剩余时间计时。',
    tip: '需要切到其他窗口时，点「置顶浮窗」看倒计时。'
  },
  {
    page: 'home',
    selectors: ['.tile-review', '[data-view="review"]', '[aria-label*="复盘"]'],
    icon: 'calendar',
    title: '写手记和回顾',
    body: '打开首页的「复盘日记书」，选一天查看安排、写手记。可以补记实际用时或查看 AI 复盘。',
    tip: '在日记书中也可以修正专注步骤的完成状态。'
  },
  {
    page: 'profile',
    selectors: ['.art-tabs', '.art-demo', '.art-me'],
    icon: 'target',
    title: '查看成就作品',
    body: '从导航栏的头像进入个人主页，查看自己的完成记录。切换作品或点统计类别筛选；点「演示」可用示例体验变化。',
    tip: '像素主题可看像素世界，星云主题可看成就星图。'
  },
  {
    page: 'station',
    selectors: ['.station-toolbar'],
    icon: 'globe',
    title: '在监控站订阅更新',
    body: '添加网站、GitHub 仓库、RSS、公众号或邮件来源。先用「立即监测」核对动态，再选择检查频率与提醒方式。',
    tip: '网站可按主题和关键词筛选。把动态加入待办前，先打开原文核对。'
  },
  {
    page: 'friends',
    selectors: ['.fr-connect', '.fr-identity'],
    icon: 'friends',
    title: '邀请好友参加日程',
    body: '设置好友连接并交换名片后，可以发日程邀请。多人邀约可收集大家方便的时间和地点。',
    tip: '发送前核对收件人和发送内容。'
  },
  {
    page: 'community',
    selectors: ['.fw-filters', '.fw-search'],
    icon: 'bubble',
    title: '在社群查看和分享配置',
    body: '按分类或关键词查看帖子、收藏内容，也可以在帖子里附上自己的配置或插件。',
    tip: '导入前先展开帖子附件，核对配置或插件源码。'
  },
  {
    page: 'board',
    selectors: ['.board-actions', '.layout-presets'],
    icon: 'calendar',
    title: '布置自己的看板',
    body: '从「更多」打开「自定义看板」。进入编辑后添加打卡、空档或计时组件，并调整顺序和宽度。',
    tip: '可以从「日常」「工作」「生活」「极简」布局开始。'
  },
  {
    page: 'memory',
    selectors: ['.memory-form input', '.memory-form'],
    icon: 'pin',
    title: '管理长期记忆',
    body: '在「长期记忆」添加偏好、习惯和承诺，让助手在相关对话中参考。列表里可以置顶常用记忆或移除过时的记录。',
    tip: '从记忆的来源标签可以区分手动添加与助手学习。'
  },
  {
    page: 'plugins',
    selectors: ['.plugin-search', '.plugin-filters'],
    icon: 'panel',
    title: '查找和管理插件',
    body: '在插件市场按用途搜索。打开插件详情核对来源和权限，安装后可以在市场管理或停用。',
    tip: '也可以导入本机插件，或从「AI 开发文档」复制协议和示例。'
  },
  {
    page: 'more',
    selectors: ['[data-entry="settings-general"]'],
    icon: 'more',
    title: '调整外观和设置',
    body: '从「更多 → 通用」调整主题、字体、导航位置和输入习惯。到「提醒与打扰」设置提醒和安静时段。',
    tip: '桌面识别、设备互联和数据隐私也能从「更多」进入。'
  },
  {
    page: 'agent',
    selectors: ['[aria-label="连接设置"]'],
    icon: 'globe',
    title: '配置 AI 连接',
    body: '从对话页的「连接设置」分别选择文字、图片和语音服务。使用云端服务时填写模型和 API Key，测试后再保存。',
    tip: '用隐私选项检查不同模式下发送给服务商的内容。'
  },
  {
    page: 'home',
    selectors: ['button[aria-label="打开右下角小窗"]'],
    icon: 'mini',
    title: '小窗和后台提醒',
    body: '切到小窗，随时查看下一项安排。想在关闭窗口后继续收到提醒，可以让应用留在系统托盘里。',
    tip: '在「通用」里开启「关闭窗口时最小化到托盘」。'
  }
]
