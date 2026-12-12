import { safeStorage } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlainFileVault } from '@main/ai/credential-vault'
import { SafeStorageVault } from '@main/ai/safe-storage-vault'

vi.mock('electron', () => ({
  safeStorage: { isEncryptionAvailable: vi.fn(), decryptString: vi.fn() }
}))

describe('凭证解封', () => {
  const encrypted = { sealed: Buffer.from([0xff, 0x01, 0x00]).toString('base64'), vault: 'safe_storage' as const }

  afterEach(() => vi.resetAllMocks())

  it('系统存储不可用时，两种文件凭证库均拒绝密文记录', () => {
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false)
    expect(new SafeStorageVault().open(encrypted)).toBeUndefined()
    expect(new PlainFileVault().open(encrypted)).toBeUndefined()
    expect(safeStorage.decryptString).not.toHaveBeenCalled()
  })

  it('系统存储可用时仅返回成功解密的值', () => {
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true)
    vi.mocked(safeStorage.decryptString)
      .mockImplementationOnce(() => { throw new Error('解密失败') })
      .mockReturnValueOnce('fixture-token')
    const vault = new SafeStorageVault()
    expect(vault.open(encrypted)).toBeUndefined()
    expect(vault.open(encrypted)).toBe('fixture-token')
  })

  it('仍可读取已有的 plain 记录', () => {
    const vault = new PlainFileVault()
    const plain = vault.seal('custom', 'existing-token')
    expect(vault.open(plain)).toBe('existing-token')
    expect(new SafeStorageVault().open(plain)).toBe('existing-token')
  })
})
