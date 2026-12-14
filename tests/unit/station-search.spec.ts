import { expect, it } from 'vitest'
import { searchStation } from '../../src/renderer/pages/station-search'
import { WE_READ_ACCOUNTS, type ConnectorsView } from '../../src/shared/connectors'

const view: ConnectorsView = {
  station: { intervalMinutes: 0, notification: 'station' }, emailPresets: [], plugins: [],
  items: [{ id: 'email', name: '邮件', state: 'on', account: 'demo@example.org', received: 2, detail: '', canConnect: true }],
  emailUpdates: [{ subject: '报名', sender: '教学办', time: 1 }, { subject: '课表', sender: '教务处', time: 2 }],
  websites: [{
    id: 'portal', name: '校园门户', url: 'https://campus.example/', intervalMinutes: 0, keywords: ['活动'],
    topics: [{ id: 'events', name: '', keywords: ['活动'] }],
    checking: false, browsing: false, details: true, session: 'none',
    updates: [
      { id: '1', title: '竞赛', summary: '提交作品', attachments: ['说明.pdf'], matches: [{ topicId: 'events' }] },
      { id: '2', title: '报名', matches: [{ topicId: 'events' }] }
    ]
  }],
  feeds: [
    { id: 'repo', name: 'App', url: 'https://github.com/dev/app', keywords: ['fix'], received: 2,
      updates: [{ title: 'v1.0', time: 1 }, { title: 'v2.0', time: 2 }] },
    { id: 'wx', name: '校报', url: 'https://example.org/rss', wechat: true, keywords: [], received: 0 }
  ],
  weReadAccounts: WE_READ_ACCOUNTS,
  articles: { wx: { ok: true, title: '报名须知', time: 1, link: 'https://mp.weixin.qq.com/s/mock' } }
}

it('跨分类查已有内容，匹配来源时仍可管理该来源', () => {
  const results = searchStation(view, '报名')
  expect(results.sites.get('portal')?.map(item => item.id)).toEqual(['2'])
  expect(results.publishers.map(item => item.name)).toEqual(['校报'])
  expect(results.messages?.map(item => item.sender)).toEqual(['教学办'])
  expect(results.sources).toEqual([])
  expect(searchStation(view, '北邮青年').publishers).toHaveLength(1)
  expect(searchStation(view, 'demo@').messages).toHaveLength(2)
  expect(searchStation(view, '  ').publishers).toHaveLength(3)
})

it('按网站主题与关键词找对应记录，不拼接两个主题的结果，空主题仍可编辑', () => {
  const site = view.websites![0]
  const multi = { ...view, websites: [{
    ...site, topics: [...site.topics, { id: 'course', name: '教务', keywords: ['选课'] }, { id: 'empty', name: '', keywords: ['奖学金'] }],
    updates: [...site.updates, { id: '3', title: '退补安排', matches: [{ topicId: 'course' }] }]
  }] }
  expect(searchStation(multi, '校园 教务').sites.get('portal')?.map(row => row.id)).toEqual(['3'])
  expect(searchStation(multi, '选课 退补').sites.get('portal')).toHaveLength(1)
  expect(searchStation(multi, '教务 作品').sites.size).toBe(0)
  expect(searchStation(multi, '奖学金').sites.get('portal')).toEqual([])
})

it('多词支持跨字段、全半角和大小写，不能混用同一来源的不同记录', () => {
  expect(searchStation(view, '  ＡＰＰ　Ｆix v2  ').sources[0].updates).toEqual([{ title: 'v2.0', time: 2 }])
  expect(searchStation(view, '门户 作品 PDF').sites.get('portal')).toHaveLength(1)
  expect(searchStation(view, '作品 报名').sites.size).toBe(0)
  expect(searchStation(view, '教学办 课表').messages).toBeUndefined()
  expect(searchStation(view, '活动').sites.get('portal')).toHaveLength(2)
  expect(view.feeds[0].updates).toHaveLength(2)
})

it('邮件按地址、摘要、行动与期限在同一封内检索，尚未收信的发件人也能定位', () => {
  const mail: ConnectorsView = {
    ...view, emailSenders: ['office@example.org', 'new@example.org'],
    emailUpdates: [
      { ...view.emailUpdates![0], senderAddress: 'Office@example.org', digest: {
        category: '待办理', summary: '竞赛报名即将结束', actions: ['上传证明'], deadline: '周三'
      } },
      view.emailUpdates![1]
    ]
  }
  expect(searchStation(mail, 'office@ 待办理 竞赛 上传 周三').messages).toEqual([mail.emailUpdates![0]])
  expect(searchStation(mail, 'new@').messages).toEqual([])
  expect(searchStation(mail, 'office@ 课表').messages).toBeUndefined()
})
