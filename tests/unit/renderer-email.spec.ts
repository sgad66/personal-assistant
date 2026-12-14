// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import EmailMonitor from '@renderer/components/EmailMonitor'
import { EMAIL_PRESETS, type ConnectorsView, type EmailConnectInput, type StationSourceEdit } from '@shared/connectors'

it('连接时限定发件人，检索后添加另一位，开关 AI、查看整理结果并恢复全部', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const account = 'me@example.org'
  const address = 'office@example.org'
  const other = 'contest@example.org'
  const update = { subject: '课程通知', sender: '教学办', senderAddress: address, time: Date.now() }
  const historical = { ...update, subject: '旧报名表', sender: '组委会', senderAddress: other }
  let view: ConnectorsView = {
    items: [], emailPresets: EMAIL_PRESETS, weReadAccounts: [], feeds: [], plugins: [], articles: {},
    station: { intervalMinutes: 0, notification: 'station' }
  }
  const connectEmail = vi.fn(async (input: EmailConnectInput) => ({ ok: true, message: '已连接', view: {
    ...view, items: [{ id: 'email', account, state: 'on', received: 1, detail: '', canConnect: true, name: '邮件' }],
    emailSenders: input.senders, emailUseAssistant: input.useAssistant, emailUpdates: [update]
  } }))
  const editSource = vi.fn(async (input: StationSourceEdit) => {
    if (input.kind !== 'emailMonitoring') throw new Error('不能改授权码')
    return { ok: true, message: '已保存', view: { ...view, emailSenders: input.senders, emailUseAssistant: input.useAssistant } }
  })
  const searchEmail = vi.fn(async () => ({ ok: true, updates: [historical], total: 1 }))
  const checkFeeds = vi.fn(async () => ({ ok: true, message: '已检查', view }))
  const disconnect = vi.fn(async () => ({ ok: true, message: '已断开', view: { ...view, items: [], emailUpdates: [] } }))
  vi.stubGlobal('pa', {
    app: { getAiConfig: async () => ({ view: { channels: { text: { availability: 'available', model: 'demo-model' } } } }) },
    connectors: { connectEmail, editSource, searchEmail, checkFeeds, disconnect }
  })
  function render(next: ConnectorsView) {
    view = next
    root.render(createElement(EmailMonitor, {
      key: view.items[0]?.account ?? '', view, hidden: false, disabled: false, searching: false,
      updates: view.emailUpdates ?? [], onView: render
    }))
  }
  const click = (name: string) => act(async () => {
    const button = Array.from(host.querySelectorAll('button')).find(el => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name)
    if (!button || button.disabled) throw new Error('找不到可用按钮 ' + name)
    button.click()
  })
  const input = (name: string) => host.querySelector<HTMLInputElement>('[name="' + name + '"]')!
  try {
    await act(async () => render(view))
    await click('添加邮箱')
    input('email').value = account
    input('password').value = 'fixture'
    input('senders').value = address
    expect(input('useAssistant').checked).toBe(false)
    await click('连接邮箱')
    expect(connectEmail).toHaveBeenCalledWith(expect.objectContaining({ senders: [address], stationOnly: true, useAssistant: false }))
    expect(host.querySelector('form')).toBeNull()
    await click('检查新邮件')
    expect(checkFeeds).toHaveBeenCalledWith('email')
    await click('检索邮件')
    input('query').value = '组委会'
    host.querySelector<HTMLSelectElement>('[name="field"]')!.value = 'from'
    expect(searchEmail).not.toHaveBeenCalled()
    await click('检索收件箱')
    expect(searchEmail).toHaveBeenCalledWith({ account, field: 'from', query: '组委会' })
    expect(host.textContent).toContain('旧报名表')
    await click('监测发件人 ' + other)
    expect(input('senders').value).toBe(address + '\n' + other)
    expect(editSource).not.toHaveBeenCalled()
    await click('保存发件人')
    expect(view.emailSenders).toEqual([address, other])
    await click('收起检索')
    expect(host.textContent).not.toContain('旧报名表')
    await click('AI 整理')
    expect(host.textContent).toContain('demo-model')
    expect(host.textContent).toContain('脱敏')
    await click('开启 AI 整理')
    expect(editSource).toHaveBeenLastCalledWith({ kind: 'emailMonitoring', account, senders: [address, other], useAssistant: true })
    await act(async () => render({ ...view, emailUpdates: [{ ...update, digest: {
      category: '待办理', summary: '课程答辩安排有变。', actions: ['上传作业'], deadline: '周三下午'
    } }] }))
    expect(host.querySelector('.mail-digest')?.textContent).toContain('AI · 待办理')
    expect(host.querySelector('.mail-digest li')?.textContent).toBe('上传作业')
    expect(host.querySelector('.mail-deadline')?.textContent).toContain('周三下午')
    await click('已指定 2 位发件人')
    await click('清空名单')
    await click('保存发件人')
    expect(view.emailSenders).toEqual([])
    expect(view.emailUseAssistant).toBe(true)
    await click('AI 整理已开启')
    await click('关闭 AI 整理')
    expect(view.emailUseAssistant).toBe(false)
    await click('更新邮箱授权码')
    expect(input('password').value).toBe('')
    await click('取消')
    await click('断开邮箱')
    expect(disconnect).not.toHaveBeenCalled()
    expect(host.querySelector('.mail-disconnect')?.textContent).toContain('原邮箱中的邮件会保留')
    expect(host.querySelector('.mail-actions .btn-primary:disabled')).not.toBeNull()
    await click('取消')
    expect(host.textContent).toContain('课程答辩安排有变。')
    expect(disconnect).not.toHaveBeenCalled()
    await click('断开邮箱')
    await click('确认断开邮箱')
    expect(disconnect).toHaveBeenCalledWith('email')
    expect(host.querySelector('[aria-label="添加邮箱"]')).not.toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
