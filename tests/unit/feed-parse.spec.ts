import { describe, expect, it } from 'vitest'
import { parseFeedText } from '../../src/main/connectors/connector-service'

describe('订阅源解析', () => {
  it('解析 RSS 2.0 的标题、链接、摘要与时间', () => {
    const xml = `<?xml version="1.0"?>
      <rss version="2.0"><channel><title>学院通知</title>
        <item>
          <title><![CDATA[关于 2027 届保研工作的通知]]></title>
          <link>https://example.edu.cn/notice/1</link>
          <description><![CDATA[<p>请于 12 月 20 日前提交材料 &amp; 完成报名。</p>]]></description>
          <pubDate>Wed, 10 Dec 2025 08:00:00 GMT</pubDate>
          <guid>notice-1</guid>
        </item>
        <item>
          <title>招聘宣讲会</title>
          <link>https://example.edu.cn/notice/2</link>
          <description>本周五下午三点</description>
        </item>
      </channel></rss>`

    const items = parseFeedText(xml)
    expect(items).toHaveLength(2)
    expect(items[0]?.title).toBe('关于 2027 届保研工作的通知')
    expect(items[0]?.link).toBe('https://example.edu.cn/notice/1')
    expect(items[0]?.summary).toContain('请于 12 月 20 日前提交材料 & 完成报名。')
    expect(items[0]?.publishedAt).toBeTypeOf('number')
    expect(items[1]?.id).toBe('https://example.edu.cn/notice/2')
  })

  it('解析 Atom 的 alternate 链接与 published 时间', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>实验室开放日</title>
          <link rel="self" href="https://blog.example.com/entry/1"/>
          <link rel="alternate" href="https://blog.example.com/lab-day"/>
          <summary>本周六上午十点</summary>
          <published>2025-12-09T02:00:00Z</published>
          <id>tag:blog.example.com,2025:1</id>
        </entry>
      </feed>`

    const items = parseFeedText(xml)
    expect(items).toHaveLength(1)
    expect(items[0]?.link).toBe('https://blog.example.com/lab-day')
    expect(items[0]?.publishedAt).toBeTypeOf('number')
  })

  it('解析 JSON Feed', () => {
    const json = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      items: [
        {
          id: 'a1',
          title: '竞赛报名开始',
          url: 'https://example.com/posts/a1',
          summary: '面向全校本科生',
          date_published: '2025-12-08T12:00:00Z'
        }
      ]
    })

    const items = parseFeedText(json)
    expect(items).toHaveLength(1)
    expect(items[0]?.title).toBe('竞赛报名开始')
    expect(items[0]?.link).toBe('https://example.com/posts/a1')
  })

  it('空内容或坏内容不抛错', () => {
    expect(parseFeedText('')).toEqual([])
    expect(parseFeedText('not a feed')).toEqual([])
    expect(parseFeedText('{bad json')).toEqual([])
  })

  it('处理顶层数组中的有效条目和无效的 Unicode 数值实体', () => {
    const items = parseFeedText(JSON.stringify([null, { id: 'a', title: '更新 &#x1f680; &#1114112; &#xD800;' }]))
    expect(items).toHaveLength(1)
    expect(items[0]?.title).toBe('更新 🚀 � �')
    expect(parseFeedText('<item><title>通知 &#x110000;</title></item>')[0]?.title).toBe('通知 �')
  })
})
