// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Actions } from '@renderer/components/friends/Messages'
import { useNavigationStore } from '@renderer/stores/navigation-store'
import { readAssignments, sortAssignments } from '@renderer/components/home/AssignmentTodos'
import type { Entry } from '@shared/social'

afterEach(() => {
  useNavigationStore.setState(useNavigationStore.getInitialState(), true)
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('leaves messages about delays in the chat without offering simulation or sending a reply', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const entry = { incoming: true, message: { type: 'chat', payload: { text: '堵车晚到半小时' } } } as Entry
  const host = document.createElement('div')
  const root = createRoot(host)
  const send = vi.fn()
  try {
    await act(async () => root.render(createElement(Actions, { entry, run: vi.fn(), send })))
    expect(host.querySelector('button')).toBeNull()
    expect(send).not.toHaveBeenCalled()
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
