import type { IconName } from '../Icon'
import type { Page } from '../../stores/navigation-store'

export interface TourStep {
  readonly id: string
  /** 分组标题，显示在卡片顶部 */
  readonly group: string
  /** 进入该步前自动切换到的页面 */
  readonly page?: Page
  /** 高亮目标，按顺序尝试，命中第一个存在且在视口内的元素 */
  readonly selectors?: readonly string[]
  readonly icon: IconName
  readonly title: string
  readonly body: string
  readonly bullets?: readonly string[]
  readonly tip?: string
  /** 无高亮目标时居中显示 */
  readonly centered?: boolean
  /** 高亮环留白，小目标（如按钮）稍微多留一点 */
  readonly pad?: number
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'welcome',
    group: '开场',
    icon: 'spark',
    centered: true,
    title: '欢迎，我是你的 AI 日程助手',
    body: '我住在这台电脑里，只做三件事：把你的话变成日程、替你盯着需要坚持的事、记住你的偏好。',
    bullets: [
      '说「明天下午三点开项目周会」，我自动补好时间、提醒和冲突检查',
      '说「每周五跟进项目进度」，我会按时来问你进展，写回对话',
      '聊得多了我会记住你的习惯，越用越顺手'
    ],
    tip: '大概 1 分钟看完。Esc 随时退出，「更多 → 新手教程」可以重看。'
  },
  {
    id: 'nav',
    group: '阶段一 · 认识界面',
    page: 'home',
    selectors: ['#top-nav-bar', '.dock-nav'],
    icon: 'more',
    pad: 6,
    title: '五个入口都在顶部',
    body: '今天、对话、日程、目标、更多。前四个是每天都会用到的，看板、思维暗房和设置收在「更多」里。',
    bullets: [
      'Ctrl + 1 今天 · Ctrl + 2 对话 · Ctrl + 3 日程',
      'Ctrl + 4 目标 · Ctrl + 5 更多 · Ctrl + , 设置',
      '右侧地球/灯泡图标：切换深浅色，或打开右下角小窗'
    ]
  },
  {
    id: 'capture',
    group: '阶段一 · 认识界面',
    page: 'home',
    selectors: ['#main-input-bar', '.quick-capture-field'],
    icon: 'note',
    pad: 8,
    title: '一句话就能录入',
    body: '在今天的输入框里说人话就行，不用记格式。回车发送后会自动跳到对话，告诉你解析出的时间和事项。',
    bullets: [
      '「明天下午三点开项目周会」→ 自动排进明天的日程',
      '「今晚八点提醒我给妈妈打电话」→ 自动挂上提醒',
      '如果理解偏了，在对话里补一句「改成下午四点」即可'
    ],
    tip: 'Enter 发送、Shift + Enter 换行，可在设置 → 偏好里对调。'
  },
  {
    id: 'media',
    group: '阶段一 · 认识界面',
    page: 'home',
    selectors: ['#plus-btn', '.quick-mark'],
    icon: 'mic',
    pad: 10,
    title: '图片、文件、语音也能记',
    body: '点这个「+」能选图片和文件；输入框右侧的「语音」按下就直接说话，识别完自动发送。',
    bullets: [
      '一张会议通知截图 → 我读出时间地点，直接建成日程',
      '一段语音口述 → 转成文字再按日程解析',
      '图片和语音要先在设置里接一个服务商；本地模式只做文字解析'
    ]
  },
  {
    id: 'chat',
    group: '阶段二 · 核心玩法',
    page: 'agent',
    selectors: ['.agent-page'],
    icon: 'spark',
    pad: 4,
    title: '对话页：所有事都在这儿确认',
    body: '每条录入都会在这里展开：解析结果、候选事项、时间冲突，都由你点一下才算数。我不替你擅自改日程。',
    bullets: [
      '信息不全时我会追问，补一句就能继续',
      '重叠事项会给出冲突卡，选一个时间或保留两项',
      '每条消息可单独删除，删前会再确认一次'
    ],
    tip: '长对话不会丢早期内容：旧消息会滚动压缩成摘要带进上下文。'
  },
  {
    id: 'goals',
    group: '阶段二 · 核心玩法',
    page: 'goals',
    selectors: ['.goals-page', '.app-main'],
    icon: 'target',
    pad: 4,
    title: '目标：需要坚持的事交给我盯',
    body: '在对话里说「每天 21:00 提醒我复盘」「每隔 2 小时检查论文」，我会建一个目标并按时来问进展。',
    bullets: [
      '到点自动检查，把进度、摘要和下一步写回对话',
      '应用在后台时改用系统通知提醒你',
      '这一页可以立即跟进、暂停、标记完成或删除'
    ]
  },
  {
    id: 'week',
    group: '阶段二 · 核心玩法',
    page: 'week',
    selectors: ['.week-page', '.app-main'],
    icon: 'week',
    pad: 4,
    title: '日程：三种看法换着用',
    body: '同一周的数据有三种排法，右上角切换。想看清时间分布用时间轴，想扫读用列表，想抓重点用概览。',
    bullets: [
      '时间轴：按小时排，冲突一眼看见',
      '列表：按天顺序读，适合快速过一遍',
      '重叠事项会合并成「时间重叠 · N 项」分组卡'
    ]
  },
  {
    id: 'focus',
    group: '阶段二 · 核心玩法',
    page: 'home',
    selectors: ['.focus-cloud', '.focus-board'],
    icon: 'clock',
    pad: 6,
    title: '焦点词云：最近你在忙什么',
    body: '这张云从本周日程、进行中的目标、近 14 天的记忆和对话里提炼高频词，大词是重点。',
    bullets: [
      '点任意一个词，就能带着它继续问我',
      '只读本机数据，不外传',
      '每天打开位置固定，不会跳来跳去'
    ]
  },
  {
    id: 'darkroom',
    group: '阶段三 · 高手用法',
    page: 'darkroom',
    selectors: ['.darkroom-page', '.app-main'],
    icon: 'darkroom',
    pad: 4,
    title: '思维暗房：随手扔碎片',
    body: '半句话、链接、报错、截图都可以先扔进来，不用想归到哪里。碎片攒到三四枚，会自动显影成一张卡。',
    bullets: [
      '后台的「灵感缝合机」会找出跨时间的联系',
      '夜里自动生成「明日启动包」，早上直接照着做',
      '平时看不见的「高光急救包」，只在你自我怀疑或深夜疲惫时递出一张便签'
    ]
  },
  {
    id: 'settings',
    group: '阶段三 · 高手用法',
    page: 'settings',
    selectors: ['.settings-page', '.app-main'],
    icon: 'settings',
    pad: 4,
    title: '设置：接上 AI 和你的偏好',
    body: '文本、视觉、语音三条通道可以分别接不同服务商。顶部的「连接设置」管密钥，其余在这里调。',
    bullets: [
      '零成本方案：Groq 一个 Key 通吃三通道；或智谱 GLM 识图 + 硅基流动语音',
      '长期记忆：自动学习你提到的偏好、习惯和承诺，可手动增删置顶',
      '数据与隐私：日程和记忆都存在本机，Key 用系统加密保存'
    ],
    tip: '不配 AI 也能用：文字录入走本地规则解析，全程不联网。'
  },
  {
    id: 'tray',
    group: '阶段三 · 高手用法',
    icon: 'calendar',
    centered: true,
    title: '关掉窗口也别担心',
    body: '默认关闭窗口只是缩到系统托盘，我还在后台跑：提醒、目标跟进、每天 10:00 / 14:00 / 20:00 的询问都会照常。',
    bullets: [
      '托盘菜单可以打开主窗口、进小窗模式或彻底退出',
      '小窗模式是右下角悬浮条，只显示下一项安排',
      '早上 8:30 今日计划、晚上 21:30 回顾、周日 20:30 周回看，22:30–08:00 静默'
    ],
    tip: '完全退出后不会补发提醒，也不做回顾。'
  }
]
