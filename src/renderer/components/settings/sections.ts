import type { IconName } from '../Icon'
import type { SettingsSection } from '../../stores/navigation-store'

export interface SettingsSectionMeta {
  readonly key: SettingsSection
  readonly title: string
  readonly hint: string
  readonly icon: IconName
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  { key: 'general', title: '通用', hint: '主题外观、快捷键、开机与托盘', icon: 'settings' },
  { key: 'notify', title: '提醒与打扰', hint: '监控站、通知方式、防打扰频率、截止提醒与每日关怀', icon: 'clock' },
  { key: 'vision', title: '桌面识别', hint: '后台桌面监听、原始截图存档', icon: 'image' },
  { key: 'ai', title: 'AI 与连接', hint: '模型密钥、联网搜索、本地引擎、消息接入', icon: 'globe' },
  { key: 'devices', title: '手机互通', hint: '局域网配对安卓端，同步日程与对话', icon: 'refresh' },
  { key: 'social', title: '好友互联', hint: '设置昵称和本机地址，开启或关闭好友连接', icon: 'friends' },
  { key: 'data', title: '数据与隐私', hint: '存储位置、缓存、隐私与本地记录', icon: 'history' }
]
