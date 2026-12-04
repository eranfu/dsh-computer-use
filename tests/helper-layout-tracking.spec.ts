import { describe, expect, it } from 'vitest'
import { HelperClient } from '../src/helper-client.js'

// No launch, input or native window: inspect the actual child's registration
// at write time, before any reply is available to the overlay controller.
describe('orphaned layout recovery eligibility', () => {
  const layout = { hwnd: 42, pid: 7, cycle: 'cb2c57df-659d-40a6-8b46-3961567d43f5' }
  it.each([
    ['window_card', { ...layout, mode: 'card' }, true],
    ['window_cmd', { ...layout, mode: 'minimize', op: 'minimize' }, true],
    ['window_cmd', { hwnd: 42, op: 'minimize' }, false],
    ['window_cmd', { ...layout, mode: 'minimize', op: 'restore' }, false],
    ['window_recover', {}, false],
    ['overlay_show', { glow: true, pet: false }, false],
  ] as const)('%s %j', async (cmd, args, expected) => {
    const client = new HelperClient()
    let tracked: boolean | undefined
    const child = { stdin: { write(line: string) {
      tracked = client['cardChildren'].has(child as never)
      client['handle'](JSON.stringify({ id: JSON.parse(line).id, ok: true, result: null }), () => {})
    } } }
    client['ensure'] = async () => child as never
    await client.call(cmd, args)
    expect(tracked).toBe(expected)
  })
})
