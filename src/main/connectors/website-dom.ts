// Static code runs in an isolated world. Do not read input values, storage, cookies or HTML.
const inspect = String.raw`(detail => {
  const text = (node, limit) => (node?.innerText || node?.textContent || '').trim().slice(0, limit)
  const title = document.title.trim()
  if (document.querySelector('input[type="password"],form[action*="/login"]') ||
      /统一身份认证|统一认证登录|登录|登入|sign in|log in|authentication required/i.test(title) ||
      /^(?:请先登录|登录已过期|会话已过期|请重新登录|未登录)/.test(text(document.body, 60))) {
    return { login: true, links: [], body: '' }
  }
  const content = document.querySelector('#vsb_content, .v_news_content, .wp_articlecontent, .article-content, .articleContent, .news-content, article, main, #content, .content')
  const root = detail && content ? content : document
  const links = []
  for (const a of root.querySelectorAll('a[href]')) {
    if (links.length >= 500) break
    if (a.closest('nav, header, footer, aside, form, [hidden], .nav, .menu, .pagination, .breadcrumb') ||
        !a.getClientRects().length || a.getAttribute('href').startsWith('#')) continue
    const row = a.closest('li, tr, .item, .news-item, .list-item, .news, .row, dd, dl, p')
    const near = text(row || a.parentElement, 400)
    const date = near.match(/(?:^|[^\d])((?:20\d{2}[-./年])?\d{1,2}[-./月]\d{1,2}日?)(?!\d)/)?.[1]
    const label = text(a, 220)
    links.push({ href: a.href.slice(0, 2049), title: a.title.trim().slice(0, 220) || label, date, row: !!row })
  }
  if (!detail) return { login: false, links, body: '' }
  const copy = (content || document.body).cloneNode(true)
  copy.querySelectorAll('input, select, textarea, form, button, script, noscript, style, iframe, nav, header, footer, aside, [hidden], [aria-hidden=true]').forEach(node => node.remove())
  return { login: false, links, body: text(copy, 12000).replace(/\s+/g, ' ') }
})`

export const WEBSITE_DOM = { detail: inspect + '(true)', list: inspect + '(false)' }
