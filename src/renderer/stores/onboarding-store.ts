import { create } from 'zustand'

/** 教程是否已完整看过（localStorage 标记，跨会话保留） */
const SEEN_KEY = 'pa-onboarding-seen-v1'

function hasSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    // 存储不可用时不再反复弹出
    return true
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    /* 忽略：不影响主流程 */
  }
}

interface OnboardingState {
  /** 引导层是否展开 */
  open: boolean
  /** 是否已经从「更多」手动打开过（用于按钮文案） */
  replay: boolean
  openTour: () => void
  finishTour: () => void
}

/**
 * 首次启动自动展开；看完或跳过都写标记。
 * 「更多 → 新手教程」调用 openTour 可随时重看。
 */
export const useOnboardingStore = create<OnboardingState>((set) => ({
  open: !hasSeen(),
  replay: false,

  openTour: () => set({ open: true, replay: hasSeen() }),

  finishTour: () => {
    markSeen()
    set({ open: false })
  }
}))

/** 测试/调试用：清掉标记，下次启动会重新弹出 */
export function resetOnboardingSeen(): void {
  try {
    localStorage.removeItem(SEEN_KEY)
  } catch {
    /* 忽略 */
  }
}
