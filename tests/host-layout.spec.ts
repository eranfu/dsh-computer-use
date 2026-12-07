import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { OverlayController, type HostWindowMode } from '../src/overlay.js'
import type { HelperLike } from '../src/helper-client.js'

const host = { hwnd: 12, pid: 34, exe: 'DeepSeek Harness.exe', title: 'chat', minimized: false, maximized: true, x: 0, y: 0, width: 900, height: 750 }
const other = { ...host, hwnd: 13 }
const agent = { cancel() {} }
type Args = Record<string, unknown>
function recording(mode: HostWindowMode, handler?: (cmd: string, args: Args) => unknown) {
  const calls: Array<{ cmd: string; args: Args }> = [], log: string[] = []
  const helper: HelperLike = {
    async call<T>(cmd: string, args: Args = {}) {
      calls.push({ cmd, args })
      const custom = handler?.(cmd, args)
      if (custom !== undefined) return await custom as T
      return ({ foreground: host, windows: [host], displays: [{ ...host, dpi: 96, primary: true, workX: 0, workY: 0, workWidth: 900, workHeight: 750 }],
        window_card: args, window_cmd: args, window_uncard: true }[cmd] ?? null) as T
    }, onEvent: () => () => {}, dispose() {},
  }
  const overlay = new OverlayController(helper, () => ({ hostWindow: mode, petSize: 'compact', cardOpacity: 75, overlay: true, overlayLabel: '', userIdleMs: 0 }), text => log.push(text))
  return { overlay, calls, log, applied: () => calls.filter(c => c.cmd === 'window_card' || (c.cmd === 'window_cmd' && c.args.cycle)).map(c => c.args), forCmd: (cmd: string) => calls.filter(c => c.cmd === cmd).map(c => c.args) }
}

const release = (a: Args) => ({ hwnd: a.hwnd, pid: a.pid, cycle: a.cycle, mode: a.mode })

describe('opt-in layout protocol (recording only)', () => {
  it.each(['keep', 'pet', 'minimize', 'card'] as const)('%s: no generic layout or delayed focus handoff', async mode => {
    vi.useFakeTimers()
    try {
      const t = recording(mode)
      await t.overlay.begin(agent, 'start')
      await t.overlay.end(agent, true)
      const endCount = t.calls.length
      await vi.advanceTimersByTimeAsync(5000)
      expect(t.calls).toHaveLength(endCount)
      await t.overlay.begin(agent, 'next'); await t.overlay.end(agent)
      const apply = t.applied(), restore = t.forCmd('window_uncard')
      expect(apply).toHaveLength(mode === 'keep' ? 0 : 2)
      if (apply.length) {
        expect(apply[0]).toMatchObject({ hwnd: host.hwnd, pid: host.pid, mode: mode === 'pet' ? 'minimize' : mode, cycle: expect.any(String) })
        expect(apply[1]?.cycle).not.toEqual(apply[0]?.cycle)
      }
      expect(restore).toEqual(apply.map(release))
      expect(t.forCmd('window_recover')).toHaveLength(mode === 'keep' ? 0 : 2)
      expect(t.calls.some(c => c.cmd === 'focus' || (c.cmd === 'window_cmd' && !c.args.cycle) || c.args.select)).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it.each(['throw', 'null', 'wrong pid', 'wrong cycle', 'wrong mode', 'wrong hwnd'])('retains prior receipts on %s in a partial batch', async failure => {
    const t = recording('minimize', (cmd, args) => {
      if (cmd === 'windows') return [host, other]
      if (cmd !== 'window_cmd' || args.hwnd !== other.hwnd) return
      if (failure === 'throw') throw Error('lost reply')
      if (failure === 'null') return null
      return { ...args, [failure.slice(6)]: -1 }
    })
    await t.overlay.begin(agent, ''); await t.overlay.end()
    expect(t.forCmd('window_uncard')).toEqual([release(t.applied()[0]!)])
    expect(t.log).toHaveLength(1)
  })

  it('pet recards only the reopened exact window and does not drop other receipts', async () => {
    let rows = [host, other]
    const t = recording('pet', cmd => cmd === 'windows' ? rows : undefined)
    await t.overlay.begin(agent, '')
    rows = [{ ...host, pid: 56 }]; await t.overlay.begin(agent, '') // HWND reused
    expect(t.applied()).toHaveLength(2)
    rows = [other]; await t.overlay.begin(agent, ''); await t.overlay.end()
    const apply = t.applied()
    expect(apply[2]).toMatchObject({ ...release(apply[1]!), mode: 'card', reopened: true })
    expect(t.forCmd('window_uncard')).toEqual([release(apply[0]!), release(apply[2]!)])
  })

  it('does not retry unknown recard or unconfirmed restore and logs the gap', async () => {
    const t = recording('pet', (cmd, args) => {
      if (cmd === 'window_card' && args.reopened) throw Error('card reply lost')
      if (cmd === 'window_uncard') throw Error('still hidden; check the tray')
    })
    await t.overlay.begin(agent, ''); await t.overlay.begin(agent, ''); await t.overlay.begin(agent, ''); await t.overlay.end()
    expect(t.applied()).toHaveLength(2)
    expect(t.forCmd('window_uncard')).toEqual([release(t.applied()[0]!)])
    expect(t.forCmd('window_cmd').map(r => r.op)).toEqual(['minimize'])
    expect(t.log.join('\n')).toMatch(/card reply lost[\s\S]*still hidden/)
  })

  it('does not transfer an opt-in layout receipt to a different controller', async () => {
    const t = recording('card'), nextAgent = { cancel() {} }
    await t.overlay.begin(agent, ''); await t.overlay.begin(nextAgent, '')
    await t.overlay.end(agent); await t.overlay.end(nextAgent)
    expect(t.calls.filter(c => ['window_card', 'window_uncard'].includes(c.cmd)).map(c => c.cmd)).toEqual([
      'window_card', 'window_uncard', 'window_card', 'window_uncard',
    ])
    const [first, second] = t.applied()
    expect(first!.cycle).not.toBe(second!.cycle)
    expect(t.forCmd('window_uncard')).toEqual([release(first!), release(second!)])
  })

  it('settles an in-flight recard and its receipt before a new start', async () => {
    const entered = Promise.withResolvers<void>(), ack = Promise.withResolvers<Args>()
    const t = recording('pet', (cmd, args) => {
      if (cmd === 'window_card' && args.reopened) { entered.resolve(); return ack.promise }
    })
    await t.overlay.begin(agent, '')
    const pending = t.overlay.begin(agent, '')
    await entered.promise
    const ending = t.overlay.end(agent, true), next = t.overlay.begin(agent, 'next')
    expect(t.forCmd('window_uncard')).toHaveLength(0)
    ack.resolve(t.applied()[1]!)
    await Promise.all([pending, ending, next]); await t.overlay.end()
    expect(t.calls.filter(c => ['window_card', 'window_cmd', 'window_uncard'].includes(c.cmd)).map(c => `${c.cmd}:${c.args.mode}`)).toEqual([
      'window_cmd:minimize', 'window_card:card', 'window_uncard:card', 'window_cmd:minimize', 'window_uncard:minimize',
    ])
  })

  it('does not dispatch recard computed after exit', async () => {
    const entered = Promise.withResolvers<void>(), displays = Promise.withResolvers<unknown[]>()
    const t = recording('pet', cmd => { if (cmd === 'displays') { entered.resolve(); return displays.promise } })
    await t.overlay.begin(agent, ''); const pending = t.overlay.begin(agent, '')
    await entered.promise; const end = t.overlay.end(agent, true)
    displays.resolve([{ ...host, dpi: 96, primary: true }]); await Promise.all([pending, end])
    expect(t.applied()).toHaveLength(1)
    expect(t.forCmd('window_uncard')).toEqual([release(t.applied()[0]!)])
  })
})

describe('native layout source contract (not a Windows foreground test)', () => {
  const native = readFileSync(new URL('../helper/Windows.cs', import.meta.url), 'utf8')
  const layout = native.slice(native.indexOf('const string Prefix ='), native.indexOf('public static object Command('))
  const router = readFileSync(new URL('../helper/Program.cs', import.meta.url), 'utf8')
  it('separates private layout, generic restore/focus, and orphan cleanup', () => {
    expect(router).toMatch(/case "window_card": return Windows.Layout\(r, "apply"\)/)
    expect(router).toMatch(/case "window_uncard": return Windows.Layout\(r, "restore"\)/)
    expect(router.slice(0, router.indexOf('var hello'))).not.toContain('RecoverCards(')
    expect(router).toContain('return Windows.Focus(focusHwnd)')
    expect(native).toContain('case "restore": Native.ShowWindow(hwnd, 9)')
    expect(layout).not.toMatch(/SetForegroundWindow|SwitchToThisWindow|BringWindowToTop|ShowWindowAsync|ShowWindow\(\w+, [0-9]/)
    expect(layout).toContain('wp.showCmd = stayMinimized ? SW_SHOWMINNOACTIVE : SW_SHOWNOACTIVATE')
  })
  it('checks live HWND/PID and the per-window receipt after the tray observation', () => {
    expect(layout).toContain('Native.GetWindowThreadProcessId(h, out actual) != 0 && actual == pid')
    expect(layout).toMatch(/Field\(h, "owner"\) != owner.*Field\(h, "kind"\) != kind.*Cycle\(h\) != cycle/)
    expect(layout.slice(layout.indexOf('if (kind == Card && observeTray)'))).toMatch(/Thread.Sleep\(1200\)[^\n]*\n\s*RequireOwner\(h, pid, cycle, kind, owner\);\s*if \(!Native.IsWindowVisible/)
  })
})
