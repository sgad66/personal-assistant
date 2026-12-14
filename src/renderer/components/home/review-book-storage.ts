import { create } from 'zustand'
import { dailyReviewRequestSchema, REVIEW_NOTE_LIMIT, REVIEW_TEXT_LIMIT, reviewDateSchema, type DailyReviewRequest } from '@shared/daily-review'

const STORAGE_KEY = 'pa-home-review-book-v1'
export { STORAGE_KEY as REVIEW_STORAGE_KEY }

interface ReviewPage {
  readonly note?: string
  readonly review?: string
}

type Pages = Record<string, ReviewPage>

function readPages(): Pages {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const pages: Pages = {}
      for (const [date, value] of Object.entries(saved)) {
        if (!reviewDateSchema.safeParse(date).success || !value || typeof value !== 'object') continue
        const { note, review } = value as { note?: unknown; review?: unknown }
        pages[date] = {
          note: typeof note === 'string' ? note.slice(0, REVIEW_NOTE_LIMIT) : undefined,
          review: typeof review === 'string' ? review.slice(0, REVIEW_TEXT_LIMIT) : undefined
        }
      }
      return pages
    }
  } catch {
    // An empty book is still usable when there is no readable local data.
  }
  return {}
}

interface ReviewBookState {
  readonly pages: Pages
  readonly pending: Record<string, symbol | undefined>
  readonly errors: Record<string, string | undefined>
  saveNote(date: string, note: string): void
  generate(request: DailyReviewRequest): Promise<void>
  clear(): void
}

export const useReviewBookStore = create<ReviewBookState>((set, get) => {
  function setError(date: string, message?: string): void {
    set((state) => ({ errors: { ...state.errors, [date]: message } }))
  }

  function savePage(date: string, patch: ReviewPage): void {
    const pages = { ...get().pages }
    const page = { ...pages[date], ...patch }
    if (page.note || page.review) pages[date] = page
    else delete pages[date]
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pages))
      set({ pages })
      setError(date)
    } catch {
      set({ pages })
      setError(date, '本次修改未能保存到本机，请检查存储空间。')
    }
  }

  return {
    pages: readPages(),
    pending: {},
    errors: {},
    saveNote: (date, note) => savePage(date, { note }),
    async generate(request) {
      const { date } = request
      if (get().pending[date]) return
      const parsed = dailyReviewRequestSchema.safeParse(request)
      if (!parsed.success) {
        setError(date, '复盘记录无效，请重新打开日记书。')
        return
      }
      const run = Symbol()
      set((state) => ({ pending: { ...state.pending, [date]: run } }))
      setError(date)
      try {
        const review = await window.pa.agent.generateDailyReview(parsed.data)
        if (get().pending[date] === run) savePage(date, { review: review.slice(0, REVIEW_TEXT_LIMIT) })
      } catch (cause) {
        if (get().pending[date] === run) {
          const message = cause instanceof Error ? cause.message.replace(/^Error invoking remote method .*?: Error: /, '') : ''
          setError(date, message || '生成复盘失败，请重试。')
        }
      } finally {
        if (get().pending[date] === run) {
          set((state) => ({ pending: { ...state.pending, [date]: undefined } }))
        }
      }
    },
    clear() {
      localStorage.removeItem(STORAGE_KEY)
      set({ pages: {}, pending: {}, errors: {} })
    }
  }
})
