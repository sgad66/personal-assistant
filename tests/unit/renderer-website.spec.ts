// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { WebsiteMonitor as Monitor } from '@main/connectors/website-monitor'
import WebsiteMonitor from '@renderer/components/WebsiteMonitor'
import { searchStation } from '@renderer/pages/station-search'
import type { ConnectorsView } from '@shared/connectors'
import { BUPT_NOTICES, type WebsiteAction } from '@shared/website'

it('用现有登录从两个入口添加主题，切换、搜索、重启及移除时保留重叠通知', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const links = ['校园竞赛通知', '期末考试安排', '竞赛与考试安排'].map((title, i) => ({ title, href: '/info/' + i + '.html' }))
  const browser = {
    read: vi.fn(async () => ({ body: '', login: false, links })), attachment: vi.fn(),
    remember: vi.fn(async () => 'saved' as const), open: vi.fn(), clear: vi.fn(), stop: vi.fn()
  }
  let saved: unknown
  const vault = {
    read: () => structuredClone(saved),
    write: (_key: string, data: unknown) => { saved = structuredClone(data); return true }
  }
  const start = () => new Monitor({ browser, vault }, { changed: () => render(), publish: vi.fn(), clock: Date.now })
  let monitor = start()
  const view = (): ConnectorsView => ({
    websites: monitor.view(), plugins: [], feeds: [], items: [], emailPresets: [], weReadAccounts: [], articles: {},
    station: { intervalMinutes: 0, notification: 'station' }
  })
  function render(query = '') {
    const current = view()
    root.render(createElement(WebsiteMonitor, {
      view: current, onView: () => render(), disabled: false, hidden: false, searching: !!query, matches: searchStation(current, query).sites
    }))
  }
  vi.stubGlobal('pa', {
    app: { getAiConfig: async () => ({}) },
    connectors: { website: async (input: WebsiteAction) => ({ ...monitor.action(input), view: view() }) }
  })
  const click = (name: string) => act(async () => {
    const button = Array.from(host.querySelectorAll('button')).find(el => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name)
    if (!button || button.disabled) throw new Error('找不到可用按钮 ' + name)
    button.click()
  })
  const fill = (field: string, value: string) => { host.querySelector<HTMLInputElement>('input[name="' + field + '"]')!.value = value }
  const titles = () => Array.from(host.querySelectorAll('.website-notice .station-link'), el => el.textContent?.replace(' ↗', ''))
  try {
    await act(async () => {
      monitor.action({ action: 'add', name: '校园门户', url: BUPT_NOTICES, confirmCampusHttp: true, keywords: '竞赛', intervalMinutes: 5, details: false })
    })
    await click('添加主题')
    fill('name', '教务')
    fill('keywords', '竞赛')
    await click('保存主题')
    expect(host.querySelector('[role=alert]')?.textContent).toContain('已有相同')
    fill('keywords', '考试，补考')
    await click('保存主题')
    expect(titles()).toEqual(['期末考试安排', '竞赛与考试安排'])
    await click('编辑主题')
    fill('name', '考试')
    await click('保存主题')
    await click('竞赛')
    expect(titles()).toEqual(['校园竞赛通知', '竞赛与考试安排'])
    await click('全部主题')
    expect(titles()).toHaveLength(3)
    await click('添加网站')
    await click('填入北邮校园门户')
    expect(host.textContent).toContain('已在监听')
    fill('keywords', '奖学金')
    await click('保存主题')
    expect(host.querySelectorAll('.website-source')).toHaveLength(1)
    await click('奖学金')
    expect(titles()).toEqual([])
    await act(async () => render('补考 期末'))
    expect(titles()).toEqual(['期末考试安排'])
    monitor.stop()
    monitor = start()
    await act(async () => render())
    await click('考试')
    await click('移除主题')
    await click('确认移除主题')
    expect(titles()).toEqual(['校园竞赛通知', '竞赛与考试安排'])
    expect(host.textContent).toContain('登录状态已在本机加密保存')
    expect(browser.open).toHaveBeenCalledTimes(1)
    expect(browser.clear).not.toHaveBeenCalled()
  } finally {
    monitor.stop()
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
