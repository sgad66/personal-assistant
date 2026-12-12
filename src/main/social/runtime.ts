import { ipcMain, safeStorage, type WebContents } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import type { SocialAction, SocialView } from '@shared/social'
import { SocialNode, type SocialOptions } from './node'

export function registerSocial(dir: string, hooks: Pick<SocialOptions, 'calendar' | 'onMessage'>,
  owner: () => WebContents | undefined): () => void {
  let startupError: string | undefined
  let closed = false
  async function boot(): Promise<SocialNode> {
    const node = await SocialNode.open({
      file: join(dir, 'social.sqlite'), nickname: '我的助手', address: 'http://127.0.0.1:47821',
      ...hooks,
      box: {
        seal(value) {
          if (!safeStorage.isEncryptionAvailable()) throw new Error('系统密钥存储不可用')
          return safeStorage.encryptString(value).toString('base64')
        },
        open: value => safeStorage.decryptString(Buffer.from(value, 'base64'))
      }
    })
    if (node.enabled && !closed) {
      try { await node.start() }
      catch { startupError = '上次设置的地址无法监听，请检查本机 IP 和端口。' }
    }
    return node
  }

  const ready = boot()
  void ready.catch(() => console.warn('好友互联初始化失败，请检查本地存储与系统密钥服务'))
  let chain = Promise.resolve()
  async function handle(action: SocialAction): Promise<SocialView> {
    const node = await ready
    if (closed) throw new Error('正在退出')
    switch (action.op) {
      case 'start':
        await node.start(action.nickname, action.address)
        startupError = undefined
        break
      case 'stop': await node.stop(); break
      case 'add': return node.view({ peer: node.addFriend(action.card, action.prefs) })
      case 'inbox': return { ...node.view(action.peer ? { peer: action.peer } : 'inbox'), error: startupError }
      case 'history': return node.view(action.options)
      case 'preferences': node.preferences(action.peer, action.prefs); break
      case 'avatar': node.avatar(action.peer, action.photo); break
      case 'seen': node.seen(action.peer, action.seq); break
      case 'typing': node.typing(action.peer, action.active); break
      case 'status': node.setStatus(action.state, action.bio); break
      case 'remove': node.removeFriend(action.peer); break
      case 'send': node.send(action.peer, action.draft); break
      case 'decide': node.decide(action.id, action.accept); break
      case 'focus': node.broadcastFocus(action.payload); break
      case 'import': node.importSkill(action.id); break
      case 'search': return { ...node.view(), matches: node.search(action.query) }
      case 'view': break
      default: throw new Error('未知操作')
    }
    return { ...node.view(), error: startupError }
  }

  ipcMain.handle(IPC_CHANNELS.socialAction, (event, action: SocialAction) => {
    if (event.sender !== owner() || event.senderFrame !== event.sender.mainFrame) throw new Error('无权操作')
    const result = chain.then(() => handle(action))
    chain = result.then(() => {}, () => {})
    return result
  })
  return () => {
    closed = true
    void chain.then(() => ready).then(node => node.close()).catch(() => {})
  }
}
