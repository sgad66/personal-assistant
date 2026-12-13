import { catalog, type FocusScene } from './scenes'

export interface SceneVideo {
  src: string
  poster: string
}

// Vite resolves the local URLs for both development and file:// builds.
// The browser only requests the pair assigned to the current video.
const files = import.meta.glob<string>('../assets/focus/loops/*/*.{webm,webp}', {
  eager: true, import: 'default'
})

function videos(style: 'classic' | 'nebula') {
  const entries: Partial<Record<FocusScene, SceneVideo>> = {}
  for (const scene of Object.keys(catalog[style]) as FocusScene[]) {
    const path = `../assets/focus/loops/${style}/${scene}`
    const src = files[path + '.webm']
    const poster = files[path + '.webp']
    if (src && poster) entries[scene] = { src, poster }
  }
  return entries
}

export const sceneVideos = { classic: videos('classic'), nebula: videos('nebula') }
