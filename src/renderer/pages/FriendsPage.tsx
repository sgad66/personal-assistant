import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SocialAction, SocialView } from '@shared/social'
import Icon from '../components/Icon'
import { Account } from '../components/friends/Account'
import { Chat } from '../components/friends/Chat'
import Directory from '../components/friends/Directory'
import { History, Profile } from '../components/friends/Profile'
import { errorText } from '../components/friends/Common'

type Popup = 'account' | 'add' | 'history' | 'shared'

export default function FriendsPage() {
  const frame = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(0)
  const [view, setView] = useState<SocialView>()
  const [error, setError] = useState('')
  const [popup, setPopup] = useState<Popup>()
  const [aside, showAside] = useState(true)
  const [drawer, showDrawer] = useState(false)
  const [chat, showChat] = useState(false)
  const selected = useRef<string>()
  const version = useRef(0)
  const wide = width >= 940
  const narrow = width < 640
  const profile = wide ? aside : drawer

  useLayoutEffect(() => {
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { showDrawer(false) }, [wide, narrow])
  useEffect(() => {
    if (!drawer || popup) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !frame.current?.querySelector('dialog[open]')) showDrawer(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawer, popup])

  const refresh = useCallback(async () => {
    const id = ++version.current
    try {
      let result = await window.pa.social({ op: 'inbox', peer: selected.current })
      if (id !== version.current) return
      if (selected.current && !result.friends.some(f => f.pubkey === selected.current)) {
        result = await window.pa.social({ op: 'inbox' })
        if (id !== version.current) return
        setPopup(undefined)
        showChat(false)
      }
      selected.current = result.selected
      setView(result)
    } catch (err) { if (id === version.current) setError(errorText(err)) }
  }, [])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 1250)
    return () => { version.current++; window.clearInterval(timer) }
  }, [refresh])

  function pick(peer: string) {
    selected.current = peer
    showChat(true)
    showDrawer(false)
    setError('')
    void refresh()
  }

  async function run(action: SocialAction) {
    setError('')
    try {
      const result = await window.pa.social(action)
      if (action.op === 'add' && result.selected) pick(result.selected)
      else {
        if (action.op === 'remove') {
          selected.current = undefined
          showChat(false)
          showDrawer(false)
        }
        await refresh()
      }
      return true
    } catch (err) {
      const msg = errorText(err)
      setError(action.op === 'add' && !msg.includes('不能添加自己') ? '请检查好友名片是否完整，标签最多 12 个，每个不超过 24 字。' : msg)
      return false
    }
  }
  const friend = view?.friends.find(f => f.pubkey === view.selected)
  const close = () => { setPopup(undefined); setError('') }
  const add = () => { setError(''); setPopup('add') }
  const account = () => { setError(''); setPopup('account') }
  return <main className="friends-page" aria-label="好友" ref={frame}>
    <div className="fr-frame">
      {!view && <div className="fr-none">{error || '正在读取好友列表…'}</div>}
      {view && <>
        {(!narrow || !chat || !friend) && <Directory view={view} pick={pick} account={account} add={add} run={run}/>}
        {!friend && !narrow && <section className="fr-welcome">
          <div className="fr-symbol"><Icon name="friends" size={52} strokeWidth={1.35}/></div>
          <h2>添加第一位好友</h2>
          <p>与好友互换名片，开始聊天或分享日程。</p>
          <div className="fr-end">
            <button className="fr-secondary" onClick={account}>我的名片</button>
            <button className="fr-primary" onClick={add}><Icon name="plus" size={16}/>添加好友</button>
          </div>
        </section>}
        {friend && (!narrow || chat) && <>
          <Chat key={friend.pubkey} friend={friend} entries={view.history} run={run} more={view.more}
            back={narrow ? () => showChat(false) : undefined} open={profile} history={() => setPopup('history')}
            toggle={() => wide ? showAside(!aside) : showDrawer(!drawer)}
            visible={!popup && (wide || !drawer)} error={error}/>
          {profile && !wide && <button aria-label="收起资料" className="fr-scrim" onClick={() => showDrawer(false)}/>}
          {profile && <Profile key={'profile-'+friend.pubkey} friend={friend} run={run} drawer={!wide}
            close={() => showDrawer(false)} history={shared => setPopup(shared ? 'shared' : 'history')}/>}
        </>}
        {(popup === 'account' || popup === 'add') && <Account view={view} add={popup === 'add'} run={run} close={close} error={error}/>}
        {friend && (popup === 'history' || popup === 'shared') && <History friend={friend} shared={popup === 'shared'} close={close}/>}
        {!popup && (error || view.error) && <button className="fr-toast" role="alert" onClick={() => setError('')}>{error || view.error}</button>}
      </>}
    </div>
  </main>
}
