import type { ForumPost } from '@shared/forum'
import { categories } from '@shared/forum'
import { useForumStore } from '../../stores/forum-store'
import Icon from '../Icon'
import { ConfigAttachment } from './ConfigAttachment'
import { PluginAttachment } from './PluginAttachment'
import { cleanThoughtHtml } from '../home/thoughts'
import { usePhoto } from './image'

export function timeLabel(date: number) {
  const minutes = Math.floor((Date.now() - date) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  return new Date(date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}
export function Author({ author, at }: { author: string; at: number }) {
  return <div className="fw-author">
    <span className="fw-avatar" data-hue={author.charCodeAt(0) % 5} aria-hidden="true">{Array.from(author)[0]}</span>
    <span><b>{author}</b><time dateTime={new Date(at).toISOString()}>{timeLabel(at)}</time></span>
  </div>
}

export function PostCard({ post, open, zoom, detail = false }: {
  post: ForumPost; open: (comments: boolean) => void; zoom: (url: string) => void; detail?: boolean
}) {
  const photo = usePhoto(post.imageId)
  const interact = useForumStore(s => s.interact)
  const Heading = detail ? 'h3' : 'h2'
  return <article className="fw-post" data-category={categories.indexOf(post.category)} onClick={e => {
    if (!detail && !(e.target as Element).closest('button, pre, .fw-attachment') && !window.getSelection()?.toString()) open(false)
  }}>
    <header className="fw-row">
      <Author author={post.author} at={post.createdAt}/>
      <span className="fw-category">{post.category}</span>
    </header>
    <Heading>{detail ? post.title : <button onClick={() => open(false)}>{post.title}</button>}</Heading>
    {post.bodyHtml
      ? <div className="fw-body fw-rich" dangerouslySetInnerHTML={{ __html: cleanThoughtHtml(post.bodyHtml) }}/>
      : <p className="fw-body">{post.body}</p>}
    {photo && <button className="fw-picture" aria-label="预览大图" onClick={() => zoom(photo)}>
      <img src={photo} alt={post.title} loading="lazy"/>
    </button>}
    {photo === '' && <small>图片暂时无法读取</small>}
    {post.configPayload && <ConfigAttachment payload={post.configPayload} detail={detail}/>}
    {post.category === '监控插件' && post.pluginSource && <PluginAttachment source={post.pluginSource}/>}
    <footer className="fw-row fw-actions">
      <button aria-label={post.liked ? '取消点赞' : '点赞'} aria-pressed={post.liked} onClick={() => interact(post.id, 'like')}>
        <Icon name="heart" size={17}/>{post.likes}
      </button>
      <button aria-label="评论" onClick={() => open(true)}><Icon name="bubble" size={17}/>{post.comments.length}</button>
      <button aria-label={post.bookmarked ? '取消收藏' : '收藏'} aria-pressed={post.bookmarked} onClick={() => interact(post.id, 'bookmark')}>
        <Icon name="bookmark" size={16}/>{post.bookmarks}
      </button>
      {!detail && <button className="fw-read" onClick={() => open(false)}>查看详情<Icon name="chevronRight" size={14}/></button>}
    </footer>
  </article>
}
