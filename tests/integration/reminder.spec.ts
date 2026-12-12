import { describe, expect, it } from 'vitest'
import { fail } from '@shared/result'
import type { DeadlineReminderConfig } from '@shared/reminder/deadline-reminder'
import { ScheduleService } from '@main/services/schedule-service'
import { ReminderRepository } from '@main/storage/reminder-repository'
import { ReminderScheduler } from '@main/reminder/reminder-scheduler'
import { DataStore } from '@main/storage/data-store'
import { silentLogger } from '@main/observability/logger'
import { at, createHarness } from '../helpers/harness'

function intent(title: string, startAt: number, endAt: number) {
  return { title, startAt, endAt, sourceModality: 'text' as const }
}

describe('提前十分钟提醒', () => {
  it('T9 距开始不足 10 分钟时创建后立即投递', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 55))
    const created = harness.schedule.createEvent(
      intent('三点会议', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0))
    )
    expect(created.ok).toBe(true)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
    expect(harness.presented[0]?.remainingMinutes).toBe(5)
  })

  it('T10 已开始事项不触发提醒', () => {
    const harness = createHarness(at(2026, 11, 9, 15, 5))
    const created = harness.schedule.createEvent(
      intent('补记会议', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0)),
      { allowPast: true }
    )
    expect(created.ok).toBe(true)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(0)
  })

  it('T14 同一事项重复轮询只投递一次', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    harness.schedule.createEvent(intent('周会', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0)))
    harness.scheduler.pollNow()
    harness.scheduler.pollNow()
    harness.advance(10_000)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
  })

  it('提醒投递时刻与 plannedAt 偏差不超过 30 秒', () => {
    const planned = at(2026, 11, 9, 14, 50)
    const harness = createHarness(planned)
    harness.schedule.createEvent(intent('偏差检查', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0)))
    harness.advance(20_000)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
    const record = harness.store.snapshot().reminders[0]
    expect(record?.firedAt).toBe(planned + 20_000)
    expect(Math.abs((record?.firedAt ?? 0) - (record?.plannedAt ?? 0))).toBeLessThanOrEqual(30_000)
  })

  it('T13 同一时刻两条提醒逐个投递不丢失', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    harness.schedule.createEvent(intent('会议 A', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0)), {
      allowConflict: true
    })
    harness.schedule.createEvent(intent('会议 B', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0)), {
      allowConflict: true
    })
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(2)
    expect(new Set(harness.presented.map((item) => item.title))).toEqual(new Set(['会议 A', '会议 B']))
  })

  it('投递失败在下一次轮询重试，当前轮次仍可投递其他提醒', () => {
    let attempts = 0
    const harness = createHarness(at(2026, 11, 9, 14, 55), {
      presentReminder: (payload) => {
        if (payload.title === '需重试' && ++attempts === 1) throw new Error('temporary failure')
      }
    })
    harness.schedule.createEvent(intent('需重试', at(2026, 11, 9, 15), at(2026, 11, 9, 16)))
    harness.schedule.createEvent(intent('正常', at(2026, 11, 9, 15, 5), at(2026, 11, 9, 16)), {
      allowConflict: true
    })
    harness.scheduler.pollNow()
    expect(attempts).toBe(1)
    expect(harness.presented.map((item) => item.title)).toEqual(['正常'])
    harness.scheduler.pollNow()
    expect(attempts).toBe(2)
    expect(harness.presented.map((item) => item.title)).toEqual(['正常', '需重试'])
  })

  it('改期后旧提醒失效，改回相同时间后只能处理新提醒一次', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    const original = intent('改期事项', at(2026, 11, 9, 15), at(2026, 11, 9, 16))
    const created = harness.schedule.createEvent(original)
    if (!created.ok) throw new Error(created.error.code)
    const { eventId } = created.data
    harness.scheduler.pollNow()
    const response = { eventId, plannedAt: harness.now(), action: 'acknowledge' as const }
    expect(harness.schedule.updateEvent(eventId, { startAt: at(2026, 11, 9, 17) }).ok).toBe(true)
    expect(harness.scheduler.handleResponse(response)).toMatchObject({
      ok: false,
      error: { code: 'E_REMINDER_NOT_PENDING' }
    })
    expect(harness.schedule.updateEvent(eventId, { startAt: original.startAt }).ok).toBe(true)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(2)
    expect(harness.scheduler.handleResponse(response).ok).toBe(true)
    expect(harness.scheduler.handleResponse(response).ok).toBe(false)
  })

  it('仅修改日程标题时保留已确认的提醒', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    const created = harness.schedule.createEvent(intent('旧标题', at(2026, 11, 9, 15), at(2026, 11, 9, 16)))
    if (!created.ok) throw new Error(created.error.code)
    const { eventId } = created.data
    harness.scheduler.pollNow()
    expect(harness.scheduler.handleResponse({ eventId, plannedAt: harness.now(), action: 'acknowledge' }).ok).toBe(true)
    const updated = harness.schedule.updateEvent(eventId, { title: '新标题' })
    expect(updated).toMatchObject({ data: { event: { title: '新标题', reminderStatus: 'reminded' } } })
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
  })

  it('稍后提醒写入失败时保留待处理状态，可以重试', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    const created = harness.schedule.createEvent(intent('需要重试', at(2026, 11, 9, 15), at(2026, 11, 9, 16)))
    if (!created.ok) throw new Error(created.error.code)
    harness.scheduler.pollNow()
    const response = { eventId: created.data.eventId, plannedAt: harness.now(), action: 'snooze' as const }
    const before = harness.store.snapshot()
    const write = harness.store.write
    harness.store.write = () => fail('E_STORE_WRITE_FAIL', 'storage.failed')
    const failed = harness.scheduler.handleResponse(response)
    harness.store.write = write
    expect(failed).toMatchObject({ ok: false, error: { code: 'E_STORE_WRITE_FAIL' } })
    expect(harness.store.snapshot()).toEqual(before)
    expect(harness.scheduler.handleResponse(response)).toMatchObject({ data: { snoozeCount: 1 } })
    expect(harness.store.revision).toBe(before.revision + 1)
    expect(harness.store.snapshot().reminders).toHaveLength(2)
  })

  it('T12 连续三次稍后提醒后置为已忽略', () => {
    const harness = createHarness(at(2026, 11, 9, 23, 20))
    const created = harness.schedule.createEvent(
      intent('晚间复盘', at(2026, 11, 9, 23, 30), at(2026, 11, 9, 23, 45))
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const eventId = created.data.eventId

    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
    const firstResponse = harness.scheduler.handleResponse({
      eventId,
      plannedAt: harness.presented[0]?.plannedAt ?? 0,
      action: 'snooze'
    })
    expect(firstResponse.ok).toBe(true)
    if (!firstResponse.ok) return
    expect(firstResponse.data.snoozeCount).toBe(1)
    expect(firstResponse.data.nextPlannedAt).toBeDefined()

    harness.setNow(firstResponse.data.nextPlannedAt ?? 0)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(2)
    const secondResponse = harness.scheduler.handleResponse({
      eventId,
      plannedAt: harness.presented[1]?.plannedAt ?? 0,
      action: 'snooze'
    })
    expect(secondResponse.ok).toBe(true)
    if (!secondResponse.ok) return
    expect(secondResponse.data.snoozeCount).toBe(2)

    harness.setNow(secondResponse.data.nextPlannedAt ?? 0)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(3)
    const thirdResponse = harness.scheduler.handleResponse({
      eventId,
      plannedAt: harness.presented[2]?.plannedAt ?? 0,
      action: 'snooze'
    })
    expect(thirdResponse.ok).toBe(true)
    if (!thirdResponse.ok) return
    expect(thirdResponse.data.reminderStatus).toBe('ignored')
    expect(thirdResponse.data.snoozeCount).toBe(3)

    const event = harness.store.snapshot().events[0]
    expect(event?.reminderStatus).toBe('ignored')

    const fourth = harness.scheduler.handleResponse({
      eventId,
      plannedAt: harness.presented[2]?.plannedAt ?? 0,
      action: 'snooze'
    })
    expect(fourth.ok).toBe(false)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(3)
  })

  it('知道了之后不再重复投递', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    const created = harness.schedule.createEvent(
      intent('确认提醒', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0))
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    harness.scheduler.pollNow()
    const record = harness.store.snapshot().reminders[0]
    const response = harness.scheduler.handleResponse({
      eventId: created.data.eventId,
      plannedAt: record?.plannedAt ?? 0,
      action: 'acknowledge'
    })
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.data.reminderStatus).toBe('reminded')
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(1)
  })

  it('T20 启动时对已过期未提醒事项一次性汇总', () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    harness.store.write((draft) => {
      draft.events.push({
        eventId: 'evt_past_1',
        title: '已过期 1',
        startAt: at(2026, 11, 9, 8, 0),
        endAt: at(2026, 11, 9, 9, 0),
        sourceModality: 'text',
        hasConflict: false,
        status: 'active',
        reminderStatus: 'not_reminded',
        snoozeCount: 0,
        createdAt: at(2026, 11, 8, 9, 0),
        updatedAt: at(2026, 11, 8, 9, 0)
      })
      draft.events.push({
        eventId: 'evt_past_2',
        title: '已过期 2',
        startAt: at(2026, 11, 9, 8, 30),
        endAt: at(2026, 11, 9, 9, 30),
        sourceModality: 'text',
        hasConflict: false,
        status: 'active',
        reminderStatus: 'not_reminded',
        snoozeCount: 0,
        createdAt: at(2026, 11, 8, 9, 0),
        updatedAt: at(2026, 11, 8, 9, 0)
      })
      draft.reminders.push(
        { reminderId: 'r1', eventId: 'evt_past_1', plannedAt: at(2026, 11, 9, 7, 50), channel: 'in_app', handled: false },
        { reminderId: 'r2', eventId: 'evt_past_2', plannedAt: at(2026, 11, 9, 8, 20), channel: 'in_app', handled: false }
      )
    })
    expect(harness.scheduler.emitExpiredSummary()).toBe(2)
    expect(harness.scheduler.emitExpiredSummary()).toBe(0)
  })

  it('取消后原提醒失效（T16 提醒侧）', () => {
    const harness = createHarness(at(2026, 11, 9, 14, 50))
    const created = harness.schedule.createEvent(
      intent('取消事项', at(2026, 11, 9, 15, 0), at(2026, 11, 9, 16, 0))
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    harness.schedule.cancelEvent(created.data.eventId)
    harness.scheduler.pollNow()
    expect(harness.presented).toHaveLength(0)
  })
})

describe('只有截止时间的事项每日周期提醒', () => {
  function createDeadlineHarness(initialNow: number) {
    let now = initialNow
    let config: DeadlineReminderConfig = { intervalHours: 24, anchorTime: '09:30' }
    const store = new DataStore({ clock: () => now })
    const getConfig = () => config
    const reminders = new ReminderRepository(store, getConfig)
    const schedule = new ScheduleService(store, silentLogger, undefined, getConfig)
    const presented: import('@shared/ipc-contracts').ReminderPayload[] = []
    const scheduler = new ReminderScheduler({
      reminders,
      schedule,
      logger: silentLogger,
      clock: () => now,
      present: (payload) => presented.push(payload),
      getDeadlineConfig: getConfig
    })
    return {
      store,
      reminders,
      schedule,
      scheduler,
      presented,
      setNow: (ts: number) => {
        now = ts
      },
      setConfig: (next: DeadlineReminderConfig) => {
        config = next
        schedule.rescheduleDeadlineReminders(now)
      }
    }
  }

  it('仅截止时间事项默认每天提醒一次，即使前一天未点确认也会按天继续提醒直到截止', () => {
    const h = createDeadlineHarness(at(2026, 12, 9, 20, 0))
    const deadlineAt = at(2026, 12, 12, 23, 59)
    const created = h.schedule.createEvent({
      title: '提交结课报告',
      startAt: at(2026, 12, 11, 9, 0),
      endAt: at(2026, 12, 11, 10, 0),
      isDeadlineOnly: true,
      deadlineAt,
      sourceModality: 'text'
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    // 12月10日 09:30 第一次提醒
    h.setNow(at(2026, 12, 10, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(1)
    expect(h.presented[0]?.isDeadlineOnly).toBe(true)

    // 未点确认，直接推进到 12月11日 09:30 -> 第二次提醒仍会投递
    h.setNow(at(2026, 12, 11, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(2)

    // 用户在弹窗中点击“知道了”，12月12日 09:30 仍会投递第三次
    const ack = h.scheduler.handleResponse({
      eventId: created.data.eventId,
      plannedAt: h.presented[1]!.plannedAt,
      action: 'acknowledge'
    })
    expect(ack.ok).toBe(true)
    if (ack.ok) expect(ack.data.nextPlannedAt).toBe(at(2026, 12, 12, 9, 30))

    h.setNow(at(2026, 12, 12, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(3)

    // 截止前 10 分钟（23:49）进行最后一次提醒
    h.setNow(at(2026, 12, 12, 23, 49))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(4)

    // 超过截止时间不再触发
    h.setNow(at(2026, 12, 13, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(4)
  })

  it('支持单事项自定义提醒频率（如每 48 小时）以及弹窗内即时修改频率后不报错', () => {
    const h = createDeadlineHarness(at(2026, 12, 9, 8, 0))
    const deadlineAt = at(2026, 12, 15, 23, 59)
    const created = h.schedule.createEvent({
      title: '准备年度总结',
      startAt: at(2026, 12, 14, 9, 0),
      endAt: at(2026, 12, 14, 10, 0),
      isDeadlineOnly: true,
      deadlineAt,
      deadlineReminderIntervalHours: 48,
      sourceModality: 'text'
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    // 当天 09:30 触发第一次
    h.setNow(at(2026, 12, 9, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(1)

    // 在弹窗展示期间用户把频率改为每 24 小时一次，并点击“知道了”
    const updated = h.schedule.updateEvent(created.data.eventId, {
      deadlineReminderIntervalHours: 24
    })
    expect(updated.ok).toBe(true)
    const ack = h.scheduler.handleResponse({
      eventId: created.data.eventId,
      plannedAt: h.presented[0]!.plannedAt,
      action: 'acknowledge'
    })
    expect(ack.ok).toBe(true)

    // 第二天 09:30 就会按新的 24h 频率提醒
    h.setNow(at(2026, 12, 10, 9, 30))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(2)
  })

  it('修改全局默认频率后会重排现有截止事项，点击不再提醒后停止后续周期', () => {
    const h = createDeadlineHarness(at(2026, 12, 9, 8, 0))
    const deadlineAt = at(2026, 12, 14, 23, 59)
    const created = h.schedule.createEvent({
      title: '完成问卷填写',
      startAt: at(2026, 12, 13, 9, 0),
      endAt: at(2026, 12, 13, 10, 0),
      isDeadlineOnly: true,
      deadlineAt,
      sourceModality: 'text'
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    // 用户把全局设置改成每 6 小时提醒一次、锚点 10:00
    h.setConfig({ intervalHours: 6, anchorTime: '10:00' })
    h.setNow(at(2026, 12, 9, 10, 0))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(1)

    // 6 小时后（16:00）再次触发
    h.setNow(at(2026, 12, 9, 16, 0))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(2)

    // 用户点击“不再提醒”（ignore），后续周期全部作废
    const ignored = h.scheduler.handleResponse({
      eventId: created.data.eventId,
      plannedAt: h.presented[1]!.plannedAt,
      action: 'ignore'
    })
    expect(ignored.ok).toBe(true)
    if (ignored.ok) expect(ignored.data.reminderStatus).toBe('ignored')

    h.setNow(at(2026, 12, 10, 10, 0))
    h.scheduler.pollNow()
    expect(h.presented).toHaveLength(2)
  })

  it.each([6, 12])('每 %i 小时的截止提醒在稍后提醒后只保留一条周期链', (intervalHours) => {
    const first = at(2026, 12, 9, 9, 30)
    const deadlineAt = at(2026, 12, 12, 16)
    const h = createDeadlineHarness(at(2026, 12, 9, 8))
    const created = h.schedule.createEvent({
      title: '提交材料', startAt: deadlineAt - 3600_000, endAt: deadlineAt,
      isDeadlineOnly: true, deadlineAt, deadlineReminderIntervalHours: intervalHours, sourceModality: 'text'
    })
    if (!created.ok) throw new Error(created.error.code)
    const { eventId } = created.data
    h.setNow(first)
    h.scheduler.pollNow()
    const snoozeAt = first + 5 * 60_000
    expect(h.scheduler.handleResponse({ eventId, plannedAt: first, action: 'snooze' }))
      .toMatchObject({ ok: true, data: { snoozeCount: 1, nextPlannedAt: snoozeAt } })
    expect(h.store.snapshot().reminders.filter((r) => !r.handled).map((r) => r.plannedAt)).toEqual([snoozeAt])

    h.setNow(snoozeAt)
    h.scheduler.pollNow()
    expect(h.schedule.findEvent(eventId)?.snoozeCount).toBe(1)
    const nextCycle = snoozeAt + intervalHours * 3600_000
    expect(h.store.snapshot().reminders.filter((r) => !r.handled).map((r) => r.plannedAt)).toEqual([nextCycle])
    h.setNow(nextCycle)
    h.scheduler.pollNow()
    expect(h.schedule.findEvent(eventId)?.snoozeCount).toBe(0)
    expect(h.scheduler.handleResponse({ eventId, plannedAt: snoozeAt, action: 'acknowledge' }))
      .toMatchObject({ ok: true, data: { snoozeCount: 0 } })
  })

  it('切换为仅最终提醒时保留旧弹窗和最后一次触发时间', () => {
    const first = at(2026, 12, 9, 9, 30)
    const deadlineAt = at(2026, 12, 10, 16)
    const h = createDeadlineHarness(at(2026, 12, 9, 8))
    const created = h.schedule.createEvent({
      title: '提交报告', startAt: deadlineAt - 3600_000, endAt: deadlineAt,
      isDeadlineOnly: true, deadlineAt, sourceModality: 'text'
    })
    if (!created.ok) throw new Error(created.error.code)
    const { eventId } = created.data
    h.setNow(first)
    h.scheduler.pollNow()
    h.setConfig({ intervalHours: 0, anchorTime: '09:30' })
    h.reminders.rescheduleAllDeadlineEvents(first)
    const finalAt = deadlineAt - 10 * 60_000
    expect(h.scheduler.handleResponse({ eventId, plannedAt: first, action: 'acknowledge' }))
      .toMatchObject({ ok: true, data: { nextPlannedAt: finalAt } })
    h.setNow(finalAt)
    h.scheduler.pollNow()
    expect(h.presented.map((payload) => payload.plannedAt)).toEqual([first, finalAt])
  })
})
