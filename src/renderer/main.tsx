import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { mobileCommunity } from './services/mobile-community'
import { createRecordSync } from './components/home/record-sync'
import { FOCUS_TIMER_HASH } from '@shared/focus-timer'
import { FloatingFocusTimer } from './pages/FocusPage'
import { bindFontPreset } from './stores/preferences-store'
import './styles/theme.css'
import './styles/base.css'
import './styles/app.css'
import './styles/widgets.css'
import './styles/week.css'
import './styles/responsive.css'
import './styles/cute.css'
import './styles/darkroom.css'
import './styles/more.css'
import './styles/pixel16.css'
import './styles/pixel-radar.css'
import './styles/classic-adapt.css'
import './styles/classic-polish.css'
import './styles/pixel-polish.css'
import './styles/nebula.css'
import './styles/topbar-layout.css'
import './styles/onboarding.css'
import './styles/focus-mode.css'
import './styles/focus-scenes.css'
import './styles/friends.css'
import './styles/community.css'
import './styles/workpages.css'
import './styles/preferences.css'
import './styles/classic-home-cover.css'
import './styles/profile-nav.css'
import './styles/page-help.css'
import '@shared/ui/font-presets.css'

const savedTheme = localStorage.getItem('pa-theme-v2')
document.documentElement.dataset.theme = savedTheme === 'dark' ? 'dark' : 'light'
const savedUiStyle = localStorage.getItem('pa-ui-style-v1')
document.documentElement.dataset.uiTheme =
  savedUiStyle === 'classic' || savedUiStyle === 'nebula' ? savedUiStyle : 'pixel16'
if (savedUiStyle === 'nebula') document.documentElement.dataset.theme = 'dark'

const unbindFontPreset = bindFontPreset()
if (import.meta.hot) import.meta.hot.dispose(unbindFontPreset)

const container = document.getElementById('root')
if (container) {
  if (window.location.hash !== FOCUS_TIMER_HASH) {
    const records = createRecordSync()
    const unsubscribe = window.pa.sync.onRecords(request => 'community' in request ? mobileCommunity(request.community) : records(request))
    if (import.meta.hot) import.meta.hot.dispose(unsubscribe)
  }
  createRoot(container).render(
    <React.StrictMode>
      {window.location.hash === FOCUS_TIMER_HASH ? <FloatingFocusTimer /> : <App />}
    </React.StrictMode>
  )
}
