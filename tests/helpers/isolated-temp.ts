import { lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll } from 'vitest'

// Each suite owns its scratch files, even if fixtures return early or an assertion fails.
const parent = realpathSync.native(tmpdir())
const scratch = mkdtempSync(join(parent, 'pa-vitest-'))
const variables = ['TEMP', 'TMP', 'TMPDIR'] as const
const previous = variables.map(name => process.env[name])
for (const name of variables) process.env[name] = scratch

afterAll(() => {
  variables.forEach((name, index) => {
    const value = previous[index]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  })
  if (dirname(scratch) !== parent || lstatSync(scratch).isSymbolicLink() || realpathSync.native(scratch) !== scratch) {
    throw new Error('测试临时目录发生变化，已跳过清理')
  }
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
})
