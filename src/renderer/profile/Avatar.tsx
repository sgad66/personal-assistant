import { create } from 'zustand'

export type Identity = { name: string; photo?: string }
const key = 'pa-profile-v1'
export const initialName = '我'

function readIdentity(): Identity {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}')
    const photo = typeof data.photo === 'string' && data.photo.startsWith('data:image/webp;base64,')
      ? data.photo : undefined
    return { name: (typeof data.name === 'string' && data.name.trim().slice(0, 24)) || initialName, photo }
  } catch { return { name: initialName } }
}

export const useIdentity = create<Identity>(readIdentity)
export function saveIdentity(profile: Identity): void {
  localStorage.setItem(key, JSON.stringify(profile))
  useIdentity.setState(profile, true)
}

export function Avatar() {
  const photo = useIdentity(state => state.photo)
  return photo ? <img className="profile-avatar" alt="" src={photo} /> : <span className="profile-avatar" aria-hidden="true" />
}
