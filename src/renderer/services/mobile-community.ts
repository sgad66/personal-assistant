import type { CommunityCommand } from '@shared/record-sync'
import { categories } from '@shared/forum'
import { useForumStore } from '../stores/forum-store'
import { forumService } from './forumService'

const textCategories = categories.filter(c => c !== '监控插件' && c !== '应用插件')

export async function mobileCommunity(cmd: CommunityCommand): Promise<Record<string, unknown>> {
  const { op, text, id, option } = cmd
  try {
    if (op === 'friends' || op === 'friendAdd' || op === 'chat') {
      if (op === 'friendAdd') await window.pa.social({ op: 'add', card: text })
      if (op === 'chat') {
        if (!text.trim() || text.length > 4000) throw new Error('消息长度须为 1 至 4000 字')
        await window.pa.social({ op: 'send', peer: id, draft: { type: 'chat', payload: { text } } })
      }
      const view = await window.pa.social({ op: 'inbox', peer: id || undefined })
      return {
        online: view.online, notice: view.error, card: view.card,
        friends: view.friends.map(({ pubkey, nickname, remark, state, unread }) => ({ id: pubkey, name: remark || nickname, state, unread })),
        history: view.history.map(({ incoming, message, pending }) => ({
          incoming, pending, text: message.type === 'chat' ? message.payload.text : '其他类型消息，请在电脑查看'
        }))
      }
    }
    if (op === 'publish') {
      const category = textCategories.find(c => c === id)
      if (!category) throw new Error('请选择发帖分类')
      await forumService.createPost({ title: option, body: text, category })
    } else if (op === 'comment') await forumService.addComment(id, text)
    else if (op === 'like') await forumService.toggleLike(id)
    else if (op === 'bookmark') await forumService.toggleBookmark(id)
    if (op !== 'forum') await useForumStore.getState().load()
    const posts = await forumService.getPosts()
    return {
      categories: textCategories,
      posts: posts.map(({ id, author, title, category, body, likes, liked, bookmarked, comments }) =>
        ({ id, author, title, category, body, likes, liked, bookmarked, comments }))
    }
  } catch (error) {
    return { notice: error instanceof Error ? error.message : '电脑端操作失败' }
  }
}
