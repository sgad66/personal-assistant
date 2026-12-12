import { useEffect, useState } from 'react'
import orbit from '../../assets/forum-orbit.png'
import { forumService } from '../../services/forumService'

export async function compressImage(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error('请选择 15 MB 以内的 JPG、PNG 或 WebP 图片')
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('无法读取这张图片') })
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('图片压缩失败'))
    }, 'image/webp', 0.86))
  } finally { bitmap.close() }
}

export function usePhoto(source?: string | Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    setUrl(undefined)
    if (!source || source === 'demo:orb') return
    const reader = new FileReader()
    let active = true
    reader.onload = () => { if (active) setUrl(reader.result as string) }
    reader.onerror = () => { if (active) setUrl('') }
    void (typeof source === 'string' ? forumService.getImage(source) : Promise.resolve(source)).then(blob => {
      if (!active) return
      if (blob) reader.readAsDataURL(blob)
      else setUrl('')
    }).catch(() => { if (active) setUrl('') })
    return () => { active = false; reader.abort() }
  }, [source])
  return source === 'demo:orb' ? orbit : url
}
