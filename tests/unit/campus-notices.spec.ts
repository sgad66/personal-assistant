import { describe, expect, it } from 'vitest'
import { campusNoticeLink, newCampusNotices, readCampusNotices } from '@main/web/campus-notices'

function row(id: string, date: string, title: string) {
  return {
    url: '/xntz_content.jsp?urltype=news.NewsContentUrl&wbtreeid=1158&wbnewsid=' + id,
    date,
    title
  }
}

describe('北邮校内通知', () => {
  it('跳过排在顶部的旧通知，同日保留页面顺序', () => {
    const notices = readCampusNotices([
      row('138177', '2026-03-28', '旧通知'),
      row('144830', '2026-12-11', '合同管理通知'),
      { ...row('144839', '2026-12-11', '游泳俱乐部招募通知'), url: '/xntz_content.jsp?wbnewsid=144839&wbtreeid=1605&urltype=news.NewsContentUrl' }
    ])

    expect(notices.map(({ id }) => id)).toEqual(['144830', '144839', '138177'])
    expect(newCampusNotices(notices, new Set())).toEqual([])
    expect(newCampusNotices(notices, new Set(['138177'])).map(({ id }) => id)).toEqual(['144830', '144839'])
    expect(newCampusNotices(notices, new Set(['138177', '144830', '144839']))).toEqual([])
  })

  it('忽略重复通知、无效日期和站外链接', () => {
    const valid = row('144830', '2026-12-11', '合同管理通知')
    const duplicate = { ...valid, url: valid.url.replace('1158', '1605') }
    const external = { ...valid, url: 'https://example.com' + valid.url }

    expect(readCampusNotices([valid, duplicate, external, row('3', '2026-02-30', '日期无效')])).toHaveLength(1)
    expect(campusNoticeLink(external.url)).toBeUndefined()
    expect(campusNoticeLink(valid.url + '&ticket=test')?.url).toBe('http://my.bupt.edu.cn' + valid.url)
  })
})
