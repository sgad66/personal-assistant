// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { FONT_PRESET_KEY } from '@renderer/font-presets'

let unbind: (() => void) | undefined

async function startRenderer() {
  unbind?.()
  vi.resetModules()
  const { bindFontPreset, usePreferencesStore } = await import('@renderer/stores/preferences-store')
  unbind = bindFontPreset()
  return usePreferencesStore
}

afterEach(() => {
  unbind?.()
  unbind = undefined
  localStorage.clear()
  delete document.documentElement.dataset.fontPreset
})

it.each([null, 'obsolete'])('keeps theme typography for a missing or unsupported preference (%s)', async (saved) => {
  if (saved !== null) localStorage.setItem(FONT_PRESET_KEY, saved)
  const store = await startRenderer()
  expect(store.getState().fontPreset).toBe('theme')
  expect(document.documentElement.dataset.fontPreset).toBe('theme')
})

it('applies a choice immediately and restores it on the next renderer startup', async () => {
  const store = await startRenderer()
  store.getState().setFontPreset('kai')
  expect(document.documentElement.dataset.fontPreset).toBe('kai')
  expect(localStorage.getItem(FONT_PRESET_KEY)).toBe('kai')

  delete document.documentElement.dataset.fontPreset
  const restarted = await startRenderer()
  expect(restarted.getState().fontPreset).toBe('kai')
  expect(document.documentElement.dataset.fontPreset).toBe('kai')
})

it('follows changes and clearing in another window without writing back stale events', async () => {
  const store = await startRenderer()
  const notify = (key: string | null, newValue: string | null) => {
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key, newValue }))
  }
  localStorage.setItem(FONT_PRESET_KEY, 'mono')
  notify(FONT_PRESET_KEY, 'serif') // An older event can arrive after a second change.
  expect(store.getState().fontPreset).toBe('mono')
  expect(document.documentElement.dataset.fontPreset).toBe('mono')

  localStorage.clear()
  notify(null, null)
  expect(store.getState().fontPreset).toBe('theme')
  expect(document.documentElement.dataset.fontPreset).toBe('theme')
  expect(localStorage.getItem(FONT_PRESET_KEY)).toBeNull()
})
