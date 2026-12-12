import { useEffect, useRef, useState } from 'react'
import { useForumStore, errorMessage } from '../stores/forum-store'
import { selectPosts } from '../services/forumService'
import { ForumToolbar, type ForumPanel } from '../components/forum/ForumToolbar'
import { ForumDialog, Notice } from '../components/forum/ForumDialog'
import { PostCard } from '../components/forum/PostCard'
import { PostDetail } from '../components/forum/PostDetail'
import { PostEditor } from '../components/forum/PostEditor'
import { ImportedConfigs } from '../components/forum/ImportedConfigs'
import Icon from '../components/Icon'

type Panel = ForumPanel | { id: string; comments: boolean }

export default function CommunityPage() {
  const { posts, query, search, load, error, loading, reset, notify } = useForumStore()
  const [panel, setPanel] = useState<Panel>()
  const [photo, zoom] = useState<string>()
  const [resetting, setResetting] = useState(false)
  const root = useRef<HTMLElement>(null)
  const selected = typeof panel === 'object' ? posts.find(p => p.id === panel.id) : undefined
  const visible = selectPosts(posts, query)
  useEffect(() => { void load() }, [load])
  useEffect(() => { root.current?.scrollTo({ top: 0 }) }, [query])
  const close = () => setPanel(undefined)
  return <main ref={root} className="fw-page" aria-label="社群">
    <div className="fw-wrap">
      <ForumToolbar open={setPanel}/>
      {loading ? <p className="fw-empty">正在读取帖子…</p> : error ?
        <div className="fw-empty" role="alert">{error}<button className="fw-text" onClick={load}>重试</button></div> :
        <section className="fw-feed" aria-label="帖子列表">
          {visible.map(post => <PostCard key={post.id} post={post} zoom={zoom}
            open={comments => setPanel({ id: post.id, comments })}/>)}
          {!visible.length && <div className="fw-empty">
            <Icon name={query.filter === '我的收藏' ? 'bookmark' : 'search'} size={30}/>
            {query.filter === '我的收藏' && !query.keyword ? '还没有收藏的帖子' : '没有找到匹配的帖子'}
            <button className="fw-text" onClick={() => search({ keyword: '', filter: '全部' })}>查看全部帖子</button>
          </div>}
        </section>}
    </div>
    {panel === 'editor' && <PostEditor close={close}/>}
    {panel === 'imports' && <ImportedConfigs close={close}/>}
    {typeof panel === 'object' && selected && <PostDetail post={selected} comments={panel.comments} close={close} zoom={zoom}/>}
    {panel === 'reset' && <ForumDialog variant="small" title="重置演示数据" close={close}>
      <p>将恢复 5 条示例帖子，并清除本地新增的帖子、图片、点赞、收藏和评论。已导入的配置和助手设置会保留。</p>
      <footer className="fw-row">
        <button className="fw-secondary" onClick={close}>取消</button>
        <button className="fw-primary" disabled={resetting} onClick={async () => {
          setResetting(true)
          try { await reset(); close() }
          catch (err) { notify(errorMessage(err), true) }
          finally { setResetting(false) }
        }}>确认重置</button>
      </footer>
    </ForumDialog>}
    {photo && <ForumDialog variant="photo" title="图片预览" close={() => zoom(undefined)}>
      <img src={photo} alt="帖子大图"/>
    </ForumDialog>}
    {!panel && !photo && <Notice/>}
  </main>
}
