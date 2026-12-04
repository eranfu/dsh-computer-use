import { describe, it, expect, vi } from 'vitest'
import { HelperClient } from '../src/helper-client.js'
import { promptText } from '../src/prompt.js'

// Let the real build selector see a cached file; do not create or run a helper.
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, existsSync: (p: Parameters<typeof fs.existsSync>[0]) => String(p).endsWith('cu-helper.exe') || fs.existsSync(p) }
})
describe('direct helper launch', () => {
  it.each(['EACCES', 'EPERM', 'UNKNOWN'])('propagates the original %s without launching anything else', async code => {
    const client = new HelperClient(), refusal = Object.assign(new Error('launch refused'), { code, syscall: 'spawn cu-helper.exe' })
    const launch = vi.fn(async () => { throw refusal }); client['launch'] = launch
    await expect(client.call('ping')).rejects.toBe(refusal)
    expect(launch).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/cu-helper\.exe$/), [])
  })
  it.each(['per-app', 'allow-all'] as const)('%s: no automatic cleanup or clearing unrelated windows', mode => {
    const text = promptText(mode)
    expect(text).toContain('Do not run bulk window cleanup unless the user explicitly requests it')
    expect(text).toContain('do not minimize other windows to clear the view')
    expect(text).not.toContain('call windows tidy to minimize again')
  })
})
