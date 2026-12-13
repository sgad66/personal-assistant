import { useState } from 'react'
import type { Presence, SocialView } from '@shared/social'
import type { Run } from './Messages'
import { Avatar, Modal, myState, states } from './Common'

export const parseTags = (value: string) => Array.from(new Set(value.split(/[,，\s]+/).filter(Boolean)))

export function Account({ view, add, run, close, error }: {
  view: SocialView; add: boolean; run: Run; close: () => void; error: string
}) {
  const [copied, setCopied] = useState(false)
  const [bio, setBio] = useState(view.bio)
  const [copyError, setCopyError] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(view.card)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { setCopyError(true) }
  }
  async function update(state: Presence['state']) {
    if (await run({ op: 'status', state, bio: bio.trim() })) close()
  }
  return <Modal title={add ? '添加好友' : '我的状态与连接'} close={close}>
    <section className="fr-form">
      {!add && <>
        <div className="fr-identity"><Avatar person={view.me} state={myState(view)} size={48}/>
          <span><b>{view.me.nickname}</b><small>{view.online ? view.me.address : '尚未开启连接'}</small></span></div>
        <label>个性签名<input value={bio} maxLength={80} onChange={e => setBio(e.target.value)} placeholder="分享此刻的状态"/></label>
        <div className="fr-options">
          {(['online','busy','away'] as const).map(state => <button key={state} aria-pressed={state === view.state}
            onClick={() => update(state)}><i className="fr-dot" data-state={state}/>
            {state === 'busy' ? '忙碌 · 勿扰 25 分钟' : states[state]}</button>)}
        </div>
        {bio !== view.bio && <button className="fr-primary" onClick={() => update(view.state)}>保存签名</button>}
        {view.online && <button className="fr-secondary" onClick={() => run({ op: 'stop' })}>关闭连接</button>}
      </>}
      {!view.online && <form className="fr-form" onSubmit={e => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        void run({ op: 'start', address: String(fields.get('address')).trim(), nickname: String(fields.get('nickname')).trim() })
      }}>
        <div className="fr-form-pair">
          <label>我的昵称<input name="nickname" required maxLength={40} defaultValue={view.me.nickname}/></label>
          <label>本机地址<input name="address" required defaultValue={view.me.address}/></label>
        </div>
        <button className="fr-primary">开启连接</button>
      </form>}
      {view.me.address.startsWith('http://127.') && <p>当前地址仅限本机。跨设备请使用本机的局域网或虚拟局域网 IP。</p>}
      <p>请在可信网络中互换名片并核对公钥。好友可查询空闲时间，HTTP 消息明文传输。</p>
      <div className="fr-card-field">
        <label>我的名片<textarea readOnly value={view.card} onFocus={e => e.target.select()} rows={2}/></label>
        <button className="fr-link" onClick={copy}>{copied ? '已复制' : '复制名片'}</button>
      </div>
      {copyError && <p>请选中名片后按 Ctrl+C 复制。</p>}
      <small>我的公钥 · {view.me.pubkey}</small>
      {add && <form className="fr-form" onSubmit={async e => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const remark = String(form.get('remark')).trim()
        const tags = parseTags(String(form.get('tags')))
        if (await run({ op: 'add', card: String(form.get('card')).trim(),
          prefs: { ...(remark && { remark }), ...(tags.length ? { tags } : {}) } })) close()
      }}>
        <label>好友名片<textarea required maxLength={2048} name="card" rows={3} placeholder="粘贴好友名片，自动读取昵称和地址"/></label>
        <div className="fr-form-pair">
          <label>备注名<input name="remark" maxLength={40} placeholder="例如，设计组长"/></label>
          <label>好友标签<input name="tags" placeholder="例如，项目组、同学"/></label>
        </div>
        <div className="fr-end"><button type="button" onClick={close}>取消</button><button className="fr-primary">添加或更新好友</button></div>
      </form>}
      {(error || view.error) && <p role="alert">{error || view.error}</p>}
    </section>
  </Modal>
}
