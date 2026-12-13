import { catalog, type FocusScene } from './scenes'

export interface SceneVideo {
  src: string
  poster: string
}

// Keep hand gestures within a natural speed range, with 55 at real time.
export function actionRate(motion: number): number {
  if (!motion) return 0
  return motion <= 55 ? .8 + .2 * motion / 55 : 1 + .2 * (motion - 55) / 45
}

// Vite resolves the local URLs for both development and file:// builds.
// The browser only requests the pair assigned to the current video.
const files = import.meta.glob<string>('../assets/focus/loops/{classic,nebula}/*.{webm,webp}', {
  eager: true, import: 'default'
})

function videos(style: 'classic' | 'nebula', suffix = '') {
  const entries: Partial<Record<FocusScene, SceneVideo>> = {}
  for (const scene of Object.keys(catalog[style]) as FocusScene[]) {
    const path = `../assets/focus/loops/${style}/${scene}${suffix}`
    const src = files[path + '.webm']
    const poster = files[path + '.webp']
    if (src && poster) entries[scene] = { src, poster }
  }
  return entries
}

export const sceneVideos = { classic: videos('classic'), nebula: videos('nebula') }
// Scenes without an empty film keep their original painted backdrop and effects.
export const emptySceneVideos = { classic: videos('classic', '-empty'), nebula: videos('nebula', '-empty') }
