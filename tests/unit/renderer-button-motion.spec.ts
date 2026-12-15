// @vitest-environment jsdom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import Icon, { type IconName } from '@renderer/components/Icon'
import { animateButtonIcon } from '@renderer/components/button-motion'

function control(name: IconName) {
  const button = document.createElement('button')
  button.innerHTML = renderToStaticMarkup(createElement(Icon, { name })) + '<span>操作</span>'
  const play = vi.fn((_part: Element, _frames: PropertyIndexedKeyframes, _timing: KeyframeAnimationOptions) =>
    ({ cancel: vi.fn() }) as unknown as Animation)
  for (const part of button.querySelectorAll('svg, svg *')) {
    Object.defineProperty(part, 'animate', { value: (frames: PropertyIndexedKeyframes, timing: KeyframeAnimationOptions) =>
      play(part, frames, timing) })
  }
  const click = () => animateButtonIcon({ target: button.querySelector('span') })
  return { button, play, click }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.uiTheme
})

it('动作与图标结构对应，保留静止的边框和文字', () => {
  for (const [name, part, key] of [
    ['globe', 'ellipse', 'scale'], ['mail', 'path', 'scale'], ['download', 'path:first-child', 'translate'],
    ['shield', 'path:last-child', 'strokeDasharray'], ['refresh', 'svg', 'rotate'], ['focus', 'path', 'scale']
  ] as const) {
    const { button, play, click } = control(name)
    click()
    expect(play.mock.calls[0][0]).toBe(button.querySelector(part))
    expect(play.mock.calls[0][1]).toHaveProperty(key)
  }
  const chat = control('bubble')
  chat.click()
  expect(chat.play.mock.calls.map(([part, , timing]) => [part.tagName, timing.delay]))
    .toEqual([['circle', 0], ['circle', 75], ['circle', 150]])
})

it('像素主题逐格播放，连续激活时只取消各部件自己的上一轮动作', () => {
  document.documentElement.dataset.uiTheme = 'pixel16'
  const { click, play } = control('settings')
  click()
  expect(play).toHaveBeenCalledTimes(4)
  expect(play.mock.calls.every(([, , timing]) => timing.easing?.startsWith('steps('))).toBe(true)
  expect(play.mock.calls[1][1].translate).not.toEqual(play.mock.calls[3][1].translate)
  const previous = play.mock.results.slice()
  click()
  for (const { value } of previous) expect(value.cancel).toHaveBeenCalledTimes(1)
  expect(play).toHaveBeenCalledTimes(8)
})

it('鼠标按下立即反馈，松开不重放，右键跳过，键盘单独响应', () => {
  const { button, play } = control('refresh')
  animateButtonIcon({ target: button, type: 'pointerdown', button: 2 })
  expect(play).not.toHaveBeenCalled()
  animateButtonIcon({ target: button, type: 'pointerdown', button: 0 })
  expect(play).toHaveBeenCalledTimes(1)
  animateButtonIcon({ target: button, type: 'click', detail: 1 })
  expect(play).toHaveBeenCalledTimes(1)
  animateButtonIcon({ target: button, type: 'click', detail: 0 })
  expect(play).toHaveBeenCalledTimes(2)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  animateButtonIcon({ target: button, type: 'click', detail: 0 })
  expect(play.mock.results[1].value.cancel).toHaveBeenCalledTimes(1)
})

it('禁用、处理中或减弱动态时不启动动画', () => {
  const { button, click, play } = control('search')
  for (const attr of ['disabled', 'aria-disabled', 'aria-busy']) {
    button.setAttribute(attr, 'true')
    click()
    button.removeAttribute(attr)
  }
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion') }))
  click()
  expect(play).not.toHaveBeenCalled()
})
