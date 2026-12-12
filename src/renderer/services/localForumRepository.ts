import { importedSchema, postSchema, type ForumPost, type ImportedConfig } from '@shared/forum'
import type { ForumRepository } from './forumService'
import { seedPosts } from './forumSeeds'

const postsKey = 'pa-forum-posts-v1'
const importsKey = 'pa-forum-imports-v1'

// Images live in their own store so a large photo never fills the preferences quota.
async function photos<T>(op: (store: IDBObjectStore) => IDBRequest<T>, readOnly = false): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pa-forum-images', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('photos')
    open.onerror = () => reject(new Error('无法打开本地图片库'))
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('photos', readOnly ? 'readonly' : 'readwrite')
      const request = op(tx.objectStore('photos'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(new Error('图片读写失败，请检查本地空间'))
      db.close()
    }
  })
}

function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) }
  catch { throw new Error('本地保存失败，请检查剩余空间') }
}

export class LocalForumRepository implements ForumRepository {
  async list(): Promise<ForumPost[]> {
    const raw = localStorage.getItem(postsKey)
    if (raw === null) {
      const posts = seedPosts()
      save(postsKey, posts)
      return posts
    }
    try { return postSchema.array().parse(JSON.parse(raw)) }
    catch { throw new Error('本地帖子无法读取，可以在右上角菜单重置演示数据') }
  }
  async savePosts(posts: ForumPost[]) { save(postsKey, posts) }
  async listImports(): Promise<ImportedConfig[]> {
    try { return importedSchema.array().parse(JSON.parse(localStorage.getItem(importsKey) ?? '[]')) }
    catch { throw new Error('无法读取已导入的配置') }
  }
  async saveImports(items: ImportedConfig[]) { save(importsKey, items) }
  async readImage(id: string): Promise<Blob | undefined> { return photos(s => s.get(id), true) }
  async saveImage(id: string, image: Blob) { await photos(s => s.put(image, id)) }
  async removeImage(id: string) { await photos(s => s.delete(id)) }
  async reset() {
    const previous = localStorage.getItem(postsKey)
    save(postsKey, seedPosts())
    try { await photos(s => s.clear()) }
    catch (err) {
      if (previous !== null) localStorage.setItem(postsKey, previous)
      throw err
    }
  }
}
