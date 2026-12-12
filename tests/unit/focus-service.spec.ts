import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createAppContext } from '@main/app-context'
import { LocalTextProvider } from '@main/ai/provider-resolver'
import { silentLogger } from '@main/observability/logger'
import { LlmProvider } from '@main/providers/llm-provider'
import { FOCUS_TEXT_LIMIT, focusReplySchema, focusRequestSchema, type FocusRequest } from '@shared/focus'
import { ok } from '@shared/result'

const dirs: string[] = []
const question: FocusRequest = {
  task: '准备读书报告', mode: 'ask', text: '如何拆分章节？',
  history: [{ role: 'user', content: '报告预计 800 字。' }]
}

function setup(webFetcher?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'pa-focus-'))
  dirs.push(dir)
  return createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), webFetcher })
}

function enableModel(ctx: ReturnType<typeof setup>, fetchMock: typeof fetch): void {
  vi.stubGlobal('fetch', fetchMock)
  const model = 'test'
  const baseUrl = 'https://example.com'
  const provider = new LlmProvider({ baseUrl, model, apiKey: 'test', visionModel: '', asrModel: '' }, silentLogger)
  ctx.aiRegistry.publish({
    ...ctx.aiAccess(), text: { kind: 'ready', presetId: 'custom', endpoint: baseUrl, model, provider }
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('rejects missing tasks, blank questions and oversized inputs, but allows a session summary', () => {
  expect(focusRequestSchema.safeParse({ ...question, task: ' ' }).success).toBe(false)
  expect(focusRequestSchema.safeParse({ ...question, text: ' ' }).success).toBe(false)
  expect(focusRequestSchema.safeParse({ ...question, text: 'a'.repeat(12_001) }).success).toBe(false)
  expect(focusRequestSchema.safeParse({ ...question, mode: 'summarize', text: '' }).success).toBe(true)
})

it('passes the task and recent turns to the configured model without exposing normal chat or performing actions', async () => {
  const web = vi.fn<typeof fetch>()
  const ctx = setup(web)
  await ctx.conversation.submit({
    clientMessageId: 'ordinary', modality: 'text', parts: [{ kind: 'text', text: '普通对话内容' }]
  })
  const storeBefore = ctx.store.snapshot()
  const model = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ choices: [{ message: {
    content: JSON.stringify({ content: '分三段写。', sources: [{ title: '伪造来源', url: 'https://fake.example' }],
      intentKind: 'schedule', candidates: [{ title: '开会', startExpression: '明天三点' }] })
  } }] }))
  enableModel(ctx, model)
  expect(await ctx.focus.ask(question)).toEqual({ content: '分三段写。' })
  const input = JSON.parse(String(model.mock.calls[0]?.[1]?.body))
  expect(input.tools).toBeUndefined()
  expect(JSON.parse(input.messages[1].content)).toMatchObject({
    task: question.task, text: question.text, history: question.history
  })
  expect(input.messages[1].content).not.toContain('普通对话内容')
  expect(ctx.store.snapshot()).toEqual(storeBefore)
  expect(web).not.toHaveBeenCalled()
})

it('searches only the submitted keywords, reads results and returns real sources even without a model', async () => {
  const url = 'https://example.org/guide'
  const title = '文章结构'
  const web = vi.fn<typeof fetch>().mockImplementation(async input => {
    if (String(input) === url) return new Response('<main>开头提问，结尾回应。</main>')
    return new Response('<li class="b_algo"><h2><a href="' + url + '">' + title + '</a></h2></li>')
  })
  const ctx = setup(web)
  const result = await ctx.focus.ask({ ...question, mode: 'research', text: title })
  expect(result.content).toContain('开头提问，结尾回应。')
  expect(result.sources).toEqual([{ title, url }])
  const queries = web.mock.calls.map(([input]) => decodeURIComponent(String(input))).join(' ')
  expect(queries).toContain(title)
  expect(queries).not.toContain(question.task)
  expect(queries).not.toContain('800')
})

it('enforces web preferences and public URL rules and never searches implicitly when summarizing', async () => {
  const web = vi.fn<typeof fetch>()
  const ctx = setup(web)
  const research: FocusRequest = { ...question, mode: 'research', text: 'https://localhost/secret' }
  expect((await ctx.focus.ask(research)).content).toContain('没有查到')
  expect((await ctx.focus.ask({ ...research, mode: 'summarize', text: '今日新闻 https://news.example' })).content)
    .toContain('今日新闻')
  ctx.web.setSettings({ enabled: false })
  expect((await ctx.focus.ask({ ...research, text: '' })).content).toContain('已关闭')
  expect(web).not.toHaveBeenCalled()
})

it('summarizes pasted material separately from the session and provides an offline extract on failure', async () => {
  const ctx = setup()
  const summary: FocusRequest = { ...question, mode: 'summarize', text: '正文需要比较两种观点。' }
  expect((await ctx.focus.ask({ ...summary, text: '' })).content).toContain('800 字')
  expect((await ctx.focus.ask(question)).content).toContain('AI 与连接')
  const model = vi.fn<typeof fetch>().mockRejectedValue(new Error('network error'))
  enableModel(ctx, model)
  const pasted = await ctx.focus.ask(summary)
  expect(pasted.content).toContain(summary.text)
  expect(String(model.mock.calls[0]?.[1]?.body)).not.toContain('800 字')
  await expect(ctx.focus.ask(question)).rejects.toThrow('网络')
})

it('marks partial local summaries and keeps even oversized answers usable in follow-up history', async () => {
  const ctx = setup()
  const access = ctx.aiAccess()
  if (access.text.kind !== 'ready' || !(access.text.provider instanceof LocalTextProvider)) throw new Error('Local provider required')
  const model = vi.spyOn(access.text.provider, 'answerFocus').mockResolvedValue(ok('回答'.repeat(FOCUS_TEXT_LIMIT)))
  const long = '正文'.repeat(3000)
  const pasted = await ctx.focus.ask({ ...question, mode: 'summarize', text: long })
  expect(pasted.content).toContain('仅总结部分片段')
  expect(model.mock.calls[0]?.[1].length).toBeLessThan(long.length)
  const answer = await ctx.focus.ask(question)
  const followUp: FocusRequest = { ...question, mode: 'summarize', text: '', history: [
    { role: 'user', content: long }, { role: 'assistant', content: answer.content }
  ] }
  expect(focusRequestSchema.safeParse(followUp).success).toBe(true)
  expect((await ctx.focus.ask(followUp)).content).toContain('仅总结部分片段')
  expect(focusReplySchema.safeParse(pasted).success).toBe(true)
})

it('skips invalid sources and falls back to the domain for missing titles', async () => {
  const ctx = setup(vi.fn<typeof fetch>())
  const url = 'https://example.org/guide'
  vi.spyOn(ctx.web, 'fetchPage')
    .mockResolvedValueOnce({ url: 'file:///private', title: '非法来源', text: '应丢弃' })
    .mockResolvedValueOnce({ url, title: ' ', text: '有用的资料。' })
  const result = await ctx.focus.ask({ ...question, mode: 'research', text: 'https://first.example ' + url })
  expect(result.content).not.toContain('应丢弃')
  expect(result.sources).toEqual([{ title: 'example.org', url }])
})

it.each(['ask', 'research'] as const)('cancels an in-flight %s request at the network layer', async mode => {
  const controller = new AbortController()
  const aborted = vi.fn()
  const pending: typeof fetch = (_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => {
      aborted()
      reject(init.signal?.reason)
    })
  })
  const ctx = setup(pending)
  enableModel(ctx, pending)
  const operation = ctx.focus.ask({ ...question, mode, text: 'https://example.org/guide' }, controller.signal)
  controller.abort()
  await expect(operation).rejects.toMatchObject({ name: 'AbortError' })
  expect(aborted).toHaveBeenCalledOnce()
})
