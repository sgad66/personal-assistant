import { useEffect, useRef, useState } from 'react'
import type { ForumPost } from '@shared/forum'
import { useForumStore } from '../../stores/forum-store'
import { Author, PostCard } from './PostCard'
import { ForumDialog } from './ForumDialog'
import Icon from '../Icon'

export function PostDetail({ post, comments, close, zoom }: {
  post: ForumPost; comments: boolean; close: () => void; zoom: (url: string) => void
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const interact = useForumStore(s => s.interact)
  function focusComment() {
    input.current?.focus()
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }
  useEffect(() => {
    if (comments) focusComment()
  }, [comments])
  return <ForumDialog title="帖子详情" variant="drawer" close={close} help="community">
    <div className="fw-scroll" ref={scroll}>
      <PostCard post={post} open={focusComment} zoom={zoom} detail/>
      <section className="fw-comments" aria-label="全部评论">
        <h3>评论 <span>{post.comments.length}</span></h3>
        {post.comments.map(c => <article key={c.id}>
          <Author author={c.author} at={c.createdAt}/><p>{c.body}</p>
        </article>)}
        {!post.comments.length && <p>还没有评论，来聊聊你的想法吧。</p>}
      </section>
    </div>
    <form className="fw-row fw-comment-form" onSubmit={async e => {
      e.preventDefault()
      if (sending || !text.trim()) return
      setSending(true)
      if (await interact(post.id, 'comment', text)) {
        setText('')
        requestAnimationFrame(focusComment)
      }
      setSending(false)
    }}>
      <textarea aria-label="评论内容" ref={input} placeholder="写下你的评论…" value={text} readOnly={sending}
        maxLength={1000} rows={2} onChange={e => setText(e.target.value)}/>
      <button className="fw-primary" disabled={!text.trim() || sending}><Icon name="send" size={15}/>发表评论</button>
    </form>
  </ForumDialog>
}
