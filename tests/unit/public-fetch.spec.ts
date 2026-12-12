import { expect, it, vi } from 'vitest'
import { fetchPublicUrl } from '@main/web/public-fetch'

const { lookup } = vi.hoisted(() => ({
  lookup: vi.fn((_host, _options, callback) => callback(null, [
    { address: '8.8.8.8', family: 4 },
    { address: '::ffff:127.0.0.1', family: 6 }
  ]))
}))
vi.mock('node:dns', () => ({ lookup }))

it('rejects a DNS response containing a nonpublic address before socket connection', async () => {
  await expect(fetchPublicUrl('https://publisher.example./', {})).rejects.toMatchObject({
    cause: { message: '目标地址不在公共网络' }
  })
  expect(lookup).toHaveBeenCalledTimes(1)
  expect(lookup).toHaveBeenCalledWith('publisher.example.', { all: true }, expect.any(Function))
})
