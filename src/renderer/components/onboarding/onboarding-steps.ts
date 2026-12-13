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
    selectors: ['.quick-capture-field', '#main-input-bar', '.home-capture-toggle', '.nebula-capsule'],
    icon: 'pencil',
    title: '记下第一条日程',
    body: '在首页输入时间和要做的事，比如「明天下午三点开项目周会」，再点发送。',
    tip: '按 Esc 可退出教程，随时能在「更多」里重看。'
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
    tip: '首次使用时，在「连接设置」中配置识图和语音识别。'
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
    page: 'goals',
    selectors: ['.goals-page .page-top-actions [aria-expanded]', 'nav [data-page="goals"]'],
    icon: 'target',
    title: '定期跟进目标',
    body: '点「新建目标」，选好跟进时间。比如每周五下午，回顾一次这周的阅读进度。',
    tip: '跟进记录保存在对话里。你也可以随时暂停目标。'
  },
  {
    page: 'goals',
    selectors: ['nav [data-page="focus"]'],
    icon: 'focus',
    title: '专注做一件事',
    body: '打开「专注」，填好事项和时长，点「开始专注」。如果有正在进行的日程，也可以直接按日程计时。',
    tip: '需要切到其他窗口时，点「置顶浮窗」看倒计时。'
  },
  {
    page: 'home',
    selectors: ['nav[aria-label="主导航"]'],
    icon: 'friends',
    title: '好友与社群',
    body: '在「好友」里交换名片、发送日程邀请。在「社群」里浏览帖子，收藏喜欢的配置。',
    tip: '用 Ctrl + 6 打开好友，Ctrl + 7 打开社群。'
  },
  {
    page: 'more',
    selectors: ['nav [data-page="more"]'],
    icon: 'more',
    title: '自定义看板和外观',
    body: '「更多」里的看板可以添加打卡、计时等组件。打开「通用」可切换三种主题和导航栏位置。',
    tip: '在「长期记忆」里查看、修改或删除已记录的偏好。'
  },
  {
    page: 'settings',
    selectors: ['button[aria-label="打开右下角小窗"]'],
    icon: 'mini',
    title: '小窗和后台提醒',
    body: '切到小窗，随时查看下一项安排。要让提醒继续生效，关闭主窗口时请保留系统托盘中的应用。',
    tip: '「通用」里可以设置关闭窗口时是否收起到托盘。'
  }
]
