import type { ForumPost, PostDraft } from '@shared/forum'

const samples: (PostDraft & { author: string; likes: number; bookmarks: number; imageId?: string; reply: string })[] = [
  {
    category: '过滤规则', author: '林间晚风', likes: 128, bookmarks: 56,
    title: '我的深度工作消息过滤方案，终于不用一直看群聊了',
    body: '把「答辩」「会议变更」这些不能漏掉的词加进管家监控列表。群里聊得再热闹，真正跟项目有关的消息也容易找到了。\n\n可以把项目代号也加进去。导入时会保留你原有的关键词。',
    configPayload: { type: 'filter', version: 1, name: '深度工作消息过滤', keywords: ['紧急', '截止', '答辩', '会议变更', '审批'] },
    reply: '加了项目代号之后，连临时改会议室的通知也能留意到了。'
  },
  {
    category: '日程 Prompt', author: '橙子同学', likes: 216, bookmarks: 103,
    title: '每天早上让 AI 帮我安排一天，只需要这一段提示词',
    body: '我习惯先把零散的待办发给助手，再让它按精力分配时间。最有用的一句是「留出缓冲」，不然上午第一场会拖堂，后面就全乱了。',
    configPayload: { type: 'prompt', version: 1, name: '每日智能时间规划',
      template: '根据我今天的日程和待办，先列出不能挪动的安排，再按照重要性和紧急程度排出三个优先事项。把最需要专注的任务放在上午，每段工作之间留出 15 分钟缓冲。遇到时间冲突先问我，暂时不要写入日历。' },
    reply: '试着把缓冲改成半小时，很适合两地通勤的日子。'
  },
  {
    category: '悬浮球皮肤', author: '银河漫游者', likes: 172, bookmarks: 84, imageId: 'demo:orb',
    title: '把桌面悬浮球变成一颗星云能量核心',
    body: '给桌面角落留了一颗带金色星环的蓝色行星。主窗口依旧用暖纸，悬浮球单独用星云轨道，晚上写东西时很喜欢这个组合。',
    configPayload: { type: 'orbSkin', version: 1, name: '星云能量核心', uiStyle: 'nebula' },
    reply: '和深色桌面很搭，星环细节好看。'
  },
  {
    category: '模型调优', author: '白噪声', likes: 96, bookmarks: 49,
    title: '分享一套更适合日程解析的低温度参数',
    body: '整理了一套偏保守的采样设置。处理长会议记录时我也会放宽等待时间。当前版本可以直接应用超时偏好，采样参数会留在本地供对照。',
    configPayload: { type: 'modelTuning', version: 1, name: '稳定日程解析模式',
      temperature: 0.1, topP: 0.8, timeouts: { relaxed: true } },
    reply: '慢网络下放宽超时很实用，终于不用反复重试了。'
  },
  {
    category: 'AI 翻车日常', author: '周五不加班', likes: 305, bookmarks: 18,
    title: '我让 AI 提醒我早点睡，它给我安排了凌晨三点的闹钟',
    body: '昨晚两点半，我说「半小时后提醒我，明天一定要早点睡」。三点整，它字正腔圆地提醒我：明天一定要早点睡。\n\n好消息是它记住了，坏消息是我刚睡着。',
    reply: '它甚至严格遵守了半小时这个要求。'
  }
]

export function seedPosts(now = Date.now()): ForumPost[] {
  return samples.map(({ reply, ...sample }, i) => {
    const createdAt = now - [2, 5, 23, 46, 72][i] * 3600000
    return { ...sample, id: 'example-' + i, createdAt, liked: false, bookmarked: false,
      comments: [{ id: 'reply-' + i, body: reply, createdAt: createdAt + 1800000, author: samples[(i + 2) % samples.length].author }] }
  })
}
