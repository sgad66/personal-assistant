import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import { once } from 'node:events'
import { type Ack, type Packet } from '@shared/social'
import { endpoint } from './identity'

export interface Transport {
  start(address: string, receive: (raw: unknown) => Ack): Promise<void>
  send(address: string, packet: Packet): Promise<unknown>
  stop(): Promise<void>
}

const inbox = '/api/v1/social/inbox'
export const maxBytes = 128 * 1024

async function read(input: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of input) {
    size += chunk.length
    if (size > limit) throw new Error('消息过大')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export class HttpTransport implements Transport {
  private server?: Server
  private controller = new AbortController()

  async start(address: string, receive: (raw: unknown) => Ack): Promise<void> {
    const { hostname, port } = endpoint(address)
    this.controller = new AbortController()
    const server = createServer({ requestTimeout: 8000, headersTimeout: 5000 }, async (req, res) => {
      if (req.method !== 'POST' || req.url !== inbox || req.headers['content-type']?.split(';')[0] !== 'application/json') {
        res.writeHead(404).end()
        return
      }
      try {
        const ack = receive(await read(req, maxBytes))
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(ack))
      } catch {
        res.writeHead(400).end()
      }
    })
    server.setTimeout(8000, socket => socket.destroy())
    server.listen(Number(port), hostname)
    await once(server, 'listening')
    this.server = server
  }

  send(address: string, packet: Packet): Promise<unknown> {
    const url = new URL(inbox, endpoint(address))
    return new Promise((resolve, reject) => {
      const req = request(url, {
        method: 'POST', agent: false, headers: { 'Content-Type': 'application/json' },
        signal: this.controller.signal
      }, res => {
        if (res.statusCode !== 200) {
          res.destroy()
          reject(new Error('未收到回执'))
        } else {
          read(res, 2048).then(resolve, reject)
        }
      })
      const timer = setTimeout(() => req.destroy(new Error('发送超时')), 3500)
      req.on('close', () => clearTimeout(timer))
      req.on('error', reject)
      req.end(JSON.stringify(packet))
    })
  }

  async stop(): Promise<void> {
    this.controller.abort()
    const server = this.server
    this.server = undefined
    if (server) {
      const done = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await done
    }
  }
}
