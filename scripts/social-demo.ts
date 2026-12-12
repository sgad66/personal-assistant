import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { SocialNode } from '@main/social/node'
import { assistantCalendar } from '@main/social/dispatcher'
import { ScheduleService } from '@main/services/schedule-service'
import { DataStore } from '@main/storage/data-store'
import { Logger } from '@main/observability/logger'

async function ports() {
  const servers = [createServer(), createServer()]
  try {
    return await Promise.all(servers.map(async server => {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      assert(address && typeof address !== 'string')
      return 'http://127.0.0.1:' + address.port
    }))
  } finally {
    for (const server of servers) server.close()
  }
}

async function until(condition: () => boolean) {
  const deadline = Date.now() + 10000
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error('等待节点同步超时')
    await delay(50)
  }
}

async function demo() {
  const [a,b] = await ports()
  const dir = mkdtempSync(join(tmpdir(), 'pa-social-'))
  const nodes = new Set<SocialNode>()
  const calendar = (store: DataStore) => assistantCalendar(new ScheduleService(store, new Logger()), store)
  const bobStore = new DataStore()
  async function open(nickname: string, address: string, store: DataStore) {
    const node = await SocialNode.open({ file: join(dir, nickname + '.sqlite'), nickname, address,
      calendar: calendar(store), tickMs: 100 })
    nodes.add(node)
    return node
  }
  try {
    let alice = await open('Alice', a, new DataStore())
    const bob = await open('Bob', b, bobStore)
    await alice.start()
    await bob.start()
    const bobId = alice.addFriend(bob.card)
    const aliceId = bob.addFriend(alice.card)
    console.log('1. 已互换签名名片', a, '↔', b)
    await bob.stop()
    const start = Math.ceil(Date.now()/60000)*60000 + 3600000
    const invite = alice.send(bobId, { type: 'schedule_invite', payload: {
      title: '读书会', start, end: start + 1800000, location: '图书馆', note: '带上笔记'
    } })
    const capsule = alice.send(bobId, { type: 'knowledge_capsule', payload: {
      title: '索引笔记', summary: '复合索引与列顺序有关。', points: ['检查查询计划'],
      code: 'EXPLAIN QUERY PLAN SELECT * FROM notes', tags: ['SQLite'], source: 'Alice 的笔记'
    } })
    await delay(450)
    assert.equal(alice.view().history.filter(x => x.pending).length, 2)
    assert.equal(bob.view().history.length, 0)
    console.log('2. Bob 离线，两条消息留在 SQLite 发件箱')
    await alice.close()
    nodes.delete(alice)
    alice = await open('Alice', a, new DataStore())
    assert.equal(alice.pubkey, aliceId)
    await alice.start()
    await bob.start()
    await until(() => alice.view().history.every(x => !x.pending) && bob.view().history.length === 2)
    assert.deepEqual(bob.view().history.map(x => x.message.msg_id), [invite.msg_id, capsule.msg_id])
    assert.equal(bob.search('复合索引').length, 1)
    assert.equal(bobStore.snapshot().events.length, 0)
    console.log('3. Alice 重启、Bob 上线，按序补发成功，知识已归档，邀请待确认')
    bob.decide(invite.msg_id, true)
    assert.equal(bobStore.snapshot().events.length, 1)
    bob.send(aliceId, { type: 'reaction', payload: { target_id: capsule.msg_id, emoji: '👍' } })
    await until(() => alice.view().history.length === 4 && bob.view().history.every(x => !x.pending))
    const history = alice.view().history
    assert.equal(history[0].status, 'accepted')
    assert.deepEqual(history[3].message.payload, { target_id: capsule.msg_id, emoji: '👍' })
    console.log('4. Bob 确认写入本地日历，Alice 收到 accepted 和 👍，双方发件箱已清空')
  } finally {
    await Promise.all([...nodes].map(n => n.close()))
    rmSync(dir, { recursive: true, force: true })
  }
}

demo().catch(error => { console.error(error); process.exitCode = 1 })
