// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { DelayPanel } from '@renderer/context/DelayPanel'
import { Actions } from '@renderer/components/friends/Messages'
import { useNavigationStore } from '@renderer/stores/navigation-store'
import { readAssignments, sortAssignments } from '@renderer/components/home/AssignmentTodos'
import type { Entry, SocialAction } from '@shared/social'

afterEach(() => {
  useNavigationStore.setState(useNavigationStore.getInitialState(), true)
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('uses only the delay signal from a friend, then requires a recipient and separate send confirmation', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const now = Date.now()
  const social = vi.fn(async (_action: SocialAction) => ({
    online: true, friends: [{pubkey:'friend-id', nickname:'同学'}]
  }))
  const week = async () => ({days:[{items:[{eventId:'1', title:'聚会',startAt:now+3600000,endAt:now+7200000}]}]})
  vi.stubGlobal('pa', {social, schedule:{week}})
  const entry = { incoming: true, message: { type:'chat', payload: {text:'取件码1234，堵车晚到半小时'} } } as Entry
  const host = document.createElement('div')
  const root = createRoot(host)
  const click = async (text:string) => {
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === text)
    if (!button) throw new Error(text)
    await act(async () => button.click())
  }
  try {
    await act(async () => root.render(createElement(Actions, { entry, run:vi.fn(), send:vi.fn() })))
    await click('推演延误 30 分钟')
    expect(useNavigationStore.getState().delayHint).toEqual({cause:'traffic', minutes:30, incoming:true})
    await act(async () => root.render(createElement(DelayPanel)))
    const draft = host.querySelector<HTMLTextAreaElement>('[aria-label="报备草稿"]')!.value
    expect(draft).toContain('30 分钟')
    expect(draft).not.toContain('1234')
    const select = host.querySelector<HTMLSelectElement>('option[value="friend-id"]')!.parentElement as HTMLSelectElement
    await act(async () => {
      select.value = 'friend-id'
      select.dispatchEvent(new Event('change', {bubbles:true}))
    })
    await click('核对后发送')
    await click('返回编辑')
    await click('核对后发送')
    expect(social.mock.calls.filter(([action])=>action.op==='send')).toHaveLength(0)
    await click('确认发送')
    expect(social.mock.calls.filter(([action])=>action.op==='send')).toEqual([[
      { op:'send', peer:'friend-id', draft:{ type:'chat', payload:{text:draft} } }
    ]])
    expect(host.textContent).not.toContain('确认发送')
  } finally {
    act(() => root.unmount())
  }
})

it('sorts legacy and undated errands together without manufacturing overdue times', () => {
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
    {id:'later', title:'取快递', location:'驿站', minutes:3, due:'', done:false},
    {id:'legacy', title:'交报告', due:'2026-12-25T10:30', done:false},
    {id:'invalid', title:'损坏记录', due:'not a date', done:false}
  ]))
  expect(sortAssignments(readAssignments()).map(e => e.id)).toEqual(['legacy','later'])
})
