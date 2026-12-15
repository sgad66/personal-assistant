import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createAppContext } from '@main/app-context'
import { syncLibrary } from '@main/sync/library'
import { mobileTools } from '@main/sync/mobile-tools'

it('离线记录按原编号重放，保留本机同文记忆，旧版本不能覆盖新修改', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-records-'))
  const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
  try {
    const memory = { id: 'mem_mobile', type: 'memory', text: '喜欢上午阅读', pinned: true }
    const message = { id: 'mobile123', type: 'message', role: 'user', text: '明天上午开会', created: ctx.clock() }
    const goal = { id: 'goal_mobile', type: 'goal', text: '背单词', details: '每日练习', status: 'paused', progress: 35 }
    expect(ctx.memories.add(memory.text).ok).toBe(true)
    const count = ctx.store.snapshot().events.length
    for (const after of [memory, message, goal]) {
      expect(syncLibrary(ctx, { after })).toBeUndefined()
      const revision = ctx.store.revision
      expect(syncLibrary(ctx, { after })).toBeUndefined()
      expect(ctx.store.revision).toBe(revision)
    }
    expect(ctx.store.snapshot().events).toHaveLength(count)
    expect(ctx.conversation.history().filter(m => m.messageId === message.id)).toHaveLength(1)
    expect(ctx.goals.list()).toMatchObject([{ goalId: goal.id, status: 'paused', progress: 35 }])
    expect(ctx.memories.list()).toHaveLength(2)
    const updated = ctx.memories.list().find(m => m.memoryId === memory.id)!.updatedAt
    const before = { ...memory, updated }
    expect(syncLibrary(ctx, { before, after: { ...memory, text: '改为下午阅读' } })).toBeUndefined()
    expect(syncLibrary(ctx, { before })).toBeTruthy()
    expect(ctx.memories.list().map(m => m.content)).toEqual(['改为下午阅读', memory.text])
    const current = ctx.goals.find(goal.id)!
    const previous = { ...goal, updated: current.updatedAt }
    expect(syncLibrary(ctx, { before: previous, after: { ...goal, text: '新标题' } })).toBeTruthy()
    expect(ctx.goals.find(goal.id)?.title).toBe(goal.text)
    expect(syncLibrary(ctx, { before: previous, after: { ...goal, status: 'completed' } })).toBeUndefined()
    expect(ctx.goals.find(goal.id)).toMatchObject({ status: 'completed', progress: 100 })
  } finally {
    ctx.store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('一次性目标重放按保存时的分钟精度比对，不接受改期', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-records-once-'))
  const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
  try {
    const minute = Math.floor(ctx.clock() / 60_000) * 60_000 + 3_600_000
    const goal = {
      type: 'goal', id: 'goal_once', text: '作业', details: '检查作业',
      cadence: 'once', onceAt: minute + 25_000
    }
    expect(syncLibrary(ctx, { after: goal })).toBeUndefined()
    const current = ctx.goals.find(goal.id)!
    expect(current.onceAt).toBe(minute)
    const version = ctx.store.revision
    expect(syncLibrary(ctx, { after: goal })).toBeUndefined()
    const before = { ...goal, updated: current.updatedAt }
    expect(syncLibrary(ctx, { before, after: { ...goal, onceAt: minute + 60_000 } })).toBeTruthy()
    expect(ctx.store.revision).toBe(version)
    expect(syncLibrary(ctx, { before, after: { ...goal, status: 'paused' } })).toBeUndefined()
    expect(ctx.goals.find(goal.id)).toMatchObject({ status: 'paused', onceAt: minute })
    const fallback = { ...goal, id: 'goal_default_time', onceAt: undefined }
    expect(syncLibrary(ctx, { after: fallback })).toBeUndefined()
    expect(syncLibrary(ctx, { after: fallback })).toBeUndefined()
    expect(ctx.goals.list()).toHaveLength(2)
  } finally {
    ctx.store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('手机工具拒绝未经确认的变更，监控站视图不包含邮件内容', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-tools-'))
  const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
  try {
    await expect(mobileTools(ctx, { op: 'manage', option: 'remove', id: 'x' })).rejects.toThrow('确认')
    const view = await mobileTools(ctx, { op: 'station' })
    expect(view).toHaveProperty('accounts', expect.any(Array))
    expect(view).not.toHaveProperty('emailUpdates')
  } finally {
    ctx.store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
