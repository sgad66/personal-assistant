import { z } from 'zod'

const dayOffsets: Readonly<Record<string, number>> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2 }
const placeSchema = z.object({
  name: z.string(), latitude: z.number(), longitude: z.number(), timezone: z.string(),
  admin1: z.string().optional(), admin2: z.string().optional(), feature_code: z.string().optional()
})
const geocoding = z.object({ results: z.array(placeSchema).optional() })
const dailyForecast = z.object({ daily: z.object({
  time: z.array(z.string()), weather_code: z.array(z.number().nullable()),
  temperature_2m_min: z.array(z.number().nullable()), temperature_2m_max: z.array(z.number().nullable())
}) })

function weatherCondition(code: number): string | undefined {
  const codes: Record<number, string> = {
    0: '晴', 1: '大部晴朗', 2: '局部多云', 3: '阴', 45: '雾', 48: '雾凇',
    51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 56: '冻毛毛雨', 57: '强冻毛毛雨',
    61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '强冻雨',
    71: '小雪', 73: '中雪', 75: '大雪', 77: '米雪', 80: '小阵雨', 81: '阵雨',
    82: '强阵雨', 85: '阵雪', 86: '强阵雪', 95: '雷暴', 96: '雷暴伴冰雹', 99: '强雷暴伴冰雹'
  }
  return codes[code]
}

// Only handle simple daily forecasts. Hourly forecasts, travel advice and
// compound requests still go through the regular search and reasoning path.
export async function lookupWeather(query: string, now: number, fetcher: typeof fetch): Promise<string | undefined> {
  const match = /^(?:(今天|今日|明天|明日|后天))?([\u3400-\u9fff]{2,16}?)(今天|今日|明天|明日|后天)?的?天气(?:预报)?$/.exec(query)
  if (!match) return undefined
  const day = match[1] ?? match[3] ?? '今天'
  const location = match[2]!
  if (/今天|明天|后天|昨日|昨天|大后天|下周|星期|周末|上午|下午|晚上|小时|本地|当地|这里|现在|一周|未来/.test(location)) return undefined
  const parts = /^(北京市?|上海市?|天津市?|重庆市?|.{2,6}?[省市])([\u3400-\u9fff]{2,})$/.exec(location)
  const region = parts?.[1]?.replace(/[省市]$/, '')
  const name = (parts?.[2] ?? location).replace(/(?:市|区|县|镇)$/, '')
  if (!name) return undefined
  const missing = `暂时没有取得${location}${day}的有效天气预报。`
  try {
    const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search')
    geoUrl.search = new URLSearchParams({ name, language: 'zh', count: '50' }).toString()
    const geoResponse = await fetcher(geoUrl.toString(), { signal: AbortSignal.timeout(4500) })
    if (!geoResponse.ok) return missing
    const places = geocoding.parse(await geoResponse.json()).results ?? []
    const matches = places.filter(p => (p.name === name || p.name === location || p.name === parts?.[2]) &&
      (!region || [p.admin1, p.admin2].some(v => v?.replace(/[省市]$/, '') === region)))
    const place = matches.find(p => p.feature_code?.startsWith('PPLA') || p.feature_code === 'PPLC') ?? matches[0]
    if (!place) return `未能定位「${location}」，请补充省市和区县或乡镇名称。`
    if (!region && matches.some(p => p.admin1 !== place.admin1)) {
      return `有多个地方叫「${name}」。你指的是哪个省市？`
    }
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: place.timezone }).format(now)
    const target = new Date(date + 'T00:00:00Z')
    target.setUTCDate(target.getUTCDate() + dayOffsets[day]!)
    const isoDate = target.toISOString().slice(0, 10)
    const url = new URL('https://api.open-meteo.com/v1/forecast')
    url.search = new URLSearchParams({
      latitude: String(place.latitude), longitude: String(place.longitude), timezone: place.timezone,
      daily: 'weather_code,temperature_2m_min,temperature_2m_max', start_date: isoDate, end_date: isoDate
    }).toString()
    const response = await fetcher(url.toString(), { signal: AbortSignal.timeout(4500) })
    if (!response.ok) return missing
    const { daily } = dailyForecast.parse(await response.json())
    const i = daily.time.indexOf(isoDate)
    const min = daily.temperature_2m_min[i], max = daily.temperature_2m_max[i], code = daily.weather_code[i]
    if (min == null || max == null || code == null) return missing
    const label = [...new Set([place.admin1, place.admin2, place.name].filter(Boolean))].join(' ')
    const condition = weatherCondition(code)
    return `${label}${day}（${isoDate}）${condition ?? ''}，最低 ${min}°C，最高 ${max}°C。\n来源：Open-Meteo\n${url}`
  } catch {
    return missing
  }
}
