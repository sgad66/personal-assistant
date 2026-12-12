import { parseConfig, type Category, type CommunityConfig, type ImportedConfig, type OrbSkin } from '@shared/forum'
import { forumService, configKey } from './forumService'
import { seedPosts } from './forumSeeds'

export interface ActiveSettings { keywords: string[]; relaxed: boolean; skin: OrbSkin }

export async function readAssistantSettings(): Promise<ActiveSettings> {
  const [settings, skin] = await Promise.all([window.pa.community.settings(), window.pa.community.orbSkin()])
  return { ...settings, skin }
}

export function isApplied(payload: CommunityConfig, imports: ImportedConfig[], active?: ActiveSettings) {
  if (!imports.some(item => configKey(item.payload) === configKey(payload))) return false
  if (payload.type === 'orbSkin') return active?.skin === payload.uiStyle
  if (payload.type === 'filter') return payload.keywords.every(word => active?.keywords.includes(word))
  if (payload.type === 'modelTuning' && payload.timeouts) return active?.relaxed === payload.timeouts.relaxed
  return true
}

export async function applyCommunityConfig(input: unknown) {
  const payload = parseConfig(input)
  let message = '已应用，日程模板已保存，可在助手中使用'
  const imports = await forumService.importConfig(payload, async config => {
    switch (config.type) {
      case 'filter':
        await window.pa.community.mergeKeywords(config.keywords)
        message = '已应用，关键词已合并到管家的监控列表'
        break
      case 'orbSkin':
        await window.pa.community.orbSkin(config.uiStyle)
        message = '已应用，悬浮球皮肤已更新'
        break
      case 'modelTuning':
        if (config.timeouts) await window.pa.community.setRelaxed(config.timeouts.relaxed)
        message = config.timeouts ? '超时偏好已应用，采样参数已保存为本地预设' : '采样参数已保存为本地预设'
        break
      case 'prompt': break
    }
  })
  return { imports, message }
}

// Export an explicit set of shareable fields. Never serialize the assistant's configuration object.
export async function exportCommunityConfig(category: Category): Promise<CommunityConfig> {
  switch (category) {
    case '过滤规则': {
      const { keywords } = await window.pa.community.settings()
      if (keywords.length) return parseConfig({ type: 'filter', name: '我的监控关键词', keywords })
      break
    }
    case '悬浮球皮肤': {
      const skin = await window.pa.community.orbSkin()
      return parseConfig({ type: 'orbSkin', name: '我的悬浮球皮肤',
        uiStyle: skin === 'follow' ? document.documentElement.dataset.uiTheme : skin })
    }
    case '模型调优': {
      const { relaxed } = await window.pa.community.settings()
      const last = (await forumService.getImportedConfigs()).find(item => item.payload.type === 'modelTuning')?.payload
      return parseConfig({ type: 'modelTuning', name: '我的模型预设', temperature: 0.1, topP: 1,
        ...last, timeouts: { relaxed } })
    }
    case '日程 Prompt': {
      const last = (await forumService.getImportedConfigs()).find(item => item.payload.type === 'prompt')
      if (last) return last.payload
      break
    }
    case 'AI 翻车日常': break
  }
  const examples = seedPosts()
  return examples.find(p => p.category === category)?.configPayload ?? examples[1].configPayload!
}
