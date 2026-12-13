export interface BufferMove {
  readonly eventId: string
  readonly title: string
  readonly from: number
  readonly endAt: number
  readonly to: number
  readonly mobility: 'low'
}

export interface ShieldDigest {
  readonly at: number
  readonly count: number
  readonly lines: readonly { text: string; target: 'agent' | 'friends' | 'home' }[]
}

export interface ShieldView {
  readonly enabled: boolean
  readonly buffer: boolean
  readonly active: boolean
  readonly pausedUntil?: number
  readonly manualUntil?: number
  readonly reason?: string
  readonly pending: number
  readonly digest?: ShieldDigest
  readonly loadMinutes?: readonly [number, number]
  readonly proposal?: {
    readonly id: string
    readonly reason: string
    readonly moves: readonly BufferMove[]
  }
  readonly saveFailed?: boolean
}

export type ShieldAction =
  | { kind: 'enabled' | 'buffer'; value: boolean }
  | { kind: 'pause' | 'resume' | 'start' | 'stop' | 'clear' }
  | { kind: 'dismiss' | 'confirm'; id: string }

export interface ShieldBridge {
  read(): Promise<ShieldView>
  act(action: ShieldAction): Promise<ShieldView>
  onChanged(callback: (view: ShieldView) => void): () => void
}
