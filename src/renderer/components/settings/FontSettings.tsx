import React, { useId } from 'react'
import { FONT_PRESETS, type FontPreset } from '../../font-presets'
import { usePreferencesStore } from '../../stores/preferences-store'
import './font-settings.css'

const FONT_NAMES: Record<FontPreset, string> = {
  theme: '跟随主题',
  sans: '清朗黑体',
  serif: '书页宋体',
  kai: '手记楷体',
  mono: '终端等宽'
}

export default function FontSettings(): React.ReactElement {
  const labelId = useId()
  const fontPreset = usePreferencesStore((state) => state.fontPreset)
  const setFontPreset = usePreferencesStore((state) => state.setFontPreset)

  return (
    <div className="settings-row font-settings">
      <strong id={labelId} className="font-settings-title">界面字体</strong>
      <div className="font-preset-grid" role="radiogroup" aria-labelledby={labelId}>
        {FONT_PRESETS.map((preset) => (
          <label className="font-preset-option" key={preset}>
            <span className={`font-preset-sample is-${preset}`} aria-hidden="true">
              晨光 <span>Aa 09</span>
            </span>
            <span className="font-preset-caption">
              {FONT_NAMES[preset]}
              <input
                type="radio"
                name={labelId}
                value={preset}
                checked={fontPreset === preset}
                onChange={() => setFontPreset(preset)}
              />
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}
