import type { SyncPairingChallengeView, SyncStateView } from '@shared/ipc-contracts'

export type {
  ChangeKind,
  ChangeRecord,
  ConflictRecord,
  ConflictResolution,
  ConflictType,
  CredentialVaultKind,
  DeviceStatus,
  EventSnapshot,
  MobileConflict,
  MobileDb,
  MobileEvent,
  MobileSettings,
  MobileSyncState,
  OutboxChange,
  PairingState,
  ProcessedOp,
  SyncLastResult,
  SyncState,
  TrustedDevice
} from '@shared/sync/types'

export interface SyncRuntime {
  init(): Promise<void>
  state(): SyncStateView
  setEnabled(enabled: boolean): Promise<SyncStateView>
  beginPairing(): Promise<SyncPairingChallengeView>
  revoke(deviceId: string): SyncStateView
  setWanEnabled(enabled: boolean): Promise<SyncStateView>
  rotateWanCode(): Promise<SyncStateView>
  setWanCode(code: string): Promise<SyncStateView>
  sendWanMessage(text: string): Promise<SyncStateView>
  onStateChanged(listener: (state: SyncStateView) => void): () => void
  close(): Promise<void>
}
