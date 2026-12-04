import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/settings.js'

describe('window layout preferences', () => {
  it('leaves an unconfigured window in place and keeps legacy opt-ins', () => {
    expect(resolveConfig({}).hostWindow).toBe('keep')
    expect(resolveConfig({ minimizeHostWindow: false }).hostWindow).toBe('keep')
    expect(resolveConfig({ minimizeHostWindow: true }).hostWindow).toBe('minimize')
  })
  for (const mode of ['pet', 'card', 'keep', 'minimize'] as const) {
    it(`keeps an explicit ${mode} choice over the legacy flag`, () => {
      expect(resolveConfig({ hostWindow: mode, minimizeHostWindow: true }).hostWindow).toBe(mode)
    })
  }
})

it('does not start a new browser provider on upgrade; explicit preferences survive', () => {
  expect(resolveConfig({}).browserLane).toBe('off')
  expect(resolveConfig({ browserLane: 'extension' }).browserLane).toBe('extension')
})
