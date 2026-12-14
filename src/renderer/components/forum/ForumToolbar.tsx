import { useEffect, useRef, useState } from 'react'
import { categories, type Filter } from '@shared/forum'
import { useForumStore } from '../../stores/forum-store'
import Icon from '../Icon'

export type ForumPanel = 'editor' | 'imports' | 'reset'
const filters: Filter[] = ['全部', ...categories, '我的收藏']

export function ForumToolbar({ open }: { open: (panel: ForumPanel) => void }) {
  const { query, search } = useForumStore()
  const [menu, setMenu] = useState(false)
  const tools = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => { if (!tools.current?.contains(e.target as Node)) setMenu(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])

  return <header className="fw-toolbar">
    <div className="fw-row fw-toolbar-head">
      <h1>创意工坊</h1>
      <div className="fw-search">
        <Icon name="search" size={17}/>
        <input type="search" aria-label="搜索帖子" placeholder="搜索帖子、插件、配置或作者" value={query.keyword}
          onChange={e => search({ keyword: e.target.value })}/>
      </div>
      <button className="fw-primary" onClick={() => open('editor')}><Icon name="plus" size={17}/>发布帖子</button>
      <div className="fw-menu" ref={tools}>
        <button className="fw-icon" aria-expanded={menu} aria-label="社群更多操作" onClick={() => setMenu(!menu)}>
          <Icon name="more"/>
        </button>
        {menu && <div className="fw-menu-list" onClick={() => setMenu(false)}>
          <button onClick={() => search({ filter: '我的收藏' })}><Icon name="bookmark" size={16}/>我的收藏</button>
          <button onClick={() => open('imports')}><Icon name="download" size={16}/>已导入配置</button>
          <button onClick={() => open('reset')}><Icon name="refresh" size={16}/>重置演示数据</button>
        </div>}
      </div>
    </div>
    <div className="fw-row fw-filter-row">
      <div className="fw-filters" role="group" aria-label="分类筛选">
        {filters.map(filter => <button key={filter} aria-pressed={query.filter === filter}
          onClick={() => search({ filter })}>
          {filter === '我的收藏' && <Icon name="bookmark" size={14}/>}{filter}
        </button>)}
      </div>
      <div className="fw-sort" role="group" aria-label="帖子排序">
        {(['最新', '最热'] as const).map(sort => <button key={sort} aria-pressed={sort === query.sort}
          onClick={() => search({ sort })}>{sort}</button>)}
      </div>
    </div>
  </header>
}
