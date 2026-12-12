export const HOME_VIEWS = [
  { id: 'focus', label: '近期焦点', icon: 'target' },
  { id: 'week', label: '周日程', icon: 'calendar' },
  { id: 'assignments', label: '待办事项', icon: 'check' },
  { id: 'thoughts', label: '随想', icon: 'note' }
] as const

export type HomeView = (typeof HOME_VIEWS)[number]['id']

export interface HomeLayout {
  readonly compactClock: boolean
  readonly dockedCapture: boolean
  readonly order: readonly HomeView[]
}

export const HOME_LAYOUT_KEY = 'pa-home-layout-v1'
const defaultOrder = HOME_VIEWS.map(({ id }) => id)
const defaultLayout: HomeLayout = {
  compactClock: false,
  dockedCapture: false,
  order: defaultOrder
}

function isHomeView(value: unknown): value is HomeView {
  return defaultOrder.some((id) => id === value)
}

export function readHomeLayout(): HomeLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_LAYOUT_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return defaultLayout
    const savedOrder: HomeView[] = Array.isArray(saved.order) ? saved.order.filter(isHomeView) : []
    return {
      compactClock: saved.compactClock === true,
      dockedCapture: saved.dockedCapture === true,
      order: [...new Set([...savedOrder, ...defaultOrder])]
    }
  } catch {
    return defaultLayout
  }
}
