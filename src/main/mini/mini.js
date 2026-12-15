// Runs in the sandboxed mini document. All personal content is assigned as text.
;(() => {
  const el = id => document.getElementById(id)
  const root = document.documentElement
  const body = document.body
  const desktop = window.pa.desktop
  const two = n => String(n).padStart(2, '0')
  const timeOf = date => `${two(date.getHours())}:${two(date.getMinutes())}`
  let mode = 'widget'
  let activeDrag = null
  let timer
  let day = ''
  let version = 0
  let today = null
  let total = 0

  function skyAt(date) {
    const hour = date.getHours() + date.getMinutes() / 60
    if (hour >= 7.2 && hour < 15.6) return 'day'
    return hour >= 5.2 && hour < 18.6 ? 'dusk' : 'night'
  }
  window.__applyMiniTheme = (style, font, theme) => {
    root.dataset.uiTheme = style
    root.dataset.fontPreset = font
    root.dataset.theme = theme
  }
  window.__setMiniMode = (nextMode, hovered, side, up, tucked) => {
    if (mode !== nextMode) clearDrag()
    mode = nextMode
    const orb = mode === 'orb'
    body.classList.toggle('is-orb', orb)
    body.classList.toggle('is-orb-hover', orb && hovered)
    body.classList.toggle('is-orb-left', orb && side === 'left')
    body.classList.toggle('is-orb-up', orb && up)
    body.classList.toggle('is-orb-tucked', orb && tucked)
  }

  function countText(id, prefix, count) {
    const number = document.createElement('b')
    number.textContent = String(count)
    el(id).replaceChildren(prefix + ' ', number, ' 项')
  }

  function renderAgenda(now) {
    const available = today?.filter(item => item.feedback?.status !== 'done') ?? []
    const pending = available.filter(item => {
      if (item.timeLabel === 'all_day_pending') return true
      return (item.isDeadlineOnly ? item.deadlineAt ?? item.endAt : item.endAt) > now
    })
    const at = item => item.isDeadlineOnly ? item.deadlineAt ?? item.endAt : item.startAt
    const timed = pending.filter(item => item.timeLabel === 'timed').sort((a, b) => at(a) - at(b))
    const next = timed[0] ?? pending[0]
    let label = '下一项'
    let stamp = ''
    let title
    if (!today) title = '暂时无法读取日程'
    else if (!today.length) title = '今天还没有安排'
    else if (!next) title = available.length ? '今天的安排已结束' : '今天的安排已完成'
    else {
      title = next.title
      if (next.timeLabel === 'all_day_pending') stamp = '全天'
      else if (next.isDeadlineOnly) {
        const due = new Date(at(next))
        const date = due.toDateString() === now.toDateString() ? '' : `${due.getMonth() + 1}/${due.getDate()} `
        label = '截止'
        stamp = date + timeOf(due)
      } else if (next.startAt <= now) {
        label = '进行中'
      } else stamp = timeOf(new Date(next.startAt))
    }
    el('orbLabel').textContent = label
    for (const id of ['next', 'orbNext']) {
      const text = el(id)
      const when = text.previousElementSibling
      const prefix = id === 'orbNext' || label === '下一项' ? '' : label
      when.textContent = [prefix, stamp].filter(Boolean).join(' ')
      when.hidden = !when.textContent
      text.textContent = title
      text.title = [when.textContent, title, next?.location].filter(Boolean).join(' · ')
    }
    const remaining = pending.length
    el('orbCount').textContent = remaining > 99 ? '99+' : String(remaining)
    el('orbCount').hidden = !remaining
    el('orbBall').title = (remaining ? `今日还剩 ${remaining} 项 · ` : '') + '拖动或点击展开小窗'
    if (!today) {
      el('count').textContent = '日程暂不可用'
      el('orbTodo').textContent = '暂时无法读取'
      el('orbPeriod').textContent = '今日'
      return
    }
    // Give an empty day context without claiming that elapsed appointments were completed.
    const period = today.length ? '今日' : '本周'
    const prefix = today.length ? '还剩' : '共'
    const count = today.length ? remaining : total
    countText('count', period + prefix, count)
    el('orbPeriod').textContent = period
    countText('orbTodo', prefix, count)
  }

  function renderGoal(goals) {
    const goal = goals?.filter(g => g.status === 'active').sort((a, b) => a.nextRunAt - b.nextRunAt)[0]
    const title = goal?.title ?? (goals ? '暂无进行中的目标' : '暂时无法读取')
    const progress = Math.min(100, Math.max(0, goal?.progress ?? 0))
    el('orbGoal').textContent = title
    el('orbGoal').title = title
    el('orbPercent').textContent = goal ? progress + '%' : ''
    el('orbGoalFill').style.width = progress + '%'
    el('orbGoalFill').parentElement.hidden = !goal
  }

  async function load() {
    const request = ++version
    const weekRequest = window.pa.app.bootstrap({ contractVersion: window.paContractVersion })
      .then(home => window.pa.schedule.week({ weekStart: home.currentWeekStart }))
    const [week, goals] = await Promise.all([weekRequest.catch(() => null), window.pa.goal.list().catch(() => null)])
    if (version !== request) return
    today = week?.days.find(d => d.isToday)?.items ?? null
    total = week?.totalCount ?? 0
    renderAgenda(new Date())
    renderGoal(goals)
  }
  window.__reloadMiniSchedule = load

  function tick() {
    clearTimeout(timer)
    if (document.hidden) return
    const now = new Date()
    const value = timeOf(now)
    for (const clock of document.querySelectorAll('time')) {
      clock.dateTime = value
      clock.firstElementChild.textContent = value
      clock.querySelectorAll('path').forEach((p, i) => p.setAttribute('d', pixelDigits[value[i]]))
    }
    root.dataset.skyMode = skyAt(now)
    el('date').textContent = `${now.getMonth() + 1}月${now.getDate()}日  周${'日一二三四五六'[now.getDay()]}`
    const date = now.toDateString()
    if (day && day !== date) void load()
    else if (today) renderAgenda(now)
    day = date
    timer = setTimeout(tick, 60000 - now.getTime() % 60000)
  }

  // Windows sends non-client caption messages. Other platforms use captured pointers.
  function clearDrag() {
    if (!activeDrag) return
    const { element, pointerId } = activeDrag
    activeDrag = null
    body.classList.remove('is-dragging')
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId)
  }
  function finish(phase) {
    if (!activeDrag) return
    clearDrag()
    void desktop.miniDrag(phase)
  }
  function attachDrag(element) {
    element.addEventListener('pointerdown', event => {
      if (activeDrag || !event.isPrimary || event.button !== 0) return
      if (element.id !== 'orbBall' && event.target.closest('button')) return
      try { element.setPointerCapture(event.pointerId) } catch { return }
      activeDrag = { element, pointerId: event.pointerId }
      body.classList.add('is-dragging')
      void desktop.miniDrag('start')
    })
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      element.addEventListener(event, e => {
        if (activeDrag?.pointerId === e.pointerId) finish(event === 'pointerup' ? 'end' : 'cancel')
      })
    }
  }
  if (!nativeDrag) {
    attachDrag(document.querySelector('.card'))
    attachDrag(el('orbBall'))
  }
  function hover(value) {
    if (mode === 'orb' && !activeDrag) void desktop.setMiniOrbHover(value)
  }
  el('orbStage').onmouseenter = () => hover(true)
  el('orbStage').onmouseleave = () => hover(false)
  el('orbBall').onmousemove = () => {
    if (!body.classList.contains('is-orb-hover')) hover(true)
  }
  el('orbBall').onclick = e => {
    if (e.detail === 0) void desktop.showMini()
  }
  el('orbExpand').onclick = () => desktop.showMini()
  el('collapse').onclick = () => desktop.showOrb()
  el('open').onclick = el('orbOpen').onclick = () => desktop.showMain()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) finish('cancel')
    tick()
  })
  window.addEventListener('pagehide', () => {
    finish('cancel')
    clearTimeout(timer)
  })
  window.addEventListener('blur', () => finish('cancel'))
  tick()
})()
