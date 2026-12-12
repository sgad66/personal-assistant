import { describe, expect, it } from 'vitest'
import { extractJson } from '@main/providers/llm-provider'

describe('extractJson', () => {
  const payload = JSON.stringify({ replyText: '示例\n```python\nprint({"answer": 42})\n```' })

  it('完整保留 JSON 字符串内的 Python 代码围栏', () => {
    expect(extractJson(`  ${payload}\n`)).toBe(payload)
  })

  it('仅剥离外层 JSON 围栏，保留回复中的代码围栏', () => {
    expect(extractJson(['```json', payload, '```'].join('\n'))).toBe(payload)
  })

  it('提取有前后说明的合法对象，拒绝无效 JSON', () => {
    expect(extractJson(`结果如下\n${payload}\n以上`)).toBe(payload)
    expect(extractJson('```json\n{invalid}\n```')).toBeUndefined()
  })
})
