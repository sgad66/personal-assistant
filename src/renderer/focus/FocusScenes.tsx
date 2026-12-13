import React, { useEffect, useRef, useState } from 'react'
import { focusProgress, type FocusTimer } from '@shared/focus-timer'
import Icon from '../components/Icon'
import { usePreferencesStore } from '../stores/preferences-store'
import { catalog, matchScene, type FocusScene, type SceneChoice } from './scenes'
import { useFocusAmbience } from './useFocusAmbience'
import SceneBackdrop from './SceneBackdrop'

const settingsKey = 'pa-focus-scenes-v1'
const choices = Object.keys(catalog.classic) as FocusScene[]

export function loadSceneSettings() {
  const defaults = { brightness: 95, motion: 55, plain: false, companion: true, activeScene: undefined }
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}')
    const percent = (value: unknown, fallback: number) =>
      typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : fallback
    return {
      brightness: percent(saved.brightness, defaults.brightness),
      motion: percent(saved.motion, defaults.motion),
      plain: saved.plain === true,
      companion: saved.companion !== false,
      activeScene: choices.find(id => id === saved.activeScene)
    }
  } catch {
    return defaults
  }
}

function Speaker({ on }: { on: boolean }): React.ReactElement {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9h4l5-4v14l-5-4H3Z" />
      <path d={on ? 'M15.5 8a6 6 0 0 1 0 8M18.5 5a10 10 0 0 1 0 14' : 'm16 10 5 5m0-5-5 5'} />
    </svg>
  )
}

interface FocusScenesProps {
  task: string
  timer: FocusTimer | null
  now: number
}

export default function FocusScenes({ task, timer, now }: FocusScenesProps): React.ReactElement {
  const style = usePreferencesStore(state => state.uiStyle)
  const scenes = catalog[style]
  const [settings, setSettings] = useState(loadSceneSettings)
  const [manual, setManual] = useState<FocusScene>()
  const [sound, setSound] = useState(false)
  const [menuSide, setMenuSide] = useState<'left' | 'right'>()
  const open = menuSide !== undefined
  const tools = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const title = timer?.task ?? task
  const matched = matchScene(title, manual)
  const choice = settings.plain ? 'plain' : manual ?? 'auto'
  const scene = manual ?? matched
  // Only the floating window consumes this hint. A new session always
  // matches its own task, regardless of the previous manual selection.
  const activeScene = timer ? scene : undefined
  // Only indoor pixel activities can move between rooms. The seated
  // outdoor pose is anchored to the roots in the landscape.
  const portable = style === 'pixel16' && scene !== 'trail' && matched !== 'trail'
  const activity = portable ? matched : scene
  const right = scene === 'trail' || (style === 'classic' && (scene === 'code' || scene === 'studio')) ||
    (settings.companion && style === 'nebula' && (scene === 'cafe' || scene === 'code'))
  const toolsSide = right && !settings.plain ? 'left' : 'right'
  const playing = !timer || timer.phase === 'running'
  const failed = useFocusAmbience(scene, sound && playing, style)
  const name = choice === 'plain' ? '极简纯色' : scenes[scene].title
  const soundLabel = sound ? '关闭环境音' : '开启环境音'

  useEffect(() => {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({ ...settings, activeScene }))
    } catch {
      // Settings still work for this session when storage is unavailable.
    }
  }, [settings, activeScene])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event): void => {
      if (!tools.current?.contains(event.target as Node)) setMenuSide(undefined)
    }
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setMenuSide(undefined)
      toggle.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', onEscape, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', onEscape, true)
    }
  }, [open])

  function select(value: SceneChoice): void {
    setManual(value === 'plain' || value === 'auto' ? undefined : value)
    setSettings({ ...settings, plain: value === 'plain' })
  }

  return (
    <>
      <div className="focus-backdrop" aria-hidden="true" data-scene={settings.plain ? 'plain' : scene}
        data-activity={activity} data-style={style} data-side={right ? 'right' : 'left'}
        data-companion={!settings.plain && settings.companion} style={{ opacity: settings.brightness / 100 }}>
        {!settings.plain && (
          <SceneBackdrop key={style + scene + activity} scene={scene} activity={activity} style={style}
            companion={settings.companion} phase={timer?.phase ?? 'preview'}
            motion={settings.brightness > 0 ? settings.motion : 0} progress={timer ? focusProgress(timer, now) : 0} />
        )}
      </div>
      <div className="focus-tools" data-side={menuSide ?? toolsSide}>
        <div ref={tools} className="focus-picker">
          <button type="button" ref={toggle} className="focus-button" aria-expanded={open}
            aria-controls={open ? 'focus-scenes' : undefined} title="切换场景与调节背景"
            aria-label={'场景设置，' + name} onClick={() => setMenuSide(open ? undefined : toolsSide)}>
            <Icon name="image" size={23} />{name}<Icon name="chevronRight" size={16} className="focus-chevron" />
          </button>
          {open && (
            <section className="focus-scene-menu" id="focus-scenes" aria-label="场景设置">
              <div className="focus-scene-options">
                <button type="button" aria-pressed={choice === 'auto'} onClick={() => select('auto')}>
                  <Icon name="spark" size={16} />自动匹配
                </button>
                <button type="button" aria-pressed={settings.plain} onClick={() => select('plain')}>
                  <span className="focus-swatch" />极简纯色
                </button>
              </div>
              <div className="focus-scene-grid">
                {choices.map(id => (
                  <button type="button" key={id} aria-pressed={choice === id} onClick={() => select(id)}>
                    <img src={scenes[id].image} alt="" />
                    <span>{scenes[id].title}</span>
                  </button>
                ))}
              </div>
              <button className="focus-presence" type="button" role="switch" aria-checked={settings.companion}
                disabled={settings.plain} onClick={() => setSettings({ ...settings, companion: !settings.companion })}>
                人物陪伴<span aria-hidden="true" />
              </button>
              {(['brightness', 'motion'] as const).map(key => (
                <label key={key}>
                  {key === 'brightness' ? '背景亮度' : '动态强度'}
                  <input type="range" min="0" max="100" value={settings[key]} disabled={settings.plain && key === 'motion'}
                    aria-label={key === 'brightness' ? '背景亮度' : '动态强度'}
                    onChange={event => setSettings({ ...settings, [key]: event.currentTarget.valueAsNumber })} />
                  <span>{settings[key]}%</span>
                </label>
              ))}
            </section>
          )}
        </div>
        <button type="button" className="focus-button focus-audio" aria-label={soundLabel} title={soundLabel}
          aria-pressed={sound} onClick={() => setSound(value => !value)}>
          <Speaker on={sound} />
        </button>
        {failed && <span role="status" className="focus-timer-error">环境音暂不可用</span>}
      </div>
    </>
  )
}
