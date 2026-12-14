import { z } from 'zod'
import type { MapQuery, Route, Stop } from '@shared/context/travel'
import { containsSensitiveText } from '@shared/privacy'

type Point = [number, number]
const location = z.string().regex(/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/).transform(value => value.split(',').map(Number) as Point)
  .refine(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90)
const geocodes = z.object({ status: z.literal('1'), geocodes: z.array(z.object({ location })).length(1) })
const directions = z.object({
  status: z.literal('1'),
  route: z.object({ paths: z.array(z.object({
    duration: z.coerce.number().int().min(1).max(14400),
    steps: z.array(z.object({ polyline: z.string().max(100000) })).nonempty()
  })).nonempty() })
})

// Project short walking segments onto a tangent plane at the errand.
export function projectStop(name: string, [lng, lat]: Point, path: Point[]): Stop {
  const dx = Math.cos(lat * Math.PI / 180) * 111320
  let best = Infinity, offset = 0, total = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i]
    const x = (lng - a[0]) * dx, y = (lat - a[1]) * 111320
    const u = (b[0] - a[0]) * dx, v = (b[1] - a[1]) * 111320
    const length = Math.hypot(u, v)
    if (!length) continue
    const t = Math.max(0, Math.min(1, (x * u + y * v) / (length * length)))
    const distance = Math.hypot(x - t * u, y - t * v)
    if (distance < best) {
      best = distance
      offset = total + length * t
    }
    total += length
  }
  if (!total) throw new Error('步行路线过短，请检查起终点。')
  return { name, position: offset / total, meters: Math.ceil(best) }
}

export async function walkingRoute(query: MapQuery, key: string | undefined, request = fetch): Promise<Route> {
  if (!key) throw new Error('未配置高德 Web 服务 Key，请先保存 Key 或使用手填路线。')
  const { origin, destination, places, city } = query
  if ([origin, destination, ...places, city].some(containsSensitiveText)) throw new Error('地点疑似含隐私信息，请只保留地名。')
  const signal = AbortSignal.timeout(16000)
  const get = async (api: string, params: Record<string, string>): Promise<unknown> => {
    let data: unknown
    try {
      const url = new URL('https://restapi.amap.com/v3/' + api)
      url.search = new URLSearchParams({ ...params, key }).toString()
      const res = await request(url, { signal, redirect: 'error' })
      if (res.ok) data = await res.json()
    } catch { /* Don't forward URLs, addresses or credentials through IPC errors. */ }
    if (!data) throw new Error('高德查询失败，请检查网络或改用手填路线。')
    const failure = z.object({ status: z.literal('0'), infocode: z.string() }).safeParse(data)
    if (failure.success && ['10001', '10009', '10013'].includes(failure.data.infocode)) {
      throw new Error('高德 Key 无效或平台不匹配，请更换为有效的 Web 服务 Key。')
    }
    return data
  }
  const coords = new Map<string, Point>()
  for (const name of new Set([origin, destination, ...places])) {
    const result = geocodes.safeParse(await get('geocode/geo', { address: name, city }))
    if (!result.success) throw new Error('无法唯一定位「' + name + '」，请检查密钥或填写更详细的地址。')
    coords.set(name, result.data.geocodes[0].location)
  }
  const pair = (name: string) => coords.get(name)!.map(v => v.toFixed(6)).join(',')
  const result = directions.safeParse(await get('direction/walking', { origin: pair(origin), destination: pair(destination) }))
  if (!result.success) throw new Error('未找到合适的步行路线，请检查起终点和密钥。')
  const path = result.data.route.paths[0]
  const points = z.array(location).min(2).max(30000).safeParse(path.steps.flatMap(step => step.polyline.split(';').filter(Boolean)))
  if (!points.success) throw new Error('高德返回的路线不完整，请重试。')
  const stops = places.map(name => projectStop(name, coords.get(name)!, points.data))
  return { origin, destination, minutes: Math.ceil(path.duration / 60), stops, source: 'amap' }
}
